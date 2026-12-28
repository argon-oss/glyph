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

const csiFunctionNames: Record<string, KeyName> = {
  P: 'f1', Q: 'f2', R: 'f3', S: 'f4',
}

const kittyFunctionNames: Record<number, KeyName> = {
  57364: 'f1', 57365: 'f2', 57366: 'f3', 57367: 'f4',
  57368: 'f5', 57369: 'f6', 57370: 'f7', 57371: 'f8',
  57372: 'f9', 57373: 'f10', 57374: 'f11', 57375: 'f12',
  57376: 'f13', 57377: 'f14', 57378: 'f15', 57379: 'f16',
  57380: 'f17', 57381: 'f18', 57382: 'f19', 57383: 'f20',
  57384: 'f21', 57385: 'f22', 57386: 'f23', 57387: 'f24',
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
  const functionName = kittyFunctionNames[code]
  if (functionName !== undefined) {
    return key(null, functionName, mods, sequence, eventType)
  }
  if ((code >= 57388 && code <= 57413) || code < 32) return unknown(sequence)
  return key(String.fromCodePoint(code), null, mods, sequence, eventType)
}

/**
 * Decode `CSI unicode[:alternate-key-codes] ; modifiers[:event-type] ;
 * text-as-codepoints u`. The text field is the third semicolon group; the
 * key code must be a valid scalar value, alternate codes must be digits.
 */
function decodeKitty(sequence: string, params: string): DecodedKey {
  const groups = params.split(';')
  if (groups.length > 3) return unknown(sequence)
  const keyGroup = groups[0]
  if (keyGroup === undefined) return unknown(sequence)
  const keyParts = keyGroup.split(':')
  const codePart = keyParts[0]
  if (codePart === undefined) return unknown(sequence)
  const codes = numericParams(codePart)
  if (codes === null || codes.length !== 1) return unknown(sequence)
  const code = codes[0]
  if (code === undefined || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
    return unknown(sequence)
  }
  for (const alternate of keyParts.slice(1)) {
    const parsed = numericParams(alternate)
    if (parsed === null || parsed.length !== 1) return unknown(sequence)
  }

  let mods = noModifiers
  let eventType: 1 | 2 | 3 = 1
  const modGroup = groups[1]
  if (modGroup !== undefined && modGroup !== '') {
    const modParts = modGroup.split(':')
    if (modParts.length > 2) return unknown(sequence)
    const modRaw = modParts[0]
    if (modRaw === undefined) return unknown(sequence)
    const modParams = numericParams(modRaw)
    if (modParams === null || modParams.length !== 1) return unknown(sequence)
    const encoding = modParams[0]
    if (encoding === undefined || encoding < 1) return unknown(sequence)
    mods = decodeKittyModifiers(encoding)
    const eventPart = modParts[1]
    if (eventPart !== undefined && eventPart !== '') {
      const event = numericParams(eventPart)
      const eventValue = event !== null && event.length === 1 ? event[0] : undefined
      if (eventValue !== 1 && eventValue !== 2 && eventValue !== 3) return unknown(sequence)
      eventType = eventValue
    }
  }
  const textGroup = groups[2]
  if (textGroup !== undefined && textGroup !== '') {
    const text = codepointsFromText(textGroup)
    if (text === null) return unknown(sequence)
    return key(text, null, mods, sequence, eventType)
  }
  return decodeKittyCodepoint(sequence, code, mods, eventType)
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
  // CSI Z is shift+tab; CSI 1;m P/Q/R/S are modified F1-F4. The R form is
  // reachable here only because cursor-position decoding declines the
  // exact 1;m shape (m in 2..16) as the legacy modified-F3 ambiguity.
  if (final === 'Z' && params === '') {
    return key(null, 'tab', modifiers(true, false, false, false), sequence)
  }
  const functionName = csiFunctionNames[final]
  if (functionName !== undefined) {
    const parts = numericParams(params)
    if (parts === null || parts.length !== 2 || parts[0] !== 1) return unknown(sequence)
    const mod = parts[1]
    if (mod === undefined || mod < 1) return unknown(sequence)
    return key(null, functionName, decodeXtermModifiers(mod), sequence)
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
