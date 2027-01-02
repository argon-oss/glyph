/**
 * Streaming input decoder: bytes/strings in, normalized events out.
 *
 * Invariant: state survives every chunk boundary. `feed` emits events only for
 * complete sequences; `pending` is true exactly while an incomplete sequence,
 * an open paste, or an incomplete UTF-8 tail is held. `flush` resolves any
 * pending partial sequence so no input is silently discarded. An incomplete
 * UTF-8 tail at flush is the one exception: it is not a character, so it is
 * dropped instead of surfacing as U+FFFD, as is a lone high surrogate held
 * from a split string chunk.
 * Bracketed paste is collected verbatim; a paste terminator outside paste
 * mode is an unknown response, never an empty paste.
 */

import {decodeSequence, decodeText, type DecodedKey} from './keys.ts'
import {decodeMouse, decodeResponse, type MouseOrResponse} from './responses.ts'
import {createTokenizer, type Token} from './scanner.ts'
import type {InputEvent, InputParser} from './types.ts'

const PASTE_START = '\x1b[200~'
const PASTE_END = '\x1b[201~'

type Mode = {readonly kind: 'normal'} | {readonly kind: 'paste'}

export class Parser implements InputParser {
  private readonly tokenizer = createTokenizer()
  private readonly decoder = new TextDecoder('utf-8')
  private mode: Mode = {kind: 'normal'}
  private pasteChunks: string[] = []
  private pastePending = ''
  // Exactly the bytes the streaming decoder is holding for an incomplete
  // UTF-8 sequence; TextDecoder exposes no buffered-state query, so the tail
  // is tracked here and cleared by the final decode in `flush` and `reset`.
  private utf8Held: Uint8Array = new Uint8Array(0)

  get pending(): boolean {
    return (
      this.tokenizer.pending.length > 0 ||
      this.pastePending.length > 0 ||
      this.mode.kind === 'paste' ||
      this.utf8Held.length > 0
    )
  }

  feed(input: string | Uint8Array): InputEvent[] {
    let text: string
    if (typeof input === 'string') {
      text = input
    } else {
      const combined = new Uint8Array(this.utf8Held.length + input.length)
      combined.set(this.utf8Held)
      combined.set(input, this.utf8Held.length)
      this.utf8Held = incompleteUtf8Tail(combined)
      text = this.decoder.decode(input, {stream: true})
    }
    return this.consume(text)
  }

  flush(): InputEvent[] {
    const events: InputEvent[] = []
    const decoded = this.decoder.decode()
    this.utf8Held = new Uint8Array(0)
    // A held incomplete UTF-8 sequence decodes to a lone replacement character
    // on the final call; drop it rather than synthesize a key press.
    if (decoded.length > 0 && decoded !== '\uFFFD') events.push(...this.consume(decoded))
    if (this.mode.kind === 'paste') {
      // Pending scanner bytes were paste content, not a sequence.
      this.pasteChunks.push(this.pastePending, this.tokenizer.pending)
      this.pastePending = ''
      this.tokenizer.reset()
      events.push({type: 'paste', text: this.finishPaste()})
    }
    for (const token of this.tokenizer.flush()) this.processToken(token, events)
    return events
  }

  reset(): void {
    this.tokenizer.reset()
    this.decoder.decode()
    this.utf8Held = new Uint8Array(0)
    this.mode = {kind: 'normal'}
    this.pasteChunks = []
    this.pastePending = ''
  }

  private consume(text: string): InputEvent[] {
    const events: InputEvent[] = []
    if (this.mode.kind === 'paste') {
      // The scanner may still hold a partial escape from the chunk that opened
      // the paste (or that ended inside it). Those bytes are paste content,
      // not a sequence, so they are prepended to the raw paste scan.
      const pending = this.tokenizer.pending
      if (pending.length > 0) this.tokenizer.reset()
      for (const token of this.scanPaste(pending + text, events)) this.processToken(token, events)
      return events
    }
    for (const token of this.tokenizer.feed(text)) this.processToken(token, events)
    return events
  }

  /**
   * Locate PASTE_END in the raw stream while paste is open. A nested
   * PASTE_START stays part of the paste text; bytes after PASTE_END are
   * handed back to the normal tokenizer. A partial PASTE_END at the end of
   * the chunk is buffered in `pending` so a split terminator is not lost.
   */
  private scanPaste(text: string, events: InputEvent[]): readonly Token[] {
    const combined = this.pastePending + text
    const end = combined.indexOf(PASTE_END)
    if (end < 0) {
      const keep = longestSuffixPrefix(combined, PASTE_END)
      this.pasteChunks.push(combined.slice(0, combined.length - keep))
      this.pastePending = combined.slice(combined.length - keep)
      return []
    }
    this.pasteChunks.push(combined.slice(0, end))
    this.pastePending = ''
    events.push({type: 'paste', text: this.finishPaste()})
    return this.tokenizer.feed(combined.slice(end + PASTE_END.length))
  }

  private finishPaste(): string {
    const text = this.pasteChunks.join('')
    this.pasteChunks = []
    this.mode = {kind: 'normal'}
    return text
  }

  private processToken(token: Token, events: InputEvent[]): void {
    if (this.mode.kind === 'paste') {
      // A terminator tokenized in the same chunk that opened the paste
      // closes it; scanPaste consumes terminators found in later chunks.
      if (token.value === PASTE_END) {
        events.push({type: 'paste', text: this.finishPaste()})
        return
      }
      this.pasteChunks.push(token.value)
      return
    }
    if (token.value === PASTE_START) {
      this.mode = {kind: 'paste'}
      this.pasteChunks = []
      return
    }
    if (token.kind === 'text') {
      events.push(...decodeText(token.value))
      return
    }
    const decoded = this.decodeToken(token.value)
    if (decoded.type === 'unknown') {
      events.push({type: 'response', response: {type: 'unknown', sequence: decoded.sequence}})
    } else {
      events.push(decoded)
    }
  }

  private decodeToken(sequence: string): DecodedKey | MouseOrResponse {
    const response = decodeResponse(sequence)
    if (response !== null) return {type: 'response', response}
    const mouse = decodeMouse(sequence)
    if (mouse !== null) return mouse
    return decodeSequence(sequence)
  }
}

/**
 * The suffix of `bytes` that a streaming UTF-8 decoder still holds: a valid
 * lead byte plus every continuation byte present so far, where the second
 * byte must also satisfy the lead-specific range that rejects overlong forms
 * and surrogates. An invalid continuation ends the candidate sequence, so
 * scanning resumes at that byte; a complete input holds nothing.
 */
function incompleteUtf8Tail(bytes: Uint8Array): Uint8Array {
  let index = 0
  while (index < bytes.length) {
    const lead = bytes[index]
    if (lead === undefined || lead < 0x80) {
      index += 1
      continue
    }
    let needed = 0
    let lower = 0x80
    let upper = 0xbf
    if (lead >= 0xc2 && lead <= 0xdf) {
      needed = 1
    } else if (lead >= 0xe0 && lead <= 0xef) {
      needed = 2
      if (lead === 0xe0) lower = 0xa0
      else if (lead === 0xed) upper = 0x9f
    } else if (lead >= 0xf0 && lead <= 0xf4) {
      needed = 3
      if (lead === 0xf0) lower = 0x90
      else if (lead === 0xf4) upper = 0x8f
    } else {
      index += 1
      continue
    }
    const available = bytes.length - index - 1
    const present = Math.min(available, needed)
    let valid = true
    for (let offset = 1; offset <= present; offset++) {
      const byte = bytes[index + offset]
      const byteLower = offset === 1 ? lower : 0x80
      const byteUpper = offset === 1 ? upper : 0xbf
      if (byte === undefined || byte < byteLower || byte > byteUpper) {
        valid = false
        break
      }
    }
    if (!valid) {
      index += 1
      continue
    }
    if (available < needed) return bytes.slice(index)
    index += needed + 1
  }
  return new Uint8Array(0)
}

/** Longest suffix of `text` that is a prefix of `marker`, for split terminators. */
function longestSuffixPrefix(text: string, marker: string): number {
  const limit = Math.min(text.length, marker.length - 1)
  for (let length = limit; length > 0; length--) {
    if (text.endsWith(marker.slice(0, length))) return length
  }
  return 0
}

export function createInputParser(): InputParser {
  return new Parser()
}
