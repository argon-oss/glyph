/**
 * Terminal cell width of plain text.
 *
 * Invariants:
 * - Width is additive over extended grapheme clusters: the width of a string
 *   is the sum of the widths of its clusters.
 * - A cluster is one cell wide unless it is East Asian wide (2), zero-width
 *   (0), or an emoji-presentation sequence (2). Ambiguous-width code points
 *   are narrow (1).
 * - Control characters (C0, DEL, C1) and tabs are zero-width here; tabs are
 *   expanded against column stops by `expandTabs`, not measured.
 * - ANSI escape sequences are ordinary characters: this layer measures plain
 *   text and never interprets terminal control.
 */

import {graphemes} from './graphemes.ts'
import {isEmoji, isEmojiModifier, isWide, isZeroWidth} from './unicode.ts'

const ZERO_WIDTH_JOINER = 0x200d
const VARIATION_SELECTOR_16 = 0xfe0f
const REGIONAL_INDICATOR_FIRST = 0x1f1e6
const REGIONAL_INDICATOR_LAST = 0x1f1ff

/** C0 controls (including tab), DEL and C1 controls occupy no cells. */
function isControl(codePoint: number): boolean {
  return codePoint < 0x20 || (codePoint >= 0x7f && codePoint <= 0x9f)
}

function isRegionalIndicator(codePoint: number): boolean {
  return codePoint >= REGIONAL_INDICATOR_FIRST && codePoint <= REGIONAL_INDICATOR_LAST
}

/**
 * The code point of a single `for...of` character. A string iteration step
 * always yields a non-empty character, so `codePointAt(0)` is defined; the
 * guard turns a violated assumption into a loud failure instead of a zero.
 */
function codePointOf(character: string): number {
  const codePoint = character.codePointAt(0)
  if (codePoint === undefined) {
    throw new Error(`for...of yielded an empty character: ${JSON.stringify(character)}`)
  }
  return codePoint
}

function codePointsOf(cluster: string): number[] {
  const codePoints: number[] = []
  for (const character of cluster) {
    codePoints.push(codePointOf(character))
  }
  return codePoints
}

/**
 * The base of a cluster is its first code point that renders a cell; leading
 * combining marks or format characters (e.g. a prepended Arabic sign) do not
 * hide the visible character that follows them.
 */
function clusterBase(codePoints: readonly number[]): number | null {
  for (const codePoint of codePoints) {
    if (!isControl(codePoint) && !isZeroWidth(codePoint)) return codePoint
  }
  return null
}

/** An emoji base with presentation-selecting companions renders as wide emoji. */
function isEmojiPresentationCluster(base: number, codePoints: readonly number[]): boolean {
  if (!isEmoji(base)) return false
  if (isRegionalIndicator(base)) {
    const next = codePoints[1]
    return next !== undefined && isRegionalIndicator(next)
  }
  for (const codePoint of codePoints) {
    if (
      codePoint === VARIATION_SELECTOR_16 ||
      codePoint === ZERO_WIDTH_JOINER ||
      isEmojiModifier(codePoint)
    ) {
      return true
    }
  }
  return false
}

/** Width of one extended grapheme cluster in terminal cells. */
export function clusterWidth(cluster: string): number {
  const codePoints = codePointsOf(cluster)
  const base = clusterBase(codePoints)
  if (base === null) return 0
  if (isEmojiPresentationCluster(base, codePoints)) return 2
  return isWide(base) ? 2 : 1
}

/** Width of a string in terminal cells. */
export function stringWidth(text: string): number {
  if (text === '') return 0
  let width = 0
  for (const cluster of graphemes(text)) {
    width += clusterWidth(cluster)
  }
  return width
}
