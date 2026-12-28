/**
 * The cell grid: storage, pools ownership, reads and the single-cell write
 * primitive that keeps wide clusters paired.
 *
 * Invariants:
 * - A cell is one terminal column. `width: 1` is a narrow cluster, `width: 2`
 *   is the head of a wide cluster and is always followed on the same row by
 *   exactly one `width: 0` spacer tail; a tail is never stored without its
 *   head at `x - 1`. `setCell` is the only writer and repairs an orphaned
 *   half to the empty cell before writing.
 * - The empty cell is `' '` (character-pool id 0), `width: 1`, default style
 *   (style-pool id 0), no hyperlink (link-pool id 0) and `noSelect: false`.
 *   A space with a non-default style is not empty: its style is visible on
 *   the blank. The spacer tail of a wide cluster is never empty even though
 *   its text is `' '`.
 * - `noSelect` is selection metadata, not paint: diffing ignores it.
 * - Raw storage is parallel flat arrays indexed `y * width + x`. A `Screen`
 *   owns its pools; `resetScreen` and `resizeScreen` keep them.
 * - Dimensions are validated at the boundary: `createScreen` and
 *   `resizeScreen` accept only non-negative integer width and height and
 *   throw RangeError otherwise, before anything is allocated or mutated.
 *   Negative or fractional sizes would corrupt the flat indexing above.
 */

import type {TextStyle} from '../termio/index.ts'
import type {Pools} from './pools.ts'
import {
  createPools,
  DEFAULT_STYLE,
  internChar,
  internLink,
  internStyle,
  linkById,
  styleById,
} from './pools.ts'

/** Display classification of a cell: 0 spacer tail, 1 narrow, 2 wide head. */
export type CellWidth = 0 | 1 | 2

/** A cell as read by callers: a plain value with no pool ids. */
export type Cell = {
  readonly text: string
  readonly width: CellWidth
  readonly style: TextStyle
  readonly hyperlink: string | undefined
  readonly noSelect: boolean
}

/** The empty cell value: a default-styled space that paints nothing. */
export const EMPTY_CELL: Cell = {
  text: ' ',
  width: 1,
  style: DEFAULT_STYLE,
  hyperlink: undefined,
  noSelect: false,
}

type CellStorage = {
  chars: number[]
  styles: number[]
  links: number[]
  widths: CellWidth[]
  flags: number[]
}

/**
 * A value-level cell grid. Fields are internal to the `screen` layer; other
 * layers treat a `Screen` as opaque and use the functions exported here.
 */
export type Screen = {
  readonly pools: Pools
  cells: CellStorage
  width: number
  height: number
}

/** Bit set in the flags array when a cell is excluded from selection. */
export const NO_SELECT_BIT = 1

/** Throw RangeError unless both dimensions are non-negative integers. */
function requireDimensions(callee: string, width: number, height: number): void {
  if (!Number.isInteger(width) || width < 0 || !Number.isInteger(height) || height < 0) {
    throw new RangeError(`${callee}: width and height must be non-negative integers`)
  }
}

function allocateCells(width: number, height: number): CellStorage {
  const size = width * height
  return {
    chars: new Array<number>(size).fill(0),
    styles: new Array<number>(size).fill(0),
    links: new Array<number>(size).fill(0),
    widths: new Array<CellWidth>(size).fill(1),
    flags: new Array<number>(size).fill(0),
  }
}

/** Create an empty screen with fresh pools. Dimensions must be non-negative integers. */
export function createScreen(width: number, height: number): Screen {
  requireDimensions('createScreen', width, height)
  return {pools: createPools(), cells: allocateCells(width, height), width, height}
}

/** Clear every cell to the empty cell, keeping the pools. */
export function resetScreen(screen: Screen): void {
  screen.cells = allocateCells(screen.width, screen.height)
}

/**
 * Replace the grid with an empty one of the new size, keeping the pools.
 * Dimensions must be non-negative integers; an invalid size throws
 * RangeError and leaves the screen untouched.
 */
export function resizeScreen(screen: Screen, width: number, height: number): void {
  requireDimensions('resizeScreen', width, height)
  screen.width = width
  screen.height = height
  screen.cells = allocateCells(width, height)
}

/** Whether `(x, y)` lies inside the grid. */
export function inBounds(screen: Screen, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < screen.width && y < screen.height
}

/** Flat index of an in-bounds `(x, y)`. */
export function cellIndex(screen: Screen, x: number, y: number): number {
  return y * screen.width + x
}

function storageAt(screen: Screen, index: number): {
  charId: number
  styleId: number
  linkId: number
  width: CellWidth
  flags: number
} {
  const {cells} = screen
  const charId = cells.chars[index]
  const styleId = cells.styles[index]
  const linkId = cells.links[index]
  const width = cells.widths[index]
  const flags = cells.flags[index]
  if (
    charId === undefined ||
    styleId === undefined ||
    linkId === undefined ||
    width === undefined ||
    flags === undefined
  ) {
    throw new RangeError(`screen: missing cell storage at flat index ${index}`)
  }
  return {charId, styleId, linkId, width, flags}
}

/** The cell at `(x, y)`, or `undefined` outside the grid. */
export function getCell(screen: Screen, x: number, y: number): Cell | undefined {
  if (!inBounds(screen, x, y)) return undefined
  const {pools} = screen
  const {charId, styleId, linkId, width, flags} = storageAt(screen, cellIndex(screen, x, y))
  const text = pools.chars.byId[charId]
  if (text === undefined) {
    throw new RangeError(`getCell: unknown character id ${charId}`)
  }
  return {
    text,
    width,
    style: styleById(pools, styleId),
    hyperlink: linkById(pools, linkId),
    noSelect: (flags & NO_SELECT_BIT) !== 0,
  }
}

/** Whether the cell at flat `index` is the head (`width: 2`) of a wide cluster. */
function isWideHead(screen: Screen, index: number): boolean {
  return screen.cells.widths[index] === 2
}

/** Whether the cell at flat `index` is the tail (`width: 0`) of a wide cluster. */
function isWideTail(screen: Screen, index: number): boolean {
  return screen.cells.widths[index] === 0
}

/** Replace the cell at flat `index` with the empty cell, dropping noSelect. */
function clearCellAt(screen: Screen, index: number): void {
  const {cells} = screen
  cells.chars[index] = 0
  cells.styles[index] = 0
  cells.links[index] = 0
  cells.widths[index] = 1
  cells.flags[index] = 0
}

/**
 * Repair the partner of a wide cluster that covers the column at flat
 * `index`: clearing a tail clears its head at `index - 1`, clearing a head
 * clears its tail at `index + 1`. Narrow cells have no partner.
 */
function repairColumn(screen: Screen, index: number): void {
  if (isWideTail(screen, index)) clearCellAt(screen, index - 1)
  else if (isWideHead(screen, index)) clearCellAt(screen, index + 1)
}

/**
 * Write a cell at `(x, y)`.
 *
 * - Out-of-bounds is a no-op.
 * - A wide head (`width: 2`) at the last column does not fit and is not
 *   written.
 * - Writing a narrow cell or a wide head over either half of an existing
 *   wide cluster clears the other half first, so no orphan tail or headless
 *   head survives. A wide head always writes a spacer tail at `x + 1` with
 *   the same style, hyperlink and noSelect.
 * - A spacer tail (`width: 0`) cannot be written on its own: its head would
 *   be invented, so `setCell` rejects it with a RangeError.
 */
export function setCell(screen: Screen, x: number, y: number, cell: Cell): void {
  if (!inBounds(screen, x, y)) return
  const {width} = cell
  if (width === 0) {
    throw new RangeError('setCell: a spacer tail is written only by setText, together with its head')
  }
  if (width === 2 && x + 1 >= screen.width) return
  const target = cellIndex(screen, x, y)
  if (width === 1) {
    repairColumn(screen, target)
    writeRaw(screen, target, cell)
    return
  }
  // A wide head spans x and x + 1: clear whatever paired with either column,
  // then write the head and its spacer tail together.
  repairColumn(screen, target)
  repairColumn(screen, target + 1)
  writeRaw(screen, target, cell)
  writeTail(screen, target + 1, cell.style, cell.hyperlink, cell.noSelect)
}

/** Append `suffix` to the character stored at flat `index` (combining marks). */
export function appendChar(screen: Screen, index: number, suffix: string): void {
  const {pools, cells} = screen
  const charId = cells.chars[index]
  if (charId === undefined) {
    throw new RangeError(`appendChar: missing cell storage at flat index ${index}`)
  }
  const text = pools.chars.byId[charId]
  if (text === undefined) {
    throw new RangeError(`appendChar: unknown character id ${charId}`)
  }
  cells.chars[index] = internChar(pools, text + suffix)
}

/** Store `cell` at flat `index` without repair; the caller vouches for pairs. */
export function writeRaw(screen: Screen, index: number, cell: Cell): void {
  const {pools, cells} = screen
  cells.chars[index] = internChar(pools, cell.text)
  cells.styles[index] = internStyle(pools, cell.style)
  cells.links[index] = cell.hyperlink === undefined ? 0 : internLink(pools, cell.hyperlink)
  cells.widths[index] = cell.width
  cells.flags[index] = cell.noSelect ? NO_SELECT_BIT : 0
}

/** Store the spacer tail paired with a wide head at flat `index`. */
export function writeTail(
  screen: Screen,
  index: number,
  style: TextStyle,
  hyperlink: string | undefined,
  noSelect: boolean,
): void {
  const {pools, cells} = screen
  cells.chars[index] = 0
  cells.styles[index] = internStyle(pools, style)
  cells.links[index] = hyperlink === undefined ? 0 : internLink(pools, hyperlink)
  cells.widths[index] = 0
  cells.flags[index] = noSelect ? NO_SELECT_BIT : 0
}

/** The cell value behind flat `index`, without bounds checks. */
export function cellAt(screen: Screen, index: number): Cell {
  const {pools} = screen
  const {charId, styleId, linkId, width, flags} = storageAt(screen, index)
  const text = pools.chars.byId[charId]
  if (text === undefined) {
    throw new RangeError(`cellAt: unknown character id ${charId}`)
  }
  return {
    text,
    width,
    style: styleById(pools, styleId),
    hyperlink: linkById(pools, linkId),
    noSelect: (flags & NO_SELECT_BIT) !== 0,
  }
}

