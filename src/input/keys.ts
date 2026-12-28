/**
 * Key sequence decoding: legacy control codes, CSI/SS3 function keys, xterm
 * modifier encoding, kitty keyboard protocol and xterm modifyOtherKeys.
 *
 * Invariant: a decoded key always has either `name` or `text` set; anything
 * that cannot be interpreted as a key is reported as unknown so the caller can
 * surface an unknown response rather than dropping input.
 */

import type {KeyEvent, KeyModifiers, KeyName} from './types.ts'

export type DecodedKey = KeyEvent | {readonly type: 'unknown'; readonly sequence: string}

const noModifiers: KeyModifiers = {ctrl: false, shift: false, meta: false, super: false}

function modifiers(shift: boolean, meta: boolean, ctrl: boolean, super_: boolean): KeyModifiers {
  return {shift, meta, ctrl, super: super_}
}

/** xterm/CSI modifier encoding: 1 + (shift 1 | alt 2 | ctrl 4 | super 8). */
function decodeXtermModifiers(encoding: number): KeyModifiers {
  const bits = encoding - 1
  return modifiers(
    (bits & 1) !== 0,
    (bits & 2) !== 0,
    (bits & 4) !== 0,
    (bits & 8) !== 0,
  )
}

/** Kitty modifier encoding: 1 + (shift 1 | alt 2 | ctrl 4 | super 8 | meta 32). */
function decodeKittyModifiers(encoding: number): KeyModifiers {
  const bits = encoding - 1
  return modifiers(
    (bits & 1) !== 0,
    (bits & 2) !== 0 || (bits & 32) !== 0,
    (bits & 4) !== 0,
    (bits & 8) !== 0,
  )
}

function key(
  text: string | null,
  name: KeyName | null,
  mods: KeyModifiers,
  sequence: string,
  eventType: 1 | 2 | 3 = 1,
): KeyEvent {
  return {type: 'key', text, name, modifiers: mods, eventType, sequence}
}

function unknown(sequence: string): DecodedKey {
  return {type: 'unknown', sequence}
}

const csiLetterNames: Record<string, KeyName> = {
  A: 'up', B: 'down', C: 'right', D: 'left',
  H: 'home', F: 'end',
}

const ss3LetterNames: Record<string, KeyName> = {
  A: 'up', B: 'down', C: 'right', D: 'left',
  H: 'home', F: 'end',
  P: 'f1', Q: 'f2', R: 'f3', S: 'f4',
}

const tildeNames: Record<string, KeyName> = {
  '1': 'home', '2': 'insert', '3': 'delete', '4': 'end',
  '5': 'pageup', '6': 'pagedown', '7': 'home', '8': 'end',
  '11': 'f1', '12': 'f2', '13': 'f3', '14': 'f4', '15': 'f5',
  '17': 'f6', '18': 'f7', '19': 'f8', '20': 'f9', '21': 'f10',
  '23': 'f11', '24': 'f12',
}

/** Parse a semicolon-separated list of non-negative integers, or null if invalid. */
function numericParams(raw: string): number[] | null {
  if (raw.length === 0) return null
  const result: number[] = []
  for (const part of raw.split(';')) {
    if (!/^\d+$/.test(part)) return null
    const value = Number(part)
    if (!Number.isSafeInteger(value)) return null
    result.push(value)
  }
  return result
}

/** Parse a colon-separated list of Unicode codepoints (kitty text-as-codepoints). */
function codepointsFromText(textParam: string): string | null {
  const parts = textParam.split(':')
  if (parts.length === 0) return null
  let result = ''
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null
    const code = Number(part)
    if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return null
    result += String.fromCodePoint(code)
  }
  return result
}

/** Map a kitty functional/Unicode keycode to its key event. */
function decodeKittyCodepoint(sequence: string, code: number, mods: KeyModifiers, eventType: 1 | 2 | 3): DecodedKey {
  switch (code) {
    case 9: return key(null, 'tab', mods, sequence, eventType)
    case 13: return key(null, 'return', mods, sequence, eventType)
    case 27: return key(null, 'escape', mods, sequence, eventType)
    case 32: return key(' ', null, mods, sequence, eventType)
    case 127: return key(null, 'backspace', mods, sequence, eventType)
    case 57344: return key(null, 'escape', mods, sequence, eventType)
    case 57345: return key(null, 'return', mods, sequence, eventType)
    case 57346: return key(null, 'tab', mods, sequence, eventType)
    case 57347: return key(null, 'backspace', mods, sequence, eventType)
    case 57348: return key(null, 'insert', mods, sequence, eventType)
    case 57349: return key(null, 'delete', mods, sequence, eventType)
    case 57350: return key(null, 'left', mods, sequence, eventType)
    case 57351: return key(null, 'right', mods, sequence, eventType)
    case 57352: return key(null, 'up', mods, sequence, eventType)
    case 57353: return key(null, 'down', mods, sequence, eventType)
    case 57354: return key(null, 'pageup', mods, sequence, eventType)
    case 57355: return key(null, 'pagedown', mods, sequence, eventType)
    case 57356: return key(null, 'home', mods, sequence, eventType)
    case 57357: return key(null, 'end', mods, sequence, eventType)
    case 57358: return key(null, 'capslock', mods, sequence, eventType)
    case 57359: return unknown(sequence)
    case 57360: return key(null, 'numlock', mods, sequence, eventType)
    case 57361: return key(null, 'printscreen', mods, sequence, eventType)
    case 57362: return key(null, 'pause', mods, sequence, eventType)
    case 57363: return key(null, 'menu', mods, sequence, eventType)
    default: break
  }
  if (code >= 57364 && code <= 57375) {
    return key(null, `f${code - 57364 + 13}` as KeyName, mods, sequence, eventType)
  }
  if (code >= 57376 && code <= 57413 || code < 32) return unknown(sequence)
  return key(String.fromCodePoint(code), null, mods, sequence, eventType)
}

/** Decode `CSI unicode [; modifiers[:event-type][:text-as-codepoints]] u`. */
function decodeKitty(sequence: string, params: string): DecodedKey {
  const semicolon = params.indexOf(';')
  const keyPart = semicolon < 0 ? params : params.slice(0, semicolon)
  const rest = semicolon < 0 ? '' : params.slice(semicolon + 1)
  const restParts = rest.split(';')
  const codes = numericParams(keyPart)
  if (codes === null || codes.length < 1 || codes.length > 3) return unknown(sequence)
  const [code] = codes
  if (code === undefined) return unknown(sequence)

  let eventType: 1 | 2 | 3 = 1

  if (restParts.length > 0 && restParts[0] !== '') {
    const modParts = restParts[0]!.split(':')
    const first = modParts[0] === undefined ? null : numericParams(modParts[0])
    if (first === null || first.length !== 1 || first[0] === undefined || first[0] < 1) {
      return unknown(sequence)
    }
    const mods = decodeKittyModifiers(first[0])
    const eventPart = modParts[1]
    if (eventPart !== undefined && eventPart !== '') {
      const event = numericParams(eventPart)
      if (event === null || event.length !== 1 || (event[0] !== 1 && event[0] !== 2 && event[0] !== 3)) {
        return unknown(sequence)
      }
      eventType = event[0]
    }
    const textPart = modParts[2]
    if (textPart !== undefined && textPart !== '') {
      const text = codepointsFromText(textPart)
      if (text === null) return unknown(sequence)
      return key(text, null, mods, sequence, eventType)
    }
    return decodeKittyCodepoint(sequence, code, mods, eventType)
  }
  if (restParts.length > 1 && restParts[1] !== undefined && restParts[1] !== '') {
    const text = codepointsFromText(restParts[1])
    if (text === null) return unknown(sequence)
    return key(text, null, noModifiers, sequence, eventType)
  }
  return decodeKittyCodepoint(sequence, code, noModifiers, eventType)
}

/** Decode `CSI 27 ; modifier ; keycode ~` (xterm modifyOtherKeys). */
function decodeModifyOtherKeys(sequence: string, params: string): DecodedKey {
  const parts = numericParams(params)
  if (parts === null || parts.length !== 3 || parts[0] !== 27) return unknown(sequence)
  const mod = parts[1]
  const code = parts[2]
  if (mod === undefined || code === undefined || mod < 1) return unknown(sequence)
  const mods = decodeXtermModifiers(mod)
  switch (code) {
    case 9: return key(null, 'tab', mods, sequence)
    case 13: return key(null, 'return', mods, sequence)
    case 27: return key(null, 'escape', mods, sequence)
    case 32: return key(' ', null, mods, sequence)
    case 127: return key(null, 'backspace', mods, sequence)
    default: break
  }
  if (code < 32 || code >= 57344) return unknown(sequence)
  return key(String.fromCodePoint(code), null, mods, sequence)
}

/** Decode a plain control byte (0x00..0x1F, 0x7F). */
function decodeControl(byte: number, ch: string): KeyEvent {
  if (ch === '\r' || ch === '\n') return key(null, 'return', noModifiers, ch)
  if (ch === '\t') return key(null, 'tab', noModifiers, ch)
  if (ch === '\x7f' || ch === '\x08') return key(null, 'backspace', noModifiers, ch)
  if (byte === 0) return key(null, 'space', modifiers(false, false, true, false), ch)
  if (byte >= 1 && byte <= 0x1a) {
    return key(String.fromCharCode(byte + 0x60), null, modifiers(false, false, true, false), ch)
  }
  const symbols: Record<number, string> = {0x1c: '\\', 0x1d: ']', 0x1e: '^', 0x1f: '_'}
  const symbol = symbols[byte]
  if (symbol !== undefined) {
    return key(symbol, null, modifiers(false, false, true, false), ch)
  }
  return key(null, 'escape', noModifiers, ch)
}

/** Decode standard CSI function keys and their xterm modifier forms. */
function decodeCsiKeys(sequence: string, params: string, final: string | undefined): DecodedKey {
  if (final === undefined) return unknown(sequence)
  if (final === '~') {
    const parts = numericParams(params)
    if (parts === null || parts.length < 1 || parts.length > 2) return unknown(sequence)
    const n = parts[0]
    if (n === undefined) return unknown(sequence)
    const name = tildeNames[String(n)]
    if (name === undefined) return unknown(sequence)
    if (parts.length === 1) return key(null, name, noModifiers, sequence)
    const mod = parts[1]
    if (mod !== undefined && mod >= 1) return key(null, name, decodeXtermModifiers(mod), sequence)
    return unknown(sequence)
  }
  const name = csiLetterNames[final]
  if (name === undefined) return unknown(sequence)
  if (params === '') return key(null, name, noModifiers, sequence)
  const parts = numericParams(params)
  if (parts === null || parts.length !== 2 || parts[0] !== 1) return unknown(sequence)
  const mod = parts[1]
  if (mod === undefined || mod < 1) return unknown(sequence)
  return key(null, name, decodeXtermModifiers(mod), sequence)
}

/** Decode a complete escape sequence token (starting with ESC). */
export function decodeSequence(sequence: string): DecodedKey {
  if (sequence === '\x1b') return key(null, 'escape', noModifiers, sequence)

  if (sequence.startsWith('\x1b[')) {
    const body = sequence.slice(2)
    const final = body[body.length - 1]
    const params = body.slice(0, -1)

    if (final === 'u') return decodeKitty(sequence, params)
    if (final === '~' && params.startsWith('27;')) return decodeModifyOtherKeys(sequence, params)
    if (params.includes('<') || params.includes('?') || params.includes('>')) return unknown(sequence)
    return decodeCsiKeys(sequence, params, final)
  }

  if (sequence.startsWith('\x1bO') && sequence.length === 3) {
    const final = sequence[2]
    if (final !== undefined) {
      const name = ss3LetterNames[final]
      if (name !== undefined) return key(null, name, noModifiers, sequence)
    }
    return unknown(sequence)
  }

  if (sequence.startsWith('\x1b')) {
    const rest = [...sequence.slice(1)]
    const ch = rest.length === 1 ? rest[0] : undefined
    if (ch !== undefined) {
      const code = ch.codePointAt(0)
      if (code !== undefined) {
        if (code <= 0x1f || code === 0x7f) {
          const control = decodeControl(code, ch)
          return key(control.text, control.name, modifiers(false, true, control.modifiers.ctrl, false), sequence)
        }
        return key(ch, null, modifiers(false, true, false, false), sequence)
      }
    }
  }

  return unknown(sequence)
}

/** Decode plain (non-ESC) input text: control bytes and printable characters. */
export function decodeText(text: string): KeyEvent[] {
  const events: KeyEvent[] = []
  for (const ch of text) {
    const code = ch.codePointAt(0)
    if (code === undefined) continue
    if (code < 0x20 || code === 0x7f) {
      events.push(decodeControl(code, ch))
    } else {
      events.push(key(ch, null, noModifiers, ch))
    }
  }
  return events
}
