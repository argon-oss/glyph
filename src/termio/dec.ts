/**
 * DEC (Digital Equipment Corporation) extensions: private mode numbers and
 * DECSCUSR cursor shapes.
 *
 * Invariants:
 * - A DEC private mode is `CSI ? N h` (set) or `CSI ? N l` (reset). The
 *   parser reports the mode number and the enabled flag; semantic names for
 *   the modes the engine knows are listed here so consumers never hard-code
 *   numbers.
 * - DECSCUSR (`CSI Ps SP q`) parameters 0..6 select the seven shapes below;
 *   any other parameter selects the default (blinking block), matching xterm.
 */

/** DEC private mode numbers used by the VT/xterm family. */
export const DEC = {
  CURSOR_VISIBLE: 25,
  ALT_SCREEN: 47,
  ALT_SCREEN_CLEAR: 1049,
  MOUSE_NORMAL: 1000,
  MOUSE_BUTTON: 1002,
  MOUSE_ANY: 1003,
  FOCUS_EVENTS: 1004,
  MOUSE_SGR: 1006,
  BRACKETED_PASTE: 2004,
  SYNCHRONIZED_UPDATE: 2026,
} as const

/** DECSCUSR (CSI Ps SP q) shapes; parameter 0 selects the terminal default. */
export type CursorShape = {
  readonly shape: 'block' | 'underline' | 'bar'
  readonly blinking: boolean
}

const CURSOR_SHAPES: readonly CursorShape[] = [
  {shape: 'block', blinking: true}, // 0: default
  {shape: 'block', blinking: true}, // 1
  {shape: 'block', blinking: false}, // 2
  {shape: 'underline', blinking: true}, // 3
  {shape: 'underline', blinking: false}, // 4
  {shape: 'bar', blinking: true}, // 5
  {shape: 'bar', blinking: false}, // 6
]

/** Resolve a DECSCUSR parameter to a shape; out-of-range values mean default. */
export function cursorShapeFor(param: number): CursorShape {
  const shape = CURSOR_SHAPES[param] ?? CURSOR_SHAPES[0]
  if (shape === undefined) {
    // Unreachable: CURSOR_SHAPES[0] is always defined.
    throw new RangeError('cursor shape table is empty')
  }
  return shape
}
