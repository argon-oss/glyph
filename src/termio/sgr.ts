/**
 * SGR (Select Graphic Rendition) parameter parser.
 *
 * Invariants:
 * - `applySgr` is pure: it returns a new TextStyle and never mutates its
 *   input; the caller swaps the parser's current style for the result.
 * - Parameters are honoured left to right, so `1;31;22` ends non-bold red
 *   and `31;0` ends in the default style. An empty parameter is 0 (reset).
 * - Extended colors (38/48) accept both colon form (`38:2::r:g:b`,
 *   `38:5:n`) and semicolon form (`38;2;r;g;b`, `38;5;n`). The parameters
 *   consumed by an extended color are never reinterpreted as codes.
 * - A color component outside 0..255 is malformed: the color is left
 *   unchanged and nothing is clamped or guessed. Unsupported codes are
 *   skipped; SGR never throws.
 */

import type {Color, NamedColor, TextStyle, UnderlineStyle} from './types.ts'
import {defaultStyle} from './types.ts'

const NAMED_COLORS: readonly NamedColor[] = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
]

const UNDERLINE_STYLES: readonly UnderlineStyle[] = [
  'none',
  'single',
  'double',
  'curly',
  'dotted',
  'dashed',
]

/** One SGR parameter. `subparams` are the colon-separated values after the first. */
type SgrParam = {
  readonly value: number | null
  readonly subparams: readonly number[]
  readonly colon: boolean
}

/** An extended color (possibly invalid) and the number of params it spans. */
type ExtendedColor = {
  readonly color: Color | null
  readonly consumed: number
}

/** A component is valid iff it is an integer in 0..255. */
function inByteRange(value: number | null | undefined): value is number {
  return value !== null && value !== undefined && Number.isInteger(value) && value >= 0 && value <= 255
}

function isDigit(char: string): boolean {
  return char >= '0' && char <= '9'
}

/**
 * Split a raw SGR parameter string into parameters. An empty segment has a
 * null value, which the caller treats as 0. A trailing separator therefore
 * produces a final empty parameter, matching terminal behavior.
 */
function parseSgrParams(raw: string): SgrParam[] {
  if (raw === '') return [{value: null, subparams: [], colon: false}]
  const params: SgrParam[] = []
  let value: number | null = null
  let subparams: number[] = []
  let colon = false
  let digits = ''

  const flushNumber = (): void => {
    if (digits === '') return
    const n = Number.parseInt(digits, 10)
    if (colon) subparams.push(n)
    else value = n
    digits = ''
  }

  for (let i = 0; i < raw.length; i++) {
    const char = raw.charAt(i)
    if (char === ';') {
      flushNumber()
      params.push({value, subparams, colon})
      value = null
      subparams = []
      colon = false
    } else if (char === ':') {
      flushNumber()
      colon = true
    } else if (isDigit(char)) {
      digits += char
    } else {
      // Any other byte makes this parameter unusable; keep scanning so the
      // remaining parameters still apply.
      value = null
      subparams = []
      digits = ''
    }
  }
  flushNumber()
  params.push({value, subparams, colon})
  return params
}

function colorFromRgb(
  r: number | null | undefined,
  g: number | null | undefined,
  b: number | null | undefined,
): Color | null {
  if (!inByteRange(r) || !inByteRange(g) || !inByteRange(b)) return null
  return {type: 'rgb', r, g, b}
}

function colorFromParams(params: readonly SgrParam[], index: number, param: SgrParam): ExtendedColor {
  // Colon form keeps the whole color inside one parameter.
  if (param.colon) {
    const [mode, first, second, third, fourth] = param.subparams
    if (mode === 5 && inByteRange(first)) {
      return {color: {type: 'indexed', index: first}, consumed: 1}
    }
    if (mode === 2) {
      // `38:2:cs:r:g:b` carries a colorspace id; `38:2:r:g:b` does not.
      const withColorspace = param.subparams.length >= 5
      const color = withColorspace ? colorFromRgb(second, third, fourth) : colorFromRgb(first, second, third)
      return {color, consumed: 1}
    }
    return {color: null, consumed: 1}
  }

  // Semicolon form spreads the color over the following parameters.
  const mode = params[index + 1]?.value
  if (mode === 5) {
    const indexParam = params[index + 2]?.value
    return {color: inByteRange(indexParam) ? {type: 'indexed', index: indexParam} : null, consumed: 3}
  }
  if (mode === 2) {
    const color = colorFromRgb(params[index + 2]?.value, params[index + 3]?.value, params[index + 4]?.value)
    return {color, consumed: 5}
  }
  // Only the mode parameter is consumed. The operands of an unknown mode are
  // not guessed; they are interpreted as ordinary codes, as xterm does.
  return {color: null, consumed: mode === undefined ? 1 : 2}
}

/** Palette lookup by 0..15 index; null for indices outside the table. */
function paletteColor(index: number): Color | null {
  const name = NAMED_COLORS[index]
  return name === undefined ? null : {type: 'named', name}
}

function colorOrKeep(current: Color, color: Color | null): Color {
  return color === null ? current : color
}

function applyUnderlineCode(style: TextStyle, param: SgrParam): TextStyle {
  if (!param.colon) return {...style, underline: 'single'}
  const variant = param.subparams[0]
  if (variant === undefined) return {...style, underline: 'single'}
  const underline = UNDERLINE_STYLES[variant]
  return underline === undefined ? style : {...style, underline}
}

/**
 * Apply an SGR parameter string to a style and return the resulting style.
 * Input is the text between `CSI` and the final `m`.
 */
export function applySgr(raw: string, style: TextStyle): TextStyle {
  const params = parseSgrParams(raw)
  let next = style
  let i = 0
  while (i < params.length) {
    const param = params[i]
    if (param === undefined) break
    const code = param.value ?? 0

    if (code === 0) {
      next = defaultStyle()
      i += 1
    } else if (code === 1) {
      next = {...next, bold: true}
      i += 1
    } else if (code === 2) {
      next = {...next, dim: true}
      i += 1
    } else if (code === 3) {
      next = {...next, italic: true}
      i += 1
    } else if (code === 4) {
      next = applyUnderlineCode(next, param)
      i += 1
    } else if (code === 5 || code === 6) {
      next = {...next, blink: true}
      i += 1
    } else if (code === 7) {
      next = {...next, inverse: true}
      i += 1
    } else if (code === 8) {
      next = {...next, hidden: true}
      i += 1
    } else if (code === 9) {
      next = {...next, strikethrough: true}
      i += 1
    } else if (code === 21) {
      next = {...next, underline: 'double'}
      i += 1
    } else if (code === 22) {
      next = {...next, bold: false, dim: false}
      i += 1
    } else if (code === 23) {
      next = {...next, italic: false}
      i += 1
    } else if (code === 24) {
      next = {...next, underline: 'none'}
      i += 1
    } else if (code === 25) {
      next = {...next, blink: false}
      i += 1
    } else if (code === 27) {
      next = {...next, inverse: false}
      i += 1
    } else if (code === 28) {
      next = {...next, hidden: false}
      i += 1
    } else if (code === 29) {
      next = {...next, strikethrough: false}
      i += 1
    } else if (code === 53) {
      next = {...next, overline: true}
      i += 1
    } else if (code === 55) {
      next = {...next, overline: false}
      i += 1
    } else if (code >= 30 && code <= 37) {
      next = {...next, fg: colorOrKeep(next.fg, paletteColor(code - 30))}
      i += 1
    } else if (code === 39) {
      next = {...next, fg: {type: 'default'}}
      i += 1
    } else if (code >= 40 && code <= 47) {
      next = {...next, bg: colorOrKeep(next.bg, paletteColor(code - 40))}
      i += 1
    } else if (code === 49) {
      next = {...next, bg: {type: 'default'}}
      i += 1
    } else if (code >= 90 && code <= 97) {
      next = {...next, fg: colorOrKeep(next.fg, paletteColor(code - 90 + 8))}
      i += 1
    } else if (code >= 100 && code <= 107) {
      next = {...next, bg: colorOrKeep(next.bg, paletteColor(code - 100 + 8))}
      i += 1
    } else if (code === 38 || code === 48) {
      const extended = colorFromParams(params, i, param)
      next =
        code === 38
          ? {...next, fg: colorOrKeep(next.fg, extended.color)}
          : {...next, bg: colorOrKeep(next.bg, extended.color)}
      i += extended.consumed
    } else if (code === 58) {
      // TextStyle carries no underline color, but the parameters of 58 must
      // still be consumed so they are not misread as standalone codes.
      i += colorFromParams(params, i, param).consumed
    } else if (code === 59) {
      i += 1
    } else {
      i += 1
    }
  }
  return next
}
