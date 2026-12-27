/**
 * Interned value pools owned by a single `Screen`.
 *
 * Invariants:
 * - Ids are stable for the lifetime of the pool: the same value always maps
 *   to the same id and ids are never reused.
 * - Id 0 of the character pool is the single space `' '`, id 0 of the style
 *   pool is `defaultStyle()`, and id 0 of the hyperlink pool is "no link".
 * - Styles are interned by structural equality (`stylesEqual`), never by
 *   object identity, so an equal style built by the parser or by the caller
 *   shares one id.
 * - Pools are never reset; `resetScreen` and `resizeScreen` reuse them.
 */

import type {Color, TextStyle} from '../termio/index.ts'
import {defaultStyle, stylesEqual} from '../termio/index.ts'

export type CharPool = {
  readonly toId: Map<string, number>
  readonly byId: string[]
}

export type StylePool = {
  readonly toId: Map<string, number[]>
  readonly byId: TextStyle[]
}

export type LinkPool = {
  readonly toId: Map<string, number>
  readonly byId: Array<string | undefined>
}

export type Pools = {
  readonly chars: CharPool
  readonly styles: StylePool
  readonly links: LinkPool
}

/** The style of every empty cell and the suffix target of serialization. */
export const DEFAULT_STYLE: TextStyle = defaultStyle()

/** Create pools seeded with the three id-0 entries. */
export function createPools(): Pools {
  const pools: Pools = {
    chars: {toId: new Map([[' ', 0]]), byId: [' ']},
    styles: {toId: new Map(), byId: [defaultStyle()]},
    links: {toId: new Map(), byId: [undefined]},
  }
  const defaultKey = styleKey(defaultStyle())
  pools.styles.toId.set(defaultKey, [0])
  return pools
}

/** Pool id of a grapheme cluster string. */
export function internChar(pools: Pools, text: string): number {
  const existing = pools.chars.toId.get(text)
  if (existing !== undefined) return existing
  const id = pools.chars.byId.length
  pools.chars.byId.push(text)
  pools.chars.toId.set(text, id)
  return id
}

/** The string stored under a character-pool id. */
export function charText(pools: Pools, id: number): string {
  const text = pools.chars.byId[id]
  if (text === undefined) {
    throw new RangeError(`charText: no character with id ${id}`)
  }
  return text
}

function colorKey(color: Color): string {
  switch (color.type) {
    case 'default':
      return ''
    case 'named':
      return color.name
    case 'indexed':
      return `i${color.index}`
    case 'rgb':
      return `r${color.r},${color.g},${color.b}`
  }
}

/**
 * Canonical bucket key for a style. Two styles share a bucket only when they
 * may be equal; `stylesEqual` decides within the bucket.
 */
function styleKey(style: TextStyle): string {
  const fg = colorKey(style.fg)
  const bg = colorKey(style.bg)
  const flags =
    `${Number(style.bold)}${Number(style.dim)}${Number(style.italic)}` +
    `${Number(style.blink)}${Number(style.inverse)}${Number(style.hidden)}` +
    `${Number(style.strikethrough)}${Number(style.overline)}`
  return `${fg}|${bg}|${flags}|${style.underline}`
}

/** Pool id of a style, compared structurally. */
export function internStyle(pools: Pools, style: TextStyle): number {
  const key = styleKey(style)
  const bucket = pools.styles.toId.get(key)
  if (bucket !== undefined) {
    for (const id of bucket) {
      const candidate = pools.styles.byId[id]
      if (candidate !== undefined && stylesEqual(candidate, style)) return id
    }
  }
  const id = pools.styles.byId.length
  pools.styles.byId.push(style)
  if (bucket !== undefined) {
    bucket.push(id)
  } else {
    pools.styles.toId.set(key, [id])
  }
  return id
}

/** The style stored under a style-pool id. */
export function styleById(pools: Pools, id: number): TextStyle {
  const style = pools.styles.byId[id]
  if (style === undefined) {
    throw new RangeError(`styleById: no style with id ${id}`)
  }
  return style
}

/** Pool id of a hyperlink URI; 0 means "no hyperlink". */
export function internLink(pools: Pools, uri: string): number {
  const existing = pools.links.toId.get(uri)
  if (existing !== undefined) return existing
  const id = pools.links.byId.length
  pools.links.byId.push(uri)
  pools.links.toId.set(uri, id)
  return id
}

/** The hyperlink URI stored under a link-pool id; 0 is `undefined`. */
export function linkById(pools: Pools, id: number): string | undefined {
  const uri = pools.links.byId[id]
  if (id !== 0 && uri === undefined) {
    throw new RangeError(`linkById: no hyperlink with id ${id}`)
  }
  return uri
}
