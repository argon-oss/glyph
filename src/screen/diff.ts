/**
 * Diffing two screens into patches.
 *
 * Definitions:
 * - A cell's visual is its width classification, text, style and hyperlink.
 *   The empty visual (`' '`, width 1, default style, no hyperlink) is what a
 *   missing cell reads as: a space with the default style is visually the
 *   same as nothing, while a space with any other style, or with a
 *   hyperlink, is visible and differs from the empty visual.
 * - `noSelect` is not paint: changing it alone never produces a patch.
 * - The tail of a wide cluster (width 0) is part of the pair, never a cell
 *   of its own: it is skipped when walking `next`, and its head's visual
 *   (width 2, the cluster string) is one unit compared and emitted as one
 *   patch. A wide head therefore differs from a narrow cell, from a plain
 *   space and from an empty cell, so replacing either half of a pair always
 *   rewrites the head column and never leaves an orphan on the terminal.
 * - `diff(prev, next)` walks the union rectangle of the two screens in
 *   row-major order (rows `0..max(prev.height, next.height)`, columns
 *   `0..max(prev.width, next.width)`), comparing at each head column `x`
 *   the visual of `next` with the visual of `prev` at the same `x`. Outside
 *   `next` the current visual is the empty visual, so cells that exist only
 *   in `prev` (a narrower or shorter `next`) are erased with blank patches
 *   instead of lingering on the terminal; outside `prev` — or when
 *   `prev === undefined` — the previous visual is likewise empty. Tails are
 *   skipped only within `next`, and head advance uses the next cell's width
 *   (or 1 outside `next`). A differing visual is emitted as a `text` patch
 *   anchored at `x`: on a first frame that is every painted cell (blank
 *   default-styled spaces equal the empty visual and are not emitted), and
 *   afterwards it is every cell that changed, including a cell that became
 *   blank (the terminal keeps the old glyph until a space is written over
 *   it).
 * - Consecutive differing narrow cells on the same row merge into one patch
 *   when their columns are adjacent and their style and hyperlink are
 *   equal. Adjacency is tracked in columns (the run's end column), never in
 *   UTF-16 length, so a decomposed cluster such as `e` + combining acute
 *   does not split a run. A wide visual is always a patch of its own. Each
 *   patch carries the style and hyperlink of its first cell.
 * - No `cursor` or `clear` patch is produced here; `frame/` owns them.
 *   Cells that exist only in `prev` are erased by `diff` itself;
 *   `shouldClearScreen` in `frame/` handles the remaining full-repaint
 *   cases: viewport changes and screens larger than their viewport.
 */

import {defaultStyle, stylesEqual} from '../termio/index.ts'
import type {TextStyle} from '../termio/index.ts'
import type {CellWidth, Screen} from './grid.ts'
import {cellAt, cellIndex} from './grid.ts'
import type {Patch} from './patch.ts'

type Visual = {
  readonly text: string
  readonly width: CellWidth
  readonly style: TextStyle
  readonly hyperlink: string | undefined
}

const EMPTY_VISUAL: Visual = {
  text: ' ',
  width: 1,
  style: defaultStyle(),
  hyperlink: undefined,
}

/** Visual of `screen` at `(x, y)`; outside the grid reads as empty. */
function visualAt(screen: Screen | undefined, x: number, y: number): Visual {
  if (screen === undefined || x < 0 || y < 0 || x >= screen.width || y >= screen.height) {
    return EMPTY_VISUAL
  }
  const cell = cellAt(screen, cellIndex(screen, x, y))
  return {text: cell.text, width: cell.width, style: cell.style, hyperlink: cell.hyperlink}
}

function sameVisual(a: Visual, b: Visual): boolean {
  return (
    a.width === b.width &&
    a.text === b.text &&
    a.hyperlink === b.hyperlink &&
    stylesEqual(a.style, b.style)
  )
}

type Run = {
  readonly x: number
  readonly y: number
  text: string
  // End column (`x` plus the columns covered): adjacency in the terminal
  // grid, which a cluster's UTF-16 length does not measure.
  end: number
  readonly style: TextStyle
  readonly hyperlink: string | undefined
}

/** Mutable state of one row sweep: emitted patches plus the open narrow run. */
type Sweep = {
  readonly patches: Patch[]
  run: Run | null
}

function flush(sweep: Sweep): void {
  const {run} = sweep
  if (run === null) return
  sweep.patches.push({
    type: 'text',
    x: run.x,
    y: run.y,
    text: run.text,
    style: run.style,
    hyperlink: run.hyperlink,
  })
  sweep.run = null
}

function emit(sweep: Sweep, x: number, y: number, cell: Visual): void {
  const {run} = sweep
  if (
    cell.width === 1 &&
    run !== null &&
    run.y === y &&
    run.end === x &&
    run.hyperlink === cell.hyperlink &&
    stylesEqual(run.style, cell.style)
  ) {
    run.text += cell.text
    run.end = x + 1
    return
  }
  flush(sweep)
  if (cell.width === 2) {
    sweep.patches.push({type: 'text', x, y, text: cell.text, style: cell.style, hyperlink: cell.hyperlink})
    return
  }
  sweep.run = {x, y, text: cell.text, style: cell.style, hyperlink: cell.hyperlink, end: x + 1}
}

/**
 * Patches that turn the terminal showing `prev` into `next`.
 * `prev === undefined` means nothing has been painted yet: every painted
 * cell of `next` is emitted as a first frame.
 */
export function diff(prev: Screen | undefined, next: Screen): Patch[] {
  const sweep: Sweep = {patches: [], run: null}
  const unionWidth = Math.max(prev?.width ?? 0, next.width)
  const unionHeight = Math.max(prev?.height ?? 0, next.height)
  for (let y = 0; y < unionHeight; y++) {
    let x = 0
    while (x < unionWidth) {
      const inNext = x < next.width && y < next.height
      let current: Visual
      let advance: number
      if (inNext) {
        const cell = cellAt(next, cellIndex(next, x, y))
        if (cell.width === 0) {
          // A spacer tail belongs to the head at x - 1; never emitted alone.
          x += 1
          continue
        }
        current = visualAt(next, x, y)
        advance = cell.width === 2 ? 2 : 1
      } else {
        // Outside `next` nothing is painted: the current visual is empty,
        // which erases whatever `prev` left at this column.
        current = EMPTY_VISUAL
        advance = 1
      }
      if (!sameVisual(visualAt(prev, x, y), current)) {
        emit(sweep, x, y, current)
      } else {
        flush(sweep)
      }
      x += advance
    }
    flush(sweep)
  }
  return sweep.patches
}
