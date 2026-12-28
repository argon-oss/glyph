/**
 * Tab expansion against column stops.
 *
 * Invariants:
 * - A tab advances to the next stop column; tab stops repeat every `width`
 *   columns, counting from column 0 at the start of the string and after
 *   every newline. A CRLF pair counts as a newline: grapheme segmentation
 *   yields it as one cluster, so any cluster containing `\n` resets the column.
 * - Expansion is measured in terminal cells, so a tab after wide characters
 *   lands on the same stop as a tab after the same number of narrow cells.
 * - Input without a tab is returned unchanged.
 */

import {graphemes} from './graphemes.ts'
import {clusterWidth} from './width.ts'

/** The POSIX default tab interval in columns. */
export const DEFAULT_TAB_WIDTH = 8

const TAB = '\t'
const NEWLINE = '\n'

/**
 * Replace every tab in `text` with the spaces that reach the next tab stop.
 * `width` is the stop interval in columns and must be a positive integer;
 * an interval without stops is a caller error and throws instead of
 * fabricating an expansion.
 */
export function expandTabs(text: string, width: number = DEFAULT_TAB_WIDTH): string {
  if (!Number.isInteger(width) || width < 1) {
    throw new RangeError(`expandTabs: width must be a positive integer, got ${width}`)
  }
  if (!text.includes(TAB)) return text

  let result = ''
  let column = 0
  for (const cluster of graphemes(text)) {
    if (cluster === TAB) {
      const spaces = width - (column % width)
      result += ' '.repeat(spaces)
      column += spaces
    } else if (cluster.includes(NEWLINE)) {
      result += cluster
      column = 0
    } else {
      result += cluster
      column += clusterWidth(cluster)
    }
  }
  return result
}
