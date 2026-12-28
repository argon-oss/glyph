/**
 * Terminal response and SGR mouse decoding.
 *
 * Invariant: a response sequence is never delivered as a key. Only complete
 * sequences with unambiguous terminal syntax are interpreted; everything else
 * is surfaced as `{type: 'unknown', sequence}`.
 */

import type {KeyModifiers, MouseEvent, TerminalResponse} from './types.ts'

export type MouseOrResponse = MouseEvent | {readonly type: 'response'; readonly response: TerminalResponse}

function numericParams(raw: string): number[] | null {
  if (raw.length === 0) return []
  const result: number[] = []
  for (const part of raw.split(';')) {
    if (!/^\d+$/.test(part)) return null
    const value = Number(part)
    if (!Number.isSafeInteger(value)) return null
    result.push(value)
  }
  return result
}

function mouseModifiers(bits: number): KeyModifiers {
  return {
    ctrl: (bits & 16) !== 0,
    shift: (bits & 4) !== 0,
    meta: (bits & 8) !== 0,
    super: false,
  }
}

/** Decode `CSI < button ; col ; row M` or `m` (SGR 1006). */
export function decodeMouse(sequence: string): MouseEvent | null {
  if (!sequence.startsWith('\x1b[<')) return null
  const final = sequence[sequence.length - 1]
  if (final !== 'M' && final !== 'm') return null
  const params = numericParams(sequence.slice(3, -1))
  if (params === null || params.length !== 3) return null
  const [rawButton, col, row] = params
  if (rawButton === undefined || col === undefined || row === undefined) return null
  if (col < 1 || row < 1) return null

  const base = rawButton & 3
  const button: MouseEvent['button'] = base === 0 ? 'left' : base === 1 ? 'middle' : base === 2 ? 'right' : 'none'
  const modifiers = mouseModifiers(rawButton)
  const wheel: MouseEvent['wheel'] = (rawButton & 64) !== 0
    ? base === 0 ? 'up' : base === 1 ? 'down' : base === 2 ? 'left' : 'right'
    : null

  const kind: MouseEvent['kind'] = wheel !== null
    ? 'wheel'
    : final === 'm'
      ? 'release'
      : (rawButton & 32) !== 0
        ? button === 'none' ? 'move' : 'drag'
        : 'press'

  return {
    type: 'mouse', kind,
    button: wheel !== null ? 'none' : button,
    wheel, x: col - 1, y: row - 1, modifiers,
  }
}

/** Decode an inbound terminal response sequence, or null if it is not one. */
export function decodeResponse(sequence: string): TerminalResponse | null {
  if (sequence.startsWith('\x1b[')) return decodeCsiResponse(sequence)
  if (sequence.startsWith('\x1b]')) return decodeOscResponse(sequence)
  if (sequence.startsWith('\x1bP')) return decodeDcsResponse(sequence)
  return null
}

function decodeCsiResponse(sequence: string): TerminalResponse | null {
  const body = sequence.slice(2)
  const final = body[body.length - 1]
  const params = body.slice(0, -1)

  if (final === 'y' && params.startsWith('?') && params.endsWith('$')) {
    const parts = numericParams(params.slice(1, -1))
    if (parts !== null && parts.length === 2 && parts[0] !== undefined && parts[1] !== undefined) {
      return {type: 'decrpm', mode: parts[0], status: parts[1]}
    }
  }
  if (final === 'c' && params.startsWith('?')) {
    const parts = numericParams(params.slice(1))
    if (parts !== null) return {type: 'da1', params: parts}
  }
  if (final === 'c' && params.startsWith('>')) {
    const parts = numericParams(params.slice(1))
    if (parts !== null) return {type: 'da2', params: parts}
  }
  if (final === 'u' && params.startsWith('?')) {
    const parts = numericParams(params.slice(1))
    if (parts !== null && parts.length === 1 && parts[0] !== undefined) {
      return {type: 'kittyFlags', flags: parts[0]}
    }
  }
  if (final === 'R') {
    // Both the plain DSR/CPR form and the DECXCPR form (`?` prefix) report
    // the cursor position. The sole plain-form exception is the legacy
    // modified-F3 ambiguity: `CSI 1 ; m R` with m in 2..16 is a key event,
    // so it is declined here and decoded by the key decoder instead.
    const isPrivate = params.startsWith('?')
    const parts = numericParams(isPrivate ? params.slice(1) : params)
    if (parts !== null && parts.length === 2 && parts[0] !== undefined && parts[1] !== undefined) {
      if (!isPrivate && parts[0] === 1 && parts[1] >= 2 && parts[1] <= 16) return null
      return {type: 'cursorPosition', row: parts[0], column: parts[1]}
    }
  }
  if (final === 'I' && params === '') return {type: 'focus', focused: true}
  if (final === 'O' && params === '') return {type: 'focus', focused: false}
  return null
}

function decodeOscResponse(sequence: string): TerminalResponse | null {
  const body = sequence.slice(2)
  const terminator = body.endsWith('\x07') ? '\x07' : body.endsWith('\x1b\\') ? '\x1b\\' : null
  if (terminator === null) return null
  const content = body.slice(0, -terminator.length)
  const semicolon = content.indexOf(';')
  if (semicolon < 0) return null
  const code = content.slice(0, semicolon)
  if (!/^\d+$/.test(code)) return null
  return {type: 'osc', code: Number(code), data: content.slice(semicolon + 1)}
}

function decodeDcsResponse(sequence: string): TerminalResponse | null {
  const body = sequence.slice(2)
  const terminator = body.endsWith('\x07') ? '\x07' : body.endsWith('\x1b\\') ? '\x1b\\' : null
  if (terminator === null) return null
  const content = body.slice(0, -terminator.length)
  if (!content.startsWith('>|')) return null
  return {type: 'xtversion', name: content.slice(2)}
}
