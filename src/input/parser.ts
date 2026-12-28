/**
 * Streaming input decoder: bytes/strings in, normalized events out.
 *
 * Invariant: state survives every chunk boundary. `feed` emits events only for
 * complete sequences; `flush` resolves any pending partial sequence so no
 * input is silently discarded. Bracketed paste is collected verbatim.
 */

import {decodeSequence, decodeText, type DecodedKey} from './keys.ts'
import {createTokenizer, type Token} from './scanner.ts'
import type {InputEvent, InputParser, TerminalResponse} from './types.ts'

const PASTE_START = '\x1b[200~'
const PASTE_END = '\x1b[201~'

type Mode = {readonly kind: 'normal'} | {readonly kind: 'paste'}

export class Parser implements InputParser {
  private readonly tokenizer = createTokenizer()
  private readonly decoder = new TextDecoder('utf-8')
  private mode: Mode = {kind: 'normal'}
  private pasteChunks: string[] = []

  feed(input: string | Uint8Array): InputEvent[] {
    const text = typeof input === 'string' ? input : this.decoder.decode(input, {stream: true})
    return this.consume(text)
  }

  flush(): InputEvent[] {
    const events: InputEvent[] = []
    const decoded = this.decoder.decode()
    if (decoded.length > 0) events.push(...this.consume(decoded))
    for (const token of this.tokenizer.flush()) this.processToken(token, events)
    if (this.mode.kind === 'paste') {
      events.push({type: 'paste', text: this.finishPaste()})
    }
    return events
  }

  reset(): void {
    this.tokenizer.reset()
    this.decoder.decode()
    this.mode = {kind: 'normal'}
    this.pasteChunks = []
  }

  private consume(text: string): InputEvent[] {
    const events: InputEvent[] = []
    const tokens = this.tokenizer.feed(text)
    for (const token of tokens) this.processToken(token, events)
    return events
  }

  private finishPaste(): string {
    const text = this.pasteChunks.join('')
    this.pasteChunks = []
    this.mode = {kind: 'normal'}
    return text
  }

  private processToken(token: Token, events: InputEvent[]): void {
    if (token.value === PASTE_START) {
      this.mode = {kind: 'paste'}
      this.pasteChunks = []
      return
    }
    if (token.value === PASTE_END) {
      events.push({type: 'paste', text: this.finishPaste()})
      return
    }
    if (this.mode.kind === 'paste') {
      this.pasteChunks.push(token.value)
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

  private decodeToken(sequence: string): DecodedKey | {readonly type: 'response'; readonly response: TerminalResponse} {
    return decodeSequence(sequence)
  }
}

export function createInputParser(): InputParser {
  return new Parser()
}
