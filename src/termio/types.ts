/**
 * Semantic value types of the termio layer.
 *
 * Invariants:
 * - Every union is a closed discriminated union on `type`; consumers switch
 *   exhaustively and the compiler rejects a missing case.
 * - TextStyle is an immutable value: `defaultStyle` and `applySgr` return new
 *   objects and never mutate an existing style, so text actions may share one
 *   style reference until the next style change.
 * - Color channels and indexed palette entries are integers in 0..255; the
 *   parser rejects out-of-range values before constructing a Color.
 */

/** The 16 ANSI palette names. Index 0..7 are normal, 8..15 are bright. */
export type NamedColor =
  | 'black'
  | 'red'
  | 'green'
  | 'yellow'
  | 'blue'
  | 'magenta'
  | 'cyan'
  | 'white'
  | 'brightBlack'
  | 'brightRed'
  | 'brightGreen'
  | 'brightYellow'
  | 'brightBlue'
  | 'brightMagenta'
  | 'brightCyan'
  | 'brightWhite'

/** A concrete foreground or background color. */
export type Color =
  | {readonly type: 'default'}
  | {readonly type: 'named'; readonly name: NamedColor}
  | {readonly type: 'indexed'; readonly index: number}
  | {readonly type: 'rgb'; readonly r: number; readonly g: number; readonly b: number}

/** SGR 4:x underline variants. `none` is the reset state. */
export type UnderlineStyle =
  | 'none'
  | 'single'
  | 'double'
  | 'curly'
  | 'dotted'
  | 'dashed'

/** The canonical style value for the whole repository. */
export type TextStyle = {
  readonly fg: Color
  readonly bg: Color
  readonly bold: boolean
  readonly dim: boolean
  readonly italic: boolean
  readonly underline: UnderlineStyle
  readonly blink: boolean
  readonly inverse: boolean
  readonly hidden: boolean
  readonly strikethrough: boolean
  readonly overline: boolean
}

/** A fresh style with every attribute off and default colors. */
export function defaultStyle(): TextStyle {
  return {
    fg: {type: 'default'},
    bg: {type: 'default'},
    bold: false,
    dim: false,
    italic: false,
    underline: 'none',
    blink: false,
    inverse: false,
    hidden: false,
    strikethrough: false,
    overline: false,
  }
}

/** Value equality for colors. */
export function colorsEqual(a: Color, b: Color): boolean {
  if (a.type !== b.type) return false
  switch (a.type) {
    case 'default':
      return true
    case 'named':
      return b.type === 'named' && a.name === b.name
    case 'indexed':
      return b.type === 'indexed' && a.index === b.index
    case 'rgb':
      return b.type === 'rgb' && a.r === b.r && a.g === b.g && a.b === b.b
  }
}

/** Value equality for styles. */
export function stylesEqual(a: TextStyle, b: TextStyle): boolean {
  return (
    a.bold === b.bold &&
    a.dim === b.dim &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.blink === b.blink &&
    a.inverse === b.inverse &&
    a.hidden === b.hidden &&
    a.strikethrough === b.strikethrough &&
    a.overline === b.overline &&
    colorsEqual(a.fg, b.fg) &&
    colorsEqual(a.bg, b.bg)
  )
}

/**
 * Relative cursor movement. `nextLine` and `prevLine` move to the start of a
 * line below or above the current one (CNL/CPL, NEL).
 */
export type CursorDirection = 'up' | 'down' | 'forward' | 'back' | 'nextLine' | 'prevLine'

/** DECSCUSR cursor shapes. */
export type CursorStyle = 'block' | 'underline' | 'bar'

/** Region erased by ED/EL. */
export type EraseRegion = 'toEnd' | 'toStart' | 'all'

/** What an erase action removes. */
export type EraseTarget = 'display' | 'line' | 'scrollback' | 'chars'

/** Cursor movement and cursor state actions. */
export type CursorAction =
  | {readonly type: 'cursor'; readonly direction: CursorDirection; readonly count: number}
  | {readonly type: 'cursorPosition'; readonly row: number; readonly col: number}
  | {readonly type: 'cursorColumn'; readonly col: number}
  | {readonly type: 'cursorRow'; readonly row: number}
  | {readonly type: 'cursorSave'}
  | {readonly type: 'cursorRestore'}
  | {readonly type: 'cursorVisibility'; readonly visible: boolean}
  | {readonly type: 'cursorStyle'; readonly style: CursorStyle; readonly blinking: boolean}

/** Erase actions. `target: 'scrollback'` erases the whole scrollback. */
export type EraseAction =
  | {readonly type: 'erase'; readonly target: 'display'; readonly region: EraseRegion}
  | {readonly type: 'erase'; readonly target: 'line'; readonly region: EraseRegion}
  | {readonly type: 'erase'; readonly target: 'scrollback'}
  | {readonly type: 'erase'; readonly target: 'chars'; readonly count: number}

/**
 * Scroll actions. `bottom: null` in a region action means "the last row of
 * the screen": the parser does not know the screen height, so the consumer
 * resolves null against its own grid.
 */
export type ScrollAction =
  | {readonly type: 'scroll'; readonly direction: 'up' | 'down'; readonly count: number}
  | {readonly type: 'region'; readonly top: number; readonly bottom: number | null}

/** A DEC private mode (CSI ? mode h / l). */
export type ModeAction = {readonly type: 'mode'; readonly mode: number; readonly enabled: boolean}

/**
 * An OSC 8 hyperlink. `uri: ''` closes the current link. `params` is the raw
 * `key=value:key=value` parameter string exactly as sent by the terminal.
 */
export type LinkAction = {readonly type: 'link'; readonly uri: string; readonly params: string}

/** OSC 0 (both), 1 (icon) and 2 (window) title changes. */
export type TitleAction = {
  readonly type: 'title'
  readonly kind: 'window' | 'icon' | 'both'
  readonly text: string
}

/**
 * OSC 21337 tab status. Each field is tristate: absent means "not mentioned,
 * leave unchanged", `null` means "explicitly cleared", a value means "set".
 */
export type TabStatusAction = {
  readonly type: 'tabstatus'
  readonly indicator?: Color | null
  readonly status?: string | null
  readonly statusColor?: Color | null
}

/** An SGR sequence, emitted after its parameters were applied to `style`. */
export type SgrAction = {readonly type: 'sgr'; readonly params: string}

/** Printable text (including embedded C0 other than BEL) in the active style. */
export type TextAction = {readonly type: 'text'; readonly text: string; readonly style: TextStyle}

/** A full terminal reset (RIS, ESC c). */
export type ResetAction = {readonly type: 'reset'}

/** BEL outside an escape sequence. */
export type BellAction = {readonly type: 'bell'}

/** A sequence the parser does not interpret, or that ended malformed. */
export type UnknownAction = {readonly type: 'unknown'; readonly sequence: string}

/** Every action the parser can emit. */
export type Action =
  | TextAction
  | CursorAction
  | EraseAction
  | ScrollAction
  | ModeAction
  | LinkAction
  | TitleAction
  | TabStatusAction
  | SgrAction
  | ResetAction
  | BellAction
  | UnknownAction
