/**
 * CSI (Control Sequence Introducer) interpreter: `ESC [ params intermediates
 * final` -> Action.
 *
 * Invariants:
 * - Every raw CSI sequence produces at least one Action and no input byte is
 *   dropped: a recognised command maps to its semantic action, anything else
 *   (unknown final, private prefix on a command that does not take one,
 *   non-private SM/RM, malformed parameters, ...) maps to
 *   `{type: 'unknown', sequence: raw}`.
 * - Numeric parameters use the ECMA-48 defaults: an omitted or zero count or
 *   position selects the default (1 for counts and coordinates), so `CSI A`
 *   and `CSI 0 A` both move one row up. Only the text before the first `:`
 *   of a parameter is its numeric value; subparameters are ignored by CSI
 *   commands other than SGR.
 * - SGR is returned as `{type: 'sgr', params}`; applying it to the style is
 *   the parser's job. The params string is the raw text between CSI and `m`.
 * - DECSTBM reports `bottom: null` when the bottom margin is omitted or 0:
 *   the parser has no screen height and leaves that resolution to the
 *   consumer.
 * - `CSI ? N h` / `CSI ? N l` yields one mode action per mode parameter.
 */

import {CSI_PREFIX, isIntermediateByte} from './ansi.ts'
import {cursorShapeFor} from './dec.ts'
import type {Action, CursorDirection, EraseRegion} from './types.ts'

/** Final bytes of the CSI commands this layer interprets. */
const FINAL = {
  CUU: 'A',
  CUD: 'B',
  CUF: 'C',
  CUB: 'D',
  CNL: 'E',
  CPL: 'F',
  CHA: 'G',
  CUP: 'H',
  ED: 'J',
  EL: 'K',
  SU: 'S',
  SD: 'T',
  ECH: 'X',
  VPA: 'd',
  HVP: 'f',
  SM: 'h',
  RM: 'l',
  SGR: 'm',
  DECSCUSR: 'q',
  DECSTBM: 'r',
  SCOSC: 's',
  SCORC: 'u',
} as const

const PRIVATE_MARKERS = '<>=?'

const ERASE_DISPLAY: Readonly<Record<number, EraseRegion | 'scrollback'>> = {
  0: 'toEnd',
  1: 'toStart',
  2: 'all',
  3: 'scrollback',
}

const ERASE_LINE: Readonly<Record<number, EraseRegion>> = {
  0: 'toEnd',
  1: 'toStart',
  2: 'all',
}

/** The raw parts of a CSI sequence, split at the final byte. */
type CsiParts = {
  readonly raw: string
  readonly privateMarker: string
  readonly paramText: string
  readonly intermediates: string
  readonly final: string
}

/** Split a raw CSI sequence into private marker, parameter text, intermediates, final. */
function splitCsi(raw: string): CsiParts {
  const body = raw.slice(CSI_PREFIX.length)
  const final = body.slice(-1)
  let rest = body.slice(0, -1)
  let privateMarker = ''
  const first = rest.charAt(0)
  if (first !== '' && PRIVATE_MARKERS.includes(first)) {
    privateMarker = first
    rest = rest.slice(1)
  }
  let split = rest.length
  for (let i = 0; i < rest.length; i++) {
    if (isIntermediateByte(rest.charCodeAt(i))) {
      split = i
      break
    }
  }
  return {
    raw,
    privateMarker,
    paramText: rest.slice(0, split),
    intermediates: rest.slice(split),
    final,
  }
}

/** Numeric value of one parameter token (the text before its first `:`), or null. */
function numeric(token: string): number | null {
  const digits = token.split(':', 1)[0] ?? ''
  if (!/^[0-9]+$/.test(digits)) return null
  return Number.parseInt(digits, 10)
}

function paramsOf(paramText: string): (number | null)[] {
  return paramText === '' ? [] : paramText.split(';').map(numeric)
}

/** Parameter at `index`; `fallback` when omitted, zero, or non-numeric. */
function countAt(params: readonly (number | null)[], index: number, fallback: number): number {
  const value = params[index]
  return value === null || value === undefined || value === 0 ? fallback : value
}

function unknown(raw: string): Action {
  return {type: 'unknown', sequence: raw}
}

function move(direction: CursorDirection, params: readonly (number | null)[]): Action {
  return {type: 'cursor', direction, count: countAt(params, 0, 1)}
}

function parseErase(final: string, params: readonly (number | null)[], raw: string): Action {
  const selector = params[0] ?? 0
  if (final === FINAL.ED) {
    const region = ERASE_DISPLAY[selector]
    if (region === undefined) return unknown(raw)
    if (region === 'scrollback') return {type: 'erase', target: 'scrollback'}
    return {type: 'erase', target: 'display', region}
  }
  if (final === FINAL.EL) {
    const region = ERASE_LINE[selector]
    if (region === undefined) return unknown(raw)
    return {type: 'erase', target: 'line', region}
  }
  return {type: 'erase', target: 'chars', count: countAt(params, 0, 1)}
}

/** `CSI ? mode h/l`: one mode action per parameter. */
function parsePrivateModes(parts: CsiParts, params: readonly (number | null)[]): Action[] {
  const enabled = parts.final === FINAL.SM
  const actions: Action[] = []
  for (const mode of params) {
    if (mode === null) continue
    actions.push({type: 'mode', mode, enabled})
  }
  // A private mode sequence with no usable parameter selects nothing; it is
  // still surfaced rather than dropped.
  return actions.length === 0 ? [unknown(parts.raw)] : actions
}

function parsePlain(final: string, params: readonly (number | null)[], raw: string): Action | null {
  switch (final) {
    case FINAL.SGR:
      return {type: 'sgr', params: raw.slice(CSI_PREFIX.length, -1)}
    case FINAL.CUU:
      return move('up', params)
    case FINAL.CUD:
      return move('down', params)
    case FINAL.CUF:
      return move('forward', params)
    case FINAL.CUB:
      return move('back', params)
    case FINAL.CNL:
      return move('nextLine', params)
    case FINAL.CPL:
      return move('prevLine', params)
    case FINAL.CHA:
      return {type: 'cursorColumn', col: countAt(params, 0, 1)}
    case FINAL.CUP:
    case FINAL.HVP:
      return {
        type: 'cursorPosition',
        row: countAt(params, 0, 1),
        col: countAt(params, 1, 1),
      }
    case FINAL.VPA:
      return {type: 'cursorRow', row: countAt(params, 0, 1)}
    case FINAL.ED:
    case FINAL.EL:
    case FINAL.ECH:
      return parseErase(final, params, raw)
    case FINAL.SU:
      return {type: 'scroll', direction: 'up', count: countAt(params, 0, 1)}
    case FINAL.SD:
      return {type: 'scroll', direction: 'down', count: countAt(params, 0, 1)}
    case FINAL.DECSTBM: {
      const top = countAt(params, 0, 1)
      const bottom = countAt(params, 1, 0)
      return {type: 'region', top, bottom: bottom === 0 ? null : bottom}
    }
    case FINAL.SCOSC:
      return {type: 'cursorSave'}
    case FINAL.SCORC:
      return {type: 'cursorRestore'}
    default:
      return null
  }
}

/** Interpret one raw CSI sequence (`ESC [ ... final`). */
export function parseCsi(raw: string): Action[] {
  const parts = splitCsi(raw)
  const params = paramsOf(parts.paramText)
  const {final, privateMarker, intermediates} = parts

  if (privateMarker === '' && intermediates === '') {
    const action = parsePlain(final, params, raw)
    return [action ?? unknown(raw)]
  }

  if (privateMarker === '?' && (final === FINAL.SM || final === FINAL.RM)) {
    return parsePrivateModes(parts, params)
  }

  if (privateMarker === '' && intermediates === ' ' && final === FINAL.DECSCUSR) {
    const shape = cursorShapeFor(countAt(params, 0, 0))
    return [{type: 'cursorStyle', style: shape.shape, blinking: shape.blinking}]
  }

  return [unknown(raw)]
}
