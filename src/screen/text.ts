/**
 * Laying a single line of text onto the grid.
 *
 * Invariants:
 * - `setText` never wraps and never splits a cluster: input is one line, so
 *   `\n` or `\r` is a caller error and throws RangeError.
 * - `setText` never stores a control character: any C0 control
 *   (U+0000–U+001F, including `\n` and `\r`), DEL (U+007F) or C1 control
 *   (U+0080–U+009F) anywhere in the input throws RangeError before anything
 *   is written, so the grid is untouched. A control stored in a cell would
 *   be emitted verbatim by serialization, injecting terminal sequences;
 *   combining marks, ZWJ and variation selectors are not controls and
 *   still attach to their cluster as before.
 * - Clusters are laid left to right using the text layer's width for each
 *   extended grapheme cluster: narrow (1) takes one column, wide (2) takes a
 *   head and its spacer tail, zero-width clusters append to the cluster this
 *   call wrote last and are dropped when this call has written none yet.
 * - A cluster that does not fit in `[0, width)` is not written and takes no
 *   space: a cluster starting past the right edge ends the write, a wide
 *   cluster whose tail would cross the right edge ends the write, a cluster
 *   starting left of column 0 is skipped. No partial pair or clipped cluster
 *   is ever written.
 * - The return value is the column where the next cluster would be placed:
 *   `x` plus the widths of the clusters processed before the write ended.
 */

import type {TextStyle} from '../termio/index.ts'
import {stringWidth} from '../text/index.ts'
import type {Cell, CellWidth} from './grid.ts'
import {appendChar, cellIndex, getCell, inBounds, setCell} from './grid.ts'

const SEGMENTER = new Intl.Segmenter('en', {granularity: 'grapheme'})

export type SetTextOptions = {
  readonly hyperlink?: string
  readonly noSelect?: boolean
}

/**
 * Write `text` starting at column `x` of row `y`, without wrapping.
 * Returns the column where the next cluster would be placed.
 */
export function setText(
  screen: Parameters<typeof getCell>[0],
  x: number,
  y: number,
  text: string,
  style: TextStyle,
  options?: SetTextOptions,
): number {
  // One pass over the whole input before writing anything: a control
  // anywhere (even after cells that would fit) rejects the whole call.
  for (const character of text) {
    const code = character.codePointAt(0)
    if (code === undefined) continue
    if (code === 0x0a || code === 0x0d) {
      throw new RangeError('setText: newline in single-line text')
    }
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      throw new RangeError(
        `setText: control character U+${code.toString(16).toUpperCase().padStart(4, '0')} in single-line text`,
      )
    }
  }
  if (!inBounds(screen, 0, y)) return x
  const {width: screenWidth} = screen
  const hyperlink = options?.hyperlink
  const noSelect = options?.noSelect ?? false
  let cursor = x
  // Owner column of the last cluster this call wrote, if any: zero-width
  // clusters attach there regardless of whether that cluster is wide.
  let lastOwner: number | undefined
  for (const {segment} of SEGMENTER.segment(text)) {
    const width = stringWidth(segment)
    if (width === 0) {
      if (lastOwner !== undefined) appendChar(screen, cellIndex(screen, lastOwner, y), segment)
      continue
    }
    if (width !== 1 && width !== 2) {
      throw new RangeError(`setText: cluster ${JSON.stringify(segment)} has width ${width}`)
    }
    if (cursor >= screenWidth) break
    if (cursor + width > screenWidth) break
    if (cursor >= 0) {
      const cell: Cell = {text: segment, width: width as CellWidth, style, hyperlink, noSelect}
      setCell(screen, cursor, y, cell)
      lastOwner = cursor
    }
    cursor += width
  }
  return cursor
}
