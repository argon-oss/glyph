/**
 * Region operations on a screen: clearing, blitting, scrolling, selection
 * marking and background fills.
 *
 * Invariants:
 * - Every rectangle argument is clamped to the screen with `clampRect`; an
 *   empty clamped rectangle is a no-op.
 * - The wide-pair invariant holds after every operation: a pair straddling
 *   a region boundary never leaves an orphaned head or tail. `clearRegion`
 *   and `blitRegion` get this from `setCell`; `shiftRows` moves whole rows,
 *   and pairs never cross rows; `fillBackground` and `markNoSelect` change
 *   only style or selection metadata and never the cluster shape. Metadata
 *   is uniform across a pair, as in `setCell`: when a rect contains either
 *   half, both halves change together, so a pair always shares its
 *   background and selection flag.
 */

import type {Color} from '../termio/index.ts'
import type {Rectangle} from '../layout/index.ts'
import {clampRect} from '../layout/index.ts'
import type {Cell, Screen} from './grid.ts'
import {cellAt, cellIndex, EMPTY_CELL, inBounds, NO_SELECT_BIT, setCell, writeRaw} from './grid.ts'

/**
 * Fill `rect` with `fill` (by default the empty cell). A fill is one column
 * wide: a wide cluster cannot tile a region, so `fill.width !== 1` throws
 * RangeError. Wide pairs crossing the region boundary are repaired: the half
 * outside the region is cleared.
 */
export function clearRegion(screen: Screen, rect: Rectangle, fill?: Cell): void {
  const cell = fill ?? EMPTY_CELL
  if (cell.width !== 1) {
    throw new RangeError('clearRegion: fill must be a narrow cell (width 1)')
  }
  const area = clampRect(rect, screen)
  for (let y = area.y; y < area.y + area.height; y++) {
    for (let x = area.x; x < area.x + area.width; x++) {
      setCell(screen, x, y, cell)
    }
  }
}

/** A blank cell that keeps the visual style of a clipped cluster. */
function blankOf(cell: Cell): Cell {
  return {
    text: ' ',
    width: 1,
    style: cell.style,
    hyperlink: cell.hyperlink,
    noSelect: cell.noSelect,
  }
}

/**
 * Copy the clamped `srcRect` of `src` to `(destX, destY)` of `screen`.
 *
 * - The source is snapshotted before writing, so blitting a screen onto
 *   itself with overlapping regions behaves like a copy, not a smear.
 * - Clusters are copied whole. A wide head whose tail lies outside the
 *   clamped source rectangle, or would not fit inside the destination
 *   screen, is copied as a blank with the head's style; an orphaned tail in
 *   the source becomes a blank with the tail's style. When the head is
 *   clipped by the destination's left edge, the blank lands on the column
 *   where its tail would have mapped; when both halves are outside,
 *   nothing is written.
 * - Writing over either half of a destination wide pair repairs the other
 *   half through `setCell`.
 */
export function blitRegion(
  screen: Screen,
  src: Screen,
  srcRect: Rectangle,
  destX: number,
  destY: number,
): void {
  const area = clampRect(srcRect, src)
  if (area.width === 0 || area.height === 0) return
  // Snapshot the whole clamped source region before writing anything:
  // snapshotting one row at a time still smears when a screen is blitted
  // onto itself shifted down across rows.
  const snapshot: Cell[][] = []
  for (let row = 0; row < area.height; row++) {
    const sourceY = area.y + row
    const line: Cell[] = []
    for (let column = 0; column < area.width; column++) {
      line.push(cellAt(src, cellIndex(src, area.x + column, sourceY)))
    }
    snapshot.push(line)
  }
  for (let row = 0; row < area.height; row++) {
    const targetY = destY + row
    if (!inBounds(screen, 0, targetY)) continue
    const line = snapshot[row]
    if (line === undefined) continue
    for (let column = 0; column < line.length; column++) {
      const cell = line[column]
      if (cell === undefined) continue
      const x = destX + column
      if (cell.width === 2) {
        const tail = line[column + 1]
        if (tail !== undefined && tail.width === 0) {
          if (x >= 0 && x + 1 < screen.width) {
            // setCell writes the tail together with the head.
            writeBlitCell(screen, x, targetY, cell)
          } else if (x < 0) {
            // The head is clipped by the left edge: its tail's column is
            // the one visible half, so it becomes the blank (bounds-checked).
            writeBlitCell(screen, x + 1, targetY, blankOf(cell))
          } else {
            // The tail would cross the right edge: the head's own column
            // becomes the blank.
            writeBlitCell(screen, x, targetY, blankOf(cell))
          }
          column++
          continue
        }
        writeBlitCell(screen, x, targetY, blankOf(cell))
        continue
      }
      writeBlitCell(screen, x, targetY, cell.width === 0 ? blankOf(cell) : cell)
    }
  }
}

function writeBlitCell(screen: Screen, x: number, y: number, cell: Cell): void {
  if (inBounds(screen, x, y)) setCell(screen, x, y, cell)
}

/**
 * Scroll rows inside `[top, bottom)` by `count` rows.
 *
 * - `top` and `bottom` are clamped to the screen; rows outside the region
 *   are never touched.
 * - Positive `count` scrolls content up: the row at `y + count` moves to
 *   `y`; negative `count` scrolls content down: the row at `y - count` moves
 *   to `y`. A magnitude of at least the region height empties the region.
 *   `top`, `bottom` and `count` must all be integers (rows are whole): a
 *   fractional or non-finite value in any of them throws RangeError before
 *   anything is mutated. Integer bounds are then clamped to the screen.
 * - Vacated rows become empty. Whole rows move, so wide pairs stay intact.
 */
/** Throw RangeError unless `value` is an integer row bound or count. */
function requireShiftInteger(name: string, value: number): void {
  if (!Number.isInteger(value)) {
    throw new RangeError(`shiftRows: ${name} must be an integer`)
  }
}

export function shiftRows(screen: Screen, top: number, bottom: number, count: number): void {
  requireShiftInteger('top', top)
  requireShiftInteger('bottom', bottom)
  requireShiftInteger('count', count)
  const start = Math.max(0, top)
  const end = Math.min(screen.height, bottom)
  const rows = end - start
  if (rows <= 0 || count === 0) return
  if (Math.abs(count) >= rows) {
    clearRowSpan(screen, start, end)
    return
  }
  if (count > 0) {
    moveRowSpan(screen, start + count, start, rows - count)
    clearRowSpan(screen, end - count, end)
  } else {
    const down = -count
    moveRowSpan(screen, start, start + down, rows - down)
    clearRowSpan(screen, start, start + down)
  }
}

/** Clear every cell of rows `[fromRow, toRow)`. */
function clearRowSpan(screen: Screen, fromRow: number, toRow: number): void {
  const {cells, width} = screen
  const from = fromRow * width
  const to = toRow * width
  cells.chars.fill(0, from, to)
  cells.styles.fill(0, from, to)
  cells.links.fill(0, from, to)
  cells.widths.fill(1, from, to)
  cells.flags.fill(0, from, to)
}

/**
 * Copy `rows` rows starting at `fromRow` to start at `toRow`. `copyWithin`
 * snapshots the source range, so overlapping moves behave like a copy.
 */
function moveRowSpan(screen: Screen, fromRow: number, toRow: number, rows: number): void {
  const {cells, width} = screen
  const from = fromRow * width
  const to = toRow * width
  const length = rows * width
  cells.chars.copyWithin(to, from, from + length)
  cells.styles.copyWithin(to, from, from + length)
  cells.links.copyWithin(to, from, from + length)
  cells.widths.copyWithin(to, from, from + length)
  cells.flags.copyWithin(to, from, from + length)
}

/** Set or clear the `noSelect` flag of the one cell at `(x, y)`. */
function applyNoSelect(screen: Screen, x: number, y: number, mark: boolean): void {
  if (!inBounds(screen, x, y)) return
  const index = cellIndex(screen, x, y)
  const flags = screen.cells.flags[index]
  if (flags === undefined) {
    throw new RangeError(`markNoSelect: missing cell storage at (${x}, ${y})`)
  }
  screen.cells.flags[index] = mark ? flags | NO_SELECT_BIT : flags & ~NO_SELECT_BIT
}

/**
 * Set or clear the `noSelect` flag in `rect`.
 *
 * `'from-left-edge'` marks from column 0 through the rect's right edge on
 * every row the rect touches; `true` and `false` apply to the clamped rect
 * itself. Only the flag changes: text, style, hyperlink and wide pairing are
 * untouched. A wide pair always shares the flag, so when the rect contains
 * either half — including under `'from-left-edge'` and for a `false` clear —
 * both halves are set or cleared, even if the partner lies outside the rect.
 */
export function markNoSelect(screen: Screen, rect: Rectangle, mode: boolean | 'from-left-edge'): void {
  const area = clampRect(rect, screen)
  if (area.height === 0) return
  const from = mode === 'from-left-edge' ? 0 : area.x
  const to = area.x + area.width
  const mark = mode !== false
  for (let y = area.y; y < area.y + area.height; y++) {
    for (let x = from; x < to; x++) {
      const width = screen.cells.widths[cellIndex(screen, x, y)]
      applyNoSelect(screen, x, y, mark)
      if (width === 2) applyNoSelect(screen, x + 1, y, mark)
      else if (width === 0) applyNoSelect(screen, x - 1, y, mark)
    }
  }
}

/**
 * Give every cell of `rect` the background `color`, keeping its text, other
 * style attributes, hyperlink and selection flag. Empty cells stay blank
 * spaces with the new background. A wide pair always shares one style, so
 * when the rect contains either half, both halves take the new background
 * (the partner keeps its own text and width classification); the pairing
 * itself is unchanged. Because the head carries the change, it is visible
 * through the visual diff instead of being lost on the never-emitted tail.
 */
export function fillBackground(screen: Screen, rect: Rectangle, color: Color): void {
  const area = clampRect(rect, screen)
  const fillAt = (x: number, y: number): void => {
    const index = cellIndex(screen, x, y)
    const existing = cellAt(screen, index)
    writeRaw(screen, index, {...existing, style: {...existing.style, bg: color}})
  }
  for (let y = area.y; y < area.y + area.height; y++) {
    for (let x = area.x; x < area.x + area.width; x++) {
      const existing = cellAt(screen, cellIndex(screen, x, y))
      fillAt(x, y)
      if (existing.width === 2 && inBounds(screen, x + 1, y)) fillAt(x + 1, y)
      else if (existing.width === 0 && inBounds(screen, x - 1, y)) fillAt(x - 1, y)
    }
  }
}
