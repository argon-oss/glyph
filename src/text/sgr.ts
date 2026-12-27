/**
 * SGR emission: a structured `TextStyle` becomes the escape sequences that
 * switch a terminal into it and back to the default style.
 *
 * Invariants:
 * - `styleToSgr(style).prefix` always starts from the default style (it
 *   begins with a reset parameter), so emission does not depend on the
 *   terminal's previous state.
 * - `styleToSgr(style).suffix` returns to the default style; it is non-empty
 *   whenever `prefix` is non-empty, and both are empty for `defaultStyle()`.
 * - Every emitted sequence round-trips through the termio parser back to a
 *   style equal to the input.
 * - Color components outside 0..255 are caller errors and throw; nothing is
 *   clamped or guessed.
 */

import type {Color, NamedColor, TextStyle, UnderlineStyle} from '../termio/index.ts'

const ESC = '\u001B'
const RESET = `${ESC}[0m`

/** SGR codes of the 16 named colors, in `NamedColor` order. */
const NAMED_COLOR_CODES: Readonly<Record<NamedColor, number>> = {
  black: 0,
  red: 1,
  green: 2,
  yellow: 3,
  blue: 4,
  magenta: 5,
  cyan: 6,
  white: 7,
  brightBlack: 8,
  brightRed: 9,
  brightGreen: 10,
  brightYellow: 11,
  brightBlue: 12,
  brightMagenta: 13,
  brightCyan: 14,
  brightWhite: 15,
}

const UNDERLINE_CODES: Readonly<Record<UnderlineStyle, string>> = {
  none: '',
  single: '4',
  double: '21',
  curly: '4:3',
  dotted: '4:4',
  dashed: '4:5',
}

/** Prefix that enters a style and suffix that returns to the default style. */
export type SgrEmission = {
  readonly prefix: string
  readonly suffix: string
}

function assertByte(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 255) {
    throw new RangeError(`styleToSgr: ${label} must be an integer in 0..255, got ${value}`)
  }
}

/** Parameters selecting `color` as foreground (`38`/`3x`) or background (`48`/`4x`). */
function colorParams(color: Color, ground: 'fg' | 'bg'): string[] {
  const base = ground === 'fg' ? 30 : 40
  const extended = ground === 'fg' ? 38 : 48
  switch (color.type) {
    case 'default':
      return []
    case 'named': {
      const code = NAMED_COLOR_CODES[color.name]
      return [String(code < 8 ? base + code : base + 60 + (code - 8))]
    }
    case 'indexed':
      assertByte(color.index, `${ground} index`)
      return [String(extended), '5', String(color.index)]
    case 'rgb':
      assertByte(color.r, `${ground} red`)
      assertByte(color.g, `${ground} green`)
      assertByte(color.b, `${ground} blue`)
      return [String(extended), '2', String(color.r), String(color.g), String(color.b)]
  }
}

function isDefaultStyle(style: TextStyle): boolean {
  return (
    style.fg.type === 'default' &&
    style.bg.type === 'default' &&
    !style.bold &&
    !style.dim &&
    !style.italic &&
    style.underline === 'none' &&
    !style.blink &&
    !style.inverse &&
    !style.hidden &&
    !style.strikethrough &&
    !style.overline
  )
}

function attributeParams(style: TextStyle): string[] {
  const params: string[] = []
  if (style.bold) params.push('1')
  if (style.dim) params.push('2')
  if (style.italic) params.push('3')
  const underline = UNDERLINE_CODES[style.underline]
  if (underline !== '') params.push(underline)
  if (style.blink) params.push('5')
  if (style.inverse) params.push('7')
  if (style.hidden) params.push('8')
  if (style.strikethrough) params.push('9')
  if (style.overline) params.push('53')
  return params
}

/**
 * The escape sequences that enter `style` from the default style and leave it
 * again. A structured style that is the default emits nothing.
 */
export function styleToSgr(style: TextStyle): SgrEmission {
  if (isDefaultStyle(style)) {
    return {prefix: '', suffix: ''}
  }
  const params = ['0', ...attributeParams(style), ...colorParams(style.fg, 'fg'), ...colorParams(style.bg, 'bg')]
  return {prefix: `${ESC}[${params.join(';')}m`, suffix: RESET}
}
