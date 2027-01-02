/**
 * Public event types of the input layer.
 *
 * Invariant: every event is a value with a closed discriminated union on
 * `type`; decoding never yields a partial or untyped event.
 */

export type KeyModifiers = {
  readonly ctrl: boolean
  readonly shift: boolean
  /** Alt/Option or Meta; both arrive here. */
  readonly meta: boolean
  /** Kitty super modifier only. */
  readonly super: boolean
}

export type KeyName =
  | 'up' | 'down' | 'left' | 'right'
  | 'home' | 'end' | 'pageup' | 'pagedown' | 'insert' | 'delete'
  | 'return' | 'escape' | 'tab' | 'backspace' | 'space'
  | 'capslock' | 'numlock' | 'printscreen' | 'pause' | 'menu'
  | 'f1' | 'f2' | 'f3' | 'f4' | 'f5' | 'f6' | 'f7' | 'f8' | 'f9' | 'f10' | 'f11' | 'f12'
  | 'f13' | 'f14' | 'f15' | 'f16' | 'f17' | 'f18' | 'f19' | 'f20' | 'f21' | 'f22' | 'f23' | 'f24'

/** A decoded key press. `text` is the character(s) to insert ('' for non-text keys), `name` is set for special keys. */
export type KeyEvent = {
  readonly type: 'key'
  /** Null for a named non-text key; otherwise the literal character(s). */
  readonly text: string | null
  /** Null for a printable key; otherwise the special key name. */
  readonly name: KeyName | null
  readonly modifiers: KeyModifiers
  /** Kitty event type: 1 = press, 2 = repeat, 3 = release. Other protocols yield 1. */
  readonly eventType: 1 | 2 | 3
  /** The exact input sequence that produced this event. */
  readonly sequence: string
}

/** A decoded mouse event (SGR 1006). Coordinates are 0-based cells. */
export type MouseEvent = {
  readonly type: 'mouse'
  readonly kind: 'press' | 'release' | 'drag' | 'move' | 'wheel'
  readonly button: 'left' | 'middle' | 'right' | 'none'
  readonly wheel: 'up' | 'down' | 'left' | 'right' | null
  readonly x: number
  readonly y: number
  readonly modifiers: KeyModifiers
}

/** A paste burst (bracketed paste): raw text between ESC[200~ and ESC[201~. */
export type PasteEvent = { readonly type: 'paste'; readonly text: string }

/** A response addressed to the terminal querier, not to the application. */
export type TerminalResponse =
  | {readonly type: 'decrpm'; readonly mode: number; readonly status: number}
  | {readonly type: 'da1'; readonly params: readonly number[]}
  | {readonly type: 'da2'; readonly params: readonly number[]}
  | {readonly type: 'kittyFlags'; readonly flags: number}
  | {readonly type: 'cursorPosition'; readonly row: number; readonly column: number}
  | {readonly type: 'osc'; readonly code: number; readonly data: string}
  | {readonly type: 'xtversion'; readonly name: string}
  | {readonly type: 'focus'; readonly focused: boolean}
  | {readonly type: 'unknown'; readonly sequence: string}

/** One decoded item from an input chunk. */
export type InputEvent = KeyEvent | MouseEvent | PasteEvent | {readonly type: 'response'; readonly response: TerminalResponse}

/** Streaming input decoder: bytes/strings in, normalized events out; state survives chunk boundaries. */
export interface InputParser {
  /** True while the parser holds an incomplete sequence, an open paste, or an incomplete UTF-8 tail; false after complete input, flush, and reset. */
  readonly pending: boolean
  feed(input: string | Uint8Array): InputEvent[]
  /** Flush a pending partial sequence at the end of input. */
  flush(): InputEvent[]
  reset(): void
}
