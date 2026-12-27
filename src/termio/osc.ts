/**
 * OSC (Operating System Command) interpreter: `ESC ] command ; data
 * (BEL | ST)` -> Action.
 *
 * Invariants:
 * - The content passed in is the text between the introducer and its
 *   terminator. Every content yields exactly one Action: title (0/1/2),
 *   hyperlink (8), tab status (21337), or `unknown` carrying the full
 *   `ESC ] <content>` text.
 * - OSC 8: `params;uri`. A URI that is empty closes the link (`uri: ''`,
 *   `params: ''` when the close sequence carried none). `params` is the raw
 *   parameter string, never parsed into a map, so repeated keys and ordering
 *   reach the consumer intact. Semicolons inside the URI are preserved.
 * - OSC 21337 tab status: `key=value` pairs separated by `;` with `\;` and
 *   `\\` escapes inside values. A field that is absent means "no change",
 *   a bare key or `key=` means "clear" (`null`), a value means "set". An
 *   omitted total frame is the whole line. Unknown keys are ignored. A color
 *   that cannot be parsed leaves that field unchanged rather than clearing it.
 */

import {OSC_PREFIX} from './ansi.ts'
import type {Action, Color, TabStatusAction} from './types.ts'

/** OSC command numbers interpreted by this layer. */
export const OSC = {
  TITLE_AND_ICON: 0,
  ICON: 1,
  TITLE: 2,
  HYPERLINK: 8,
  TAB_STATUS: 21337,
} as const

function unknown(content: string): Action {
  return {type: 'unknown', sequence: `${OSC_PREFIX}${content}`}
}

/** Parse the command number of an OSC payload; null when it is not numeric. */
function commandOf(content: string, semicolon: number): number | null {
  const command = semicolon >= 0 ? content.slice(0, semicolon) : content
  if (!/^[0-9]+$/.test(command)) return null
  return Number.parseInt(command, 10)
}

function parseTitle(kind: 'both' | 'icon' | 'window', text: string): Action {
  return {type: 'title', kind, text}
}

function parseHyperlink(data: string): Action {
  const separator = data.indexOf(';')
  if (separator < 0) return {type: 'link', uri: '', params: ''}
  const params = data.slice(0, separator)
  const uri = data.slice(separator + 1)
  return {type: 'link', uri, params}
}

/** Parse `#RRGGBB` or `rgb:R/G/B` (1-4 hex digits per component) into RGB. */
export function parseOscColor(spec: string): Color | null {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(spec)
  if (hex !== null) {
    const [, r, g, b] = hex
    if (r === undefined || g === undefined || b === undefined) return null
    return {type: 'rgb', r: Number.parseInt(r, 16), g: Number.parseInt(g, 16), b: Number.parseInt(b, 16)}
  }
  const rgb = /^rgb:([0-9a-f]{1,4})\/([0-9a-f]{1,4})\/([0-9a-f]{1,4})$/i.exec(spec)
  if (rgb !== null) {
    const [, r, g, b] = rgb
    if (r === undefined || g === undefined || b === undefined) return null
    // XParseColor: N hex digits are a fraction of 16^N - 1, scaled to 8 bits.
    const scale = (digits: string): number =>
      Math.round((Number.parseInt(digits, 16) / (16 ** digits.length - 1)) * 255)
    return {type: 'rgb', r: scale(r), g: scale(g), b: scale(b)}
  }
  return null
}

/** Split `k=v;k=v` honoring `\;` and `\\`; a key without `=` has an empty value. */
function splitTabPairs(data: string): Map<string, string> {
  const pairs = new Map<string, string>()
  let key = ''
  let value = ''
  let inValue = false
  let escaped = false
  const commit = (): void => {
    if (key !== '' || inValue) pairs.set(key, value)
    key = ''
    value = ''
    inValue = false
  }
  for (const char of data) {
    if (escaped) {
      if (inValue) value += char
      else key += char
      escaped = false
    } else if (char === '\\') {
      escaped = true
    } else if (char === ';') {
      commit()
    } else if (char === '=' && !inValue) {
      inValue = true
    } else if (inValue) {
      value += char
    } else {
      key += char
    }
  }
  commit()
  return pairs
}

/**
 * Build a tab status action from the pairs present. A field is included only
 * when its key was mentioned: `undefined` = unchanged, `null` = cleared.
 * A malformed color spec is not a clear and not a color: the field is left
 * unmentioned, because the sender asked for a color we cannot represent.
 */
function parseTabStatus(data: string): TabStatusAction {
  const pairs = splitTabPairs(data)
  const statusData: {indicator?: Color | null; status?: string | null; statusColor?: Color | null} = {}

  const indicator = pairs.get('indicator')
  if (indicator !== undefined) {
    if (indicator === '') statusData.indicator = null
    else {
      const color = parseOscColor(indicator)
      if (color !== null) statusData.indicator = color
    }
  }
  const status = pairs.get('status')
  if (status !== undefined) statusData.status = status === '' ? null : status
  const statusColor = pairs.get('status-color')
  if (statusColor !== undefined) {
    if (statusColor === '') statusData.statusColor = null
    else {
      const color = parseOscColor(statusColor)
      if (color !== null) statusData.statusColor = color
    }
  }
  return {type: 'tabstatus', ...statusData}
}

/** Interpret the content of one OSC sequence (without introducer/terminator). */
export function parseOsc(content: string): Action {
  const semicolon = content.indexOf(';')
  const command = commandOf(content, semicolon)
  const data = semicolon >= 0 ? content.slice(semicolon + 1) : ''
  switch (command) {
    case OSC.TITLE_AND_ICON:
      return parseTitle('both', data)
    case OSC.ICON:
      return parseTitle('icon', data)
    case OSC.TITLE:
      return parseTitle('window', data)
    case OSC.HYPERLINK:
      return parseHyperlink(data)
    case OSC.TAB_STATUS:
      return parseTabStatus(data)
    default:
      return unknown(content)
  }
}
