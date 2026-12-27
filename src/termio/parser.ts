/**
 * Streaming semantic parser: terminal text -> Action[].
 *
 * Invariants:
 * - All state lives on the instance: the tokenizer (including any buffered
 *   partial sequence) and the current TextStyle. No module-level state.
 * - Feeding the same text as one chunk, as two chunks at any cut, or one
 *   character per chunk yields the same actions. Incomplete sequences emit
 *   nothing until a later feed completes them.
 * - The parser never throws for any input. Every byte is accounted for:
 *   either it reaches a text action, an interpreted action, or the
 *   `sequence` of an `unknown` action.
 * - Text is emitted in the style active at that point. An SGR sequence
 *   updates `style` and then emits `{type: 'sgr', params}`; the text after
 *   it carries the new style. `reset()` and RIS (`ESC c`) both restore
 *   `defaultStyle()`.
 * - C0 controls other than BEL (newline, tab, CR, ...) stay in the text
 *   action; BEL splits text and yields `{type: 'bell'}`. A BEL terminating
 *   an OSC or DCS string is a terminator, never a bell.
 * - Strings the layer does not interpret (DCS, APC, PM, SOS), SS3
 *   sequences, unknown ESC/CSI/OSC commands and strings that ended without
 *   their terminator all surface as `{type: 'unknown', sequence}`.
 */

import {BEL, ESC_INTRODUCER, OSC_PREFIX, ST} from './ansi.ts'
import {parseCsi} from './csi.ts'
import {parseEsc} from './esc.ts'
import {parseOsc} from './osc.ts'
import {applySgr} from './sgr.ts'
import {createTokenizer, type Token, type Tokenizer} from './tokenize.ts'
import {defaultStyle, type Action, type TextStyle} from './types.ts'

/** The parser surface consumed by later layers. */
export interface Parser {
  /** The style that subsequent text actions carry. */
  readonly style: TextStyle
  /** Drop buffered input and restore the default style. */
  reset(): void
  /** Consume a chunk and return the actions it completes. */
  feed(input: string): Action[]
}

/** A tokenizer plus the style state; both belong to the instance. */
export class StreamingParser implements Parser {
  private readonly tokenizer: Tokenizer = createTokenizer()
  private currentStyle: TextStyle = defaultStyle()

  get style(): TextStyle {
    return this.currentStyle
  }

  reset(): void {
    this.tokenizer.reset()
    this.currentStyle = defaultStyle()
  }

  feed(input: string): Action[] {
    const actions: Action[] = []
    for (const token of this.tokenizer.feed(input)) {
      this.processToken(token, actions)
    }
    return actions
  }

  private processToken(token: Token, actions: Action[]): void {
    switch (token.type) {
      case 'text':
        this.processText(token.value, actions)
        return
      case 'sequence':
        this.processSequence(token.value, actions)
        return
    }
  }

  /** Split text at BEL so each bell is its own action; other C0 stay in text. */
  private processText(text: string, actions: Action[]): void {
    const style = this.currentStyle
    let start = 0
    let bell = text.indexOf(BEL, start)
    while (bell >= 0) {
      if (bell > start) {
        actions.push({type: 'text', text: text.slice(start, bell), style})
      }
      actions.push({type: 'bell'})
      start = bell + BEL.length
      bell = text.indexOf(BEL, start)
    }
    if (start < text.length) {
      actions.push({type: 'text', text: text.slice(start), style})
    }
  }

  private processSequence(sequence: string, actions: Action[]): void {
    const introducer = sequence.charCodeAt(1)
    switch (introducer) {
      case ESC_INTRODUCER.CSI:
        this.processCsi(sequence, actions)
        return
      case ESC_INTRODUCER.OSC:
        this.processOsc(sequence, actions)
        return
      case ESC_INTRODUCER.DCS:
      case ESC_INTRODUCER.SOS:
      case ESC_INTRODUCER.PM:
      case ESC_INTRODUCER.APC:
      case ESC_INTRODUCER.SS3:
        actions.push({type: 'unknown', sequence})
        return
      default: {
        const action = parseEsc(sequence.slice(1))
        if (action.type === 'reset') this.currentStyle = defaultStyle()
        actions.push(action)
        return
      }
    }
  }

  private processCsi(sequence: string, actions: Action[]): void {
    for (const action of parseCsi(sequence)) {
      if (action.type === 'sgr') {
        this.currentStyle = applySgr(action.params, this.currentStyle)
      }
      actions.push(action)
    }
  }

  private processOsc(sequence: string, actions: Action[]): void {
    const content = oscContent(sequence)
    if (content === null) {
      actions.push({type: 'unknown', sequence})
      return
    }
    actions.push(parseOsc(content))
  }
}

/**
 * The content between the OSC introducer and its terminator (BEL or ST), or
 * null when the sequence did not end with a terminator.
 */
function oscContent(sequence: string): string | null {
  const body = sequence.slice(OSC_PREFIX.length)
  if (body.endsWith(BEL)) return body.slice(0, -BEL.length)
  if (body.endsWith(ST)) return body.slice(0, -ST.length)
  return null
}

/** Create an independent streaming parser. */
export function createParser(): Parser {
  return new StreamingParser()
}
