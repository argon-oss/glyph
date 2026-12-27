/**
 * Lookups over the generated Unicode tables.
 *
 * Invariants:
 * - Every table is a sorted list of disjoint inclusive ranges, so a lookup is
 *   a binary search and never depends on the order of the input.
 * - Property predicates are total: any code point in 0..0x10FFFF has an answer.
 */

import {
  EMOJI_MODIFIER_RANGES,
  EMOJI_RANGES,
  WIDE_RANGES,
  ZERO_WIDTH_RANGES,
} from './unicode-data.ts'

/** True when `codePoint` falls inside one of the inclusive `[start, end]` pairs. */
export function inRanges(ranges: readonly number[], codePoint: number): boolean {
  let low = 0
  let high = ranges.length / 2 - 1
  while (low <= high) {
    const mid = (low + high) >>> 1
    const start = ranges[mid * 2] ?? 0
    const end = ranges[mid * 2 + 1] ?? -1
    if (codePoint < start) {
      high = mid - 1
    } else if (codePoint > end) {
      low = mid + 1
    } else {
      return true
    }
  }
  return false
}

/** East_Asian_Width W or F: the code point occupies two terminal cells. */
export function isWide(codePoint: number): boolean {
  return inRanges(WIDE_RANGES, codePoint)
}

/** General_Category Mn, Mc, Me or Cf: the code point adds no cells. */
export function isZeroWidth(codePoint: number): boolean {
  return inRanges(ZERO_WIDTH_RANGES, codePoint)
}

/** Emoji property: the code point can take emoji presentation. */
export function isEmoji(codePoint: number): boolean {
  return inRanges(EMOJI_RANGES, codePoint)
}

/** Emoji_Modifier property: a skin tone modifier. */
export function isEmojiModifier(codePoint: number): boolean {
  return inRanges(EMOJI_MODIFIER_RANGES, codePoint)
}
