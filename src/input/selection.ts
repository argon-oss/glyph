/**
 * Text selection over the painted screen grid.
 *
 * Invariants:
 * - A selection is a pair of points (anchor = where the drag started, focus =
 *   where it is now) in 0-based screen coordinates. Bounds normalize to
 *   reading order (row, then col) and are inclusive on both ends. Focus stays
 *   null until the first motion away from the anchor cell, so a bare click
 *   never selects a cell.
 * - Word and line modes keep the original `anchorSpan` so the clicked run
 *   stays selected while a drag extends forward, backward or inside it.
 * - The grid, not the DOM, is the source of truth: selection reads cells via
 *   `getCell`. Cells flagged `noSelect` are barriers for word expansion and
 *   omitted from extracted text; spacer tails (`width === 0`) are skipped by
 *   text extraction and never start a word (a click on a tail steps back to
 *   the wide head).
 */
import {clamp} from '../layout/index.ts'
import {getCell, type Cell, type Screen} from '../screen/index.ts'

export type SelectionPoint = {
  readonly col: number
  readonly row: number
}

export type SelectionSpan = {
  readonly lo: SelectionPoint
  readonly hi: SelectionPoint
  readonly kind: 'word' | 'line'
}

export type SelectionState = {
  anchor: SelectionPoint | null
  focus: SelectionPoint | null
  isDragging: boolean
  anchorSpan: SelectionSpan | null
}

export type SelectionBounds = {
  readonly start: SelectionPoint
  readonly end: SelectionPoint
}

/** Characters that stay inside a word when selecting by double click. */
const WORD_CHAR = /[\p{L}\p{N}_/.\-+~\\]/u

/** 0 space, 1 word character, 2 any other punctuation/symbol. */
type CharClass = 0 | 1 | 2

function charClass(text: string): CharClass {
  if (text === ' ' || text === '') return 0
  if (WORD_CHAR.test(text)) return 1
  return 2
}

function comparePoints(a: SelectionPoint, b: SelectionPoint): number {
  if (a.row !== b.row) return a.row < b.row ? -1 : 1
  if (a.col !== b.col) return a.col < b.col ? -1 : 1
  return 0
}

export function createSelectionState(): SelectionState {
  return {anchor: null, focus: null, isDragging: false, anchorSpan: null}
}

export function startSelection(s: SelectionState, col: number, row: number): void {
  s.anchor = {col, row}
  s.focus = null
  s.isDragging = true
  s.anchorSpan = null
}

export function updateSelection(s: SelectionState, col: number, row: number): void {
  if (!s.isDragging) return
  // First motion reported at the anchor cell is terminal tremor, not a drag:
  // recording focus here would turn a plain click into a one-cell selection.
  if (s.focus === null && s.anchor !== null && s.anchor.col === col && s.anchor.row === row) return
  s.focus = {col, row}
}

export function finishSelection(s: SelectionState): void {
  s.isDragging = false
}

export function clearSelection(s: SelectionState): void {
  s.anchor = null
  s.focus = null
  s.isDragging = false
  s.anchorSpan = null
}

export function hasSelection(s: SelectionState): boolean {
  return s.anchor !== null && s.focus !== null
}

export function selectionBounds(s: SelectionState): SelectionBounds | null {
  if (s.anchor === null || s.focus === null) return null
  return comparePoints(s.anchor, s.focus) <= 0
    ? {start: s.anchor, end: s.focus}
    : {start: s.focus, end: s.anchor}
}

export function isCellSelected(s: SelectionState, col: number, row: number): boolean {
  const bounds = selectionBounds(s)
  if (bounds === null) return false
  const {start, end} = bounds
  if (row < start.row || row > end.row) return false
  if (row === start.row && col < start.col) return false
  if (row === end.row && col > end.col) return false
  return true
}

type Run = {readonly lo: number; readonly hi: number}

/**
 * The same-class run on `row` containing `col`, or null when the row is out
 * of range, the cell is `noSelect`, or the cell cannot be read.
 */
function wordRunAt(screen: Screen, col: number, row: number): Run | null {
  if (row < 0 || row >= screen.height) return null
  const width = screen.width
  let head = col
  const clicked = getCell(screen, head, row)
  if (clicked === undefined) return null
  // A click on the spacer tail of a wide cluster lands on its head.
  if (clicked.width === 0) {
    if (head === 0) return null
    head -= 1
  }
  if (head < 0 || head >= width) return null
  const startCell = getCell(screen, head, row)
  if (startCell === undefined || startCell.noSelect) return null
  const cls = charClass(startCell.text)

  let lo = head
  while (lo > 0) {
    const prev = getCell(screen, lo - 1, row)
    if (prev === undefined || prev.noSelect) break
    // Walking left onto a tail means stepping over it to its head.
    const boundary = prev.width === 0 ? getCell(screen, lo - 2, row) : prev
    if (boundary === undefined || boundary.noSelect || charClass(boundary.text) !== cls) break
    lo = prev.width === 0 ? lo - 2 : lo - 1
  }

  let hi = head
  while (hi < width - 1) {
    const next = getCell(screen, hi + 1, row)
    if (next === undefined || next.noSelect) break
    if (next.width === 0) {
      // The tail belongs to the head at `hi`, which is already in the run.
      hi += 1
      continue
    }
    if (charClass(next.text) !== cls) break
    hi += 1
  }
  return {lo, hi}
}

export function selectWordAt(s: SelectionState, screen: Screen, col: number, row: number): void {
  const run = wordRunAt(screen, col, row)
  if (run === null) return
  const lo = {col: run.lo, row}
  const hi = {col: run.hi, row}
  s.anchor = lo
  s.focus = hi
  s.isDragging = true
  s.anchorSpan = {lo, hi, kind: 'word'}
}

export function selectLineAt(s: SelectionState, screen: Screen, row: number): void {
  if (row < 0 || row >= screen.height || screen.width === 0) return
  const lo = {col: 0, row}
  const hi = {col: screen.width - 1, row}
  s.anchor = lo
  s.focus = hi
  s.isDragging = true
  s.anchorSpan = {lo, hi, kind: 'line'}
}

export function extendSelection(s: SelectionState, screen: Screen, col: number, row: number): void {
  if (!s.isDragging || s.anchorSpan === null) return
  const span = s.anchorSpan
  let mLo: SelectionPoint
  let mHi: SelectionPoint
  if (span.kind === 'word') {
    const run = wordRunAt(screen, col, row)
    // Over a non-selectable cell or outside the grid, the raw cell still
    // extends the selection so dragging through gutters keeps working.
    mLo = {col: run === null ? col : run.lo, row}
    mHi = {col: run === null ? col : run.hi, row}
  } else {
    if (screen.height === 0) return
    const clamped = clamp(row, 0, screen.height - 1)
    mLo = {col: 0, row: clamped}
    mHi = {col: screen.width - 1, row: clamped}
  }
  if (comparePoints(mHi, span.lo) < 0) {
    s.anchor = {col: span.hi.col, row: span.hi.row}
    s.focus = mLo
  } else if (comparePoints(mLo, span.hi) > 0) {
    s.anchor = {col: span.lo.col, row: span.lo.row}
    s.focus = mHi
  } else {
    s.anchor = {col: span.lo.col, row: span.lo.row}
    s.focus = {col: span.hi.col, row: span.hi.row}
  }
}

function rowText(screen: Screen, row: number, colStart: number, colEnd: number): string {
  let line = ''
  for (let col = colStart; col <= colEnd; col++) {
    const cell: Cell | undefined = getCell(screen, col, row)
    if (cell === undefined || cell.noSelect) continue
    // A spacer tail only repeats the wide head already appended one column ago.
    if (cell.width === 0) continue
    line += cell.text
  }
  // Glyph has no soft-wrap bitmap, so every row is a logical line; trailing
  // blanks are layout padding, not content.
  return line.replace(/\s+$/, '')
}

export function getSelectedText(s: SelectionState, screen: Screen): string {
  const bounds = selectionBounds(s)
  if (bounds === null) return ''
  const {start, end} = bounds
  const lines: string[] = []
  for (let row = start.row; row <= end.row; row++) {
    const colStart = row === start.row ? start.col : 0
    const colEnd = row === end.row ? end.col : screen.width - 1
    lines.push(rowText(screen, row, colStart, colEnd))
  }
  return lines.join('\n')
}
