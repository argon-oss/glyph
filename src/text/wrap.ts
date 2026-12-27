/**
 * Fitting plain text into a column width.
 *
 * Invariants:
 * - `wrap` preserves every non-space cluster of the input in order. Each
 *   output line is at most `width` cells wide, except that a single cluster
 *   wider than `width` (for example a CJK ideograph at width 1) is placed
 *   alone on its line; clusters are never split. Input newlines are kept and
 *   each paragraph is wrapped independently.
 * - Break opportunities are runs of ASCII spaces. Spaces at a break are
 *   dropped, so output lines never end with a space; spaces between words
 *   that stay on one line are preserved. A word longer than `width` is broken
 *   at cluster boundaries, filling the remaining cells of the current line.
 * - Truncate modes never introduce a newline: the input is returned
 *   unchanged when it already fits; otherwise the kept part is cut at
 *   cluster boundaries and joined with U+2026 HORIZONTAL ELLIPSIS. The result
 *   is at most `width` cells wide and keeps only the start, the end, or both
 *   ends of the input.
 * - A width of zero or less yields an empty string for truncate modes and one
 *   cluster per line for `wrap`.
 */

import {graphemes} from './graphemes.ts'
import type {TextWrapMode} from './types.ts'
import {clusterWidth, stringWidth} from './width.ts'

const SPACE = ' '
const NEWLINE = '\n'
const ELLIPSIS = '\u2026'

/** A run of clusters with the cells they occupy. */
type Segment = {
  readonly text: string
  readonly clusters: readonly string[]
  readonly width: number
  readonly isSpace: boolean
}

/** Split a paragraph into space runs and words, the only break opportunities. */
function segmentParagraph(paragraph: string): Segment[] {
  const segments: Segment[] = []
  let clusters: string[] = []
  let text = ''
  let width = 0
  let currentIsSpace: boolean | null = null

  const flush = (): void => {
    if (currentIsSpace === null) return
    segments.push({text, clusters, width, isSpace: currentIsSpace === true})
  }

  for (const cluster of graphemes(paragraph)) {
    const isSpace = cluster === SPACE
    if (currentIsSpace !== null && isSpace !== currentIsSpace) {
      flush()
      clusters = []
      text = ''
      width = 0
    }
    currentIsSpace = isSpace
    clusters.push(cluster)
    text += cluster
    width += clusterWidth(cluster)
  }
  flush()
  return segments
}

/** Clusters of `clusters` taken from the start while they fit `budget` cells. */
function takePrefix(clusters: readonly string[], budget: number): string {
  let text = ''
  let used = 0
  for (const cluster of clusters) {
    const width = clusterWidth(cluster)
    if (used + width > budget) break
    text += cluster
    used += width
  }
  return text
}

/** Clusters of `clusters` taken from the end while they fit `budget` cells. */
function takeSuffix(clusters: readonly string[], budget: number): string {
  let text = ''
  let used = 0
  for (let index = clusters.length - 1; index >= 0; index--) {
    const cluster = clusters[index]
    if (cluster === undefined) continue
    const width = clusterWidth(cluster)
    if (used + width > budget) break
    text = cluster + text
    used += width
  }
  return text
}

/**
 * Greedy line filler for one paragraph. State is local to the call: the open
 * line, its width, and the run of spaces after the last word on it, which is
 * committed only if the next word starts on the same line.
 */
function wrapParagraph(paragraph: string, width: number): string[] {
  const lines: string[] = []
  let line = ''
  let lineWidth = 0
  let pending = ''
  let pendingWidth = 0

  const flush = (): void => {
    if (line !== '') lines.push(line)
    line = ''
    lineWidth = 0
  }
  const append = (text: string, textWidth: number): void => {
    line += text
    lineWidth += textWidth
  }

  // A word wider than the line is broken at cluster boundaries, filling the
  // current line first when its remaining cells can hold the word's start.
  const breakWord = (word: Segment): void => {
    const firstCluster = word.clusters[0]
    const firstWidth = firstCluster === undefined ? 0 : clusterWidth(firstCluster)
    if (line !== '' && pendingWidth + firstWidth <= width - lineWidth) {
      append(pending, pendingWidth)
    } else {
      flush()
    }
    pending = ''
    pendingWidth = 0

    for (const cluster of word.clusters) {
      const clusterW = clusterWidth(cluster)
      if (lineWidth > 0 && lineWidth + clusterW > width) flush()
      append(cluster, clusterW)
    }
  }

  for (const segment of segmentParagraph(paragraph)) {
    if (segment.isSpace) {
      pending += segment.text
      pendingWidth += segment.width
      continue
    }
    if (lineWidth + pendingWidth + segment.width <= width) {
      append(pending + segment.text, pendingWidth + segment.width)
      pending = ''
      pendingWidth = 0
    } else if (segment.width <= width) {
      // The word fits on a line of its own; the spaces at the break are dropped.
      flush()
      pending = ''
      pendingWidth = 0
      append(segment.text, segment.width)
    } else {
      breakWord(segment)
    }
  }
  flush()
  return lines
}

/** Word-wrap `text`, preserving existing newlines. */
function wrapToWidth(text: string, width: number): string {
  const paragraphs = text.split(NEWLINE)
  const lines: string[] = []
  for (const paragraph of paragraphs) {
    const wrapped = wrapParagraph(paragraph, width)
    if (wrapped.length === 0) lines.push('')
    else lines.push(...wrapped)
  }
  return lines.join(NEWLINE)
}

/** Cut `text` down to `width` cells, keeping the start. */
function truncateEnd(text: string, width: number): string {
  return takePrefix(graphemes(text), width - 1) + ELLIPSIS
}

/** Cut `text` down to `width` cells, keeping the end. */
function truncateStart(text: string, width: number): string {
  return ELLIPSIS + takeSuffix(graphemes(text), width - 1)
}

/** Cut `text` down to `width` cells, keeping both ends around an ellipsis. */
function truncateMiddle(text: string, width: number): string {
  const clusters = graphemes(text)
  const leftBudget = Math.floor(width / 2)
  const rightBudget = width - leftBudget - 1
  return takePrefix(clusters, leftBudget) + ELLIPSIS + takeSuffix(clusters, rightBudget)
}

/** Fit `text` into `width` cells according to `mode`. */
export function wrapText(text: string, width: number, mode: TextWrapMode): string {
  switch (mode) {
    case 'wrap':
      return wrapToWidth(text, width)
    case 'truncate':
    case 'truncate-end':
    case 'truncate-start':
    case 'truncate-middle': {
      if (width <= 0) return ''
      if (stringWidth(text) <= width) return text
      if (width === 1) return ELLIPSIS
      switch (mode) {
        case 'truncate':
        case 'truncate-end':
          return truncateEnd(text, width)
        case 'truncate-start':
          return truncateStart(text, width)
        case 'truncate-middle':
          return truncateMiddle(text, width)
      }
    }
  }
}
