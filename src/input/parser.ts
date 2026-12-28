/**
 * Streaming input decoder: bytes/strings in, normalized events out.
 *
 * Invariant: state survives every chunk boundary. `feed` emits events only for
 * complete sequences; `flush` resolves any pending partial sequence so no
 * input is silently discarded. An incomplete UTF-8 tail at flush is the one
 * exception: it is not a character, so it is dropped instead of surfacing as
 * U+FFFD, as is a lone high surrogate held from a split string chunk.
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

  feed(input: string | Uint8Array): InputEvent[] {
    const text = typeof input === 'string' ? input : this.decoder.decode(input, {stream: true})
    return this.consume(text)
  }

  flush(): InputEvent[] {
    const events: InputEvent[] = []
    const decoded = this.decoder.decode()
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
