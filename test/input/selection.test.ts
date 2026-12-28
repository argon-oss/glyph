import assert from 'node:assert/strict'
import test from 'node:test'
import {createScreen, markNoSelect, setText, type Screen} from '../../src/screen/index.ts'
import {defaultStyle} from '../../src/termio/index.ts'
import {
  clearSelection,
  createSelectionState,
  extendSelection,
  finishSelection,
  getSelectedText,
  hasSelection,
  isCellSelected,
  selectLineAt,
  selectionBounds,
  selectWordAt,
  startSelection,
  updateSelection,
} from '../../src/input/index.ts'

function screen(rows: string[], width?: number): Screen {
  const w = width ?? Math.max(1, ...rows.map(row => row.length))
  const s = createScreen(w, rows.length)
  rows.forEach((line, y) => {
    setText(s, 0, y, line, defaultStyle())
  })
  return s
}

function selectedText(s: ReturnType<typeof createSelectionState>, grid: Screen): string {
  return getSelectedText(s, grid)
}

test('selection: start/update/finish/clear state machine', () => {
  const s = createSelectionState()
  assert.equal(hasSelection(s), false)
  assert.equal(selectionBounds(s), null)
  assert.deepEqual(s, {anchor: null, focus: null, isDragging: false, anchorSpan: null})

  startSelection(s, 3, 1)
  assert.equal(s.isDragging, true)
  assert.deepEqual(s.anchor, {col: 3, row: 1})
  assert.equal(s.focus, null)
  assert.equal(hasSelection(s), false)
  assert.equal(selectionBounds(s), null)

  updateSelection(s, 5, 1)
  assert.deepEqual(s.focus, {col: 5, row: 1})
  assert.equal(hasSelection(s), true)
  assert.deepEqual(selectionBounds(s), {start: {col: 3, row: 1}, end: {col: 5, row: 1}})

  finishSelection(s)
  assert.equal(s.isDragging, false)
  assert.deepEqual(s.anchor, {col: 3, row: 1})
  assert.deepEqual(s.focus, {col: 5, row: 1})
  // Updating after finish is ignored.
  updateSelection(s, 9, 9)
  assert.deepEqual(s.focus, {col: 5, row: 1})

  clearSelection(s)
  assert.equal(hasSelection(s), false)
  assert.equal(s.isDragging, false)
  assert.equal(s.anchor, null)
  assert.equal(s.focus, null)
  assert.equal(s.anchorSpan, null)
})

test('selection: first motion at the anchor cell is a no-op, later motion including back to anchor tracks', () => {
  const s = createSelectionState()
  startSelection(s, 4, 2)
  updateSelection(s, 4, 2)
  assert.equal(s.focus, null)
  assert.equal(hasSelection(s), false)
  updateSelection(s, 6, 2)
  assert.deepEqual(s.focus, {col: 6, row: 2})
  updateSelection(s, 4, 2)
  assert.deepEqual(s.focus, {col: 4, row: 2})
  assert.equal(hasSelection(s), true)
})

test('selection: updateSelection outside a drag is a no-op', () => {
  const s = createSelectionState()
  updateSelection(s, 1, 1)
  assert.equal(s.focus, null)
  assert.equal(s.anchor, null)
})

test('selection: bounds normalize when dragging backwards', () => {
  const s = createSelectionState()
  startSelection(s, 5, 3)
  updateSelection(s, 2, 1)
  assert.deepEqual(selectionBounds(s), {start: {col: 2, row: 1}, end: {col: 5, row: 3}})
  const sameRow = createSelectionState()
  startSelection(sameRow, 7, 0)
  updateSelection(sameRow, 1, 0)
  assert.deepEqual(selectionBounds(sameRow), {start: {col: 1, row: 0}, end: {col: 7, row: 0}})
})

test('selection: isCellSelected spans multiple rows and columns inclusively', () => {
  const s = createSelectionState()
  startSelection(s, 3, 1)
  updateSelection(s, 2, 3)
  assert.equal(isCellSelected(s, 1, 1), false)
  assert.equal(isCellSelected(s, 3, 1), true)
  assert.equal(isCellSelected(s, 6, 1), true)
  assert.equal(isCellSelected(s, 0, 2), true)
  assert.equal(isCellSelected(s, 9, 2), true)
  assert.equal(isCellSelected(s, 0, 3), true)
  assert.equal(isCellSelected(s, 2, 3), true)
  assert.equal(isCellSelected(s, 3, 3), false)
  assert.equal(isCellSelected(s, 5, 0), false)
  assert.equal(isCellSelected(s, 5, 4), false)
  assert.equal(isCellSelected(createSelectionState(), 0, 0), false)
})

test('selection: selectWordAt expands over word-character runs', () => {
  const s = createSelectionState()
  const grid = screen(['foo bar-baz_qux'])
  selectWordAt(s, grid, 6, 0)
  assert.deepEqual(s.anchor, {col: 4, row: 0})
  assert.deepEqual(s.focus, {col: 14, row: 0})
  assert.deepEqual(s.anchorSpan, {lo: {col: 4, row: 0}, hi: {col: 14, row: 0}, kind: 'word'})
  assert.equal(s.isDragging, true)
  assert.equal(selectedText(s, grid), 'bar-baz_qux')
})

test('selection: selectWordAt includes path punctuation and Unicode letters', () => {
  const s = createSelectionState()
  const grid = screen(['see /usr/bin/путь+~\\x now'])
  selectWordAt(s, grid, 8, 0)
  assert.equal(selectedText(s, grid), '/usr/bin/путь+~\\x')
})

test('selection: selectWordAt treats punctuation as class 2 and spaces as class 0', () => {
  const s = createSelectionState()
  const grid = screen(['a !?@b   c'])
  // Classes: '!', '?', '@' are class 2; spaces are class 0; letters class 1.
  selectWordAt(s, grid, 2, 0)
  assert.deepEqual(selectionBounds(s), {start: {col: 2, row: 0}, end: {col: 4, row: 0}})
  assert.equal(selectedText(s, grid), '!?@')
  selectWordAt(s, grid, 3, 0)
  assert.equal(selectedText(s, grid), '!?@')
  selectWordAt(s, grid, 6, 0)
  assert.deepEqual(selectionBounds(s), {start: {col: 6, row: 0}, end: {col: 8, row: 0}})
  assert.equal(selectedText(s, grid), '')
})

test('selection: selectWordAt on a noSelect cell or out of bounds is a no-op', () => {
  const s = createSelectionState()
  const grid = screen(['12 gutter', 'body'])
  markNoSelect(grid, {x: 0, y: 0, width: 3, height: 1}, true)
  selectWordAt(s, grid, 1, 0)
  assert.deepEqual(s, {anchor: null, focus: null, isDragging: false, anchorSpan: null})
  selectWordAt(s, grid, 0, 9)
  assert.equal(s.anchor, null)
  selectWordAt(s, grid, -1, 0)
  assert.equal(s.anchor, null)
})

test('selection: word bounds stop at a noSelect cell', () => {
  const s = createSelectionState()
  const grid = screen(['aaabbbccc'])
  markNoSelect(grid, {x: 3, y: 0, width: 3, height: 1}, true)
  selectWordAt(s, grid, 1, 0)
  assert.deepEqual(selectionBounds(s), {start: {col: 0, row: 0}, end: {col: 2, row: 0}})
  selectWordAt(s, grid, 7, 0)
  assert.deepEqual(selectionBounds(s), {start: {col: 6, row: 0}, end: {col: 8, row: 0}})
})

test('selection: a click on a wide-char spacer tail steps back to its head', () => {
  const s = createSelectionState()
  const grid = screen(['ab你cd'], 6)
  // Columns: 0 'a', 1 'b', 2 '你' (width 2), 3 tail, 4 'c', 5 'd'.
  // The tail (col 3) steps back to the head and selects the whole word.
  selectWordAt(s, grid, 3, 0)
  assert.deepEqual(selectionBounds(s), {start: {col: 0, row: 0}, end: {col: 5, row: 0}})
  assert.equal(selectedText(s, grid), 'ab你cd')
  // A word ending on a wide head includes its tail in the span.
  const isolated = createSelectionState()
  const mixed = screen(['xy 你 zz'], 7)
  markNoSelect(mixed, {x: 0, y: 0, width: 3, height: 1}, true)
  markNoSelect(mixed, {x: 5, y: 0, width: 3, height: 1}, true)
  selectWordAt(isolated, mixed, 3, 0)
  assert.deepEqual(selectionBounds(isolated), {start: {col: 3, row: 0}, end: {col: 4, row: 0}})
  assert.equal(selectedText(isolated, mixed), '你')
})

test('selection: selectLineAt selects the whole row and extends line-wise', () => {
  const s = createSelectionState()
  const grid = screen(['first', 'second', 'third'])
  selectLineAt(s, grid, 2)
  assert.deepEqual(selectionBounds(s), {start: {col: 0, row: 2}, end: {col: 5, row: 2}})
  assert.deepEqual(s.anchorSpan, {lo: {col: 0, row: 2}, hi: {col: 5, row: 2}, kind: 'line'})
  extendSelection(s, grid, 1, 0)
  assert.deepEqual(selectionBounds(s), {start: {col: 0, row: 0}, end: {col: 5, row: 2}})
  // Inside the anchor span collapses back to the anchor line.
  extendSelection(s, grid, 1, 1)
  assert.deepEqual(selectionBounds(s), {start: {col: 0, row: 1}, end: {col: 5, row: 2}})
  extendSelection(s, grid, 1, 2)
  assert.deepEqual(selectionBounds(s), {start: {col: 0, row: 2}, end: {col: 5, row: 2}})
  extendSelection(s, grid, 1, 9)
  assert.deepEqual(selectionBounds(s), {start: {col: 0, row: 2}, end: {col: 5, row: 2}})
  selectLineAt(s, grid, -1)
  assert.deepEqual(selectionBounds(s), {start: {col: 0, row: 2}, end: {col: 5, row: 2}})
})

test('selection: word mode extension goes forward, backward and inside the anchor span', () => {
  const s = createSelectionState()
  const grid = screen(['alpha beta gamma', 'delta epsilon'])
  selectWordAt(s, grid, 8, 0)
  assert.equal(selectedText(s, grid), 'beta')
  extendSelection(s, grid, 14, 0)
  assert.equal(selectedText(s, grid), 'beta gamma')
  extendSelection(s, grid, 9, 0)
  assert.equal(selectedText(s, grid), 'beta')
  extendSelection(s, grid, 1, 0)
  assert.equal(selectedText(s, grid), 'alpha beta')
  extendSelection(s, grid, 8, 0)
  assert.equal(selectedText(s, grid), 'beta')
  assert.deepEqual(s.anchorSpan, {lo: {col: 6, row: 0}, hi: {col: 9, row: 0}, kind: 'word'})
})

test('selection: extendSelection is a no-op without an anchor span or while not dragging', () => {
  const s = createSelectionState()
  const grid = screen(['abc'])
  extendSelection(s, grid, 1, 0)
  assert.equal(s.anchor, null)
  startSelection(s, 0, 0)
  extendSelection(s, grid, 2, 0)
  assert.equal(s.anchorSpan, null)
  assert.equal(s.focus, null)
})

test('selection: getSelectedText joins rows with newlines, trims trailing spaces and is inclusive of the end column', () => {
  const s = createSelectionState()
  const grid = screen(['hello   ', 'world   ', 'again   '])
  startSelection(s, 2, 0)
  updateSelection(s, 3, 2)
  assert.equal(selectedText(s, grid), 'llo\nworld\nagai')
  startSelection(s, 0, 0)
  updateSelection(s, 7, 0)
  assert.equal(selectedText(s, grid), 'hello')
})

test('selection: getSelectedText skips noSelect cells and spacer tails, including a wide head once', () => {
  const s = createSelectionState()
  const grid = screen(['12 hello 你 world'], 18)
  markNoSelect(grid, {x: 0, y: 0, width: 3, height: 1}, true)
  startSelection(s, 0, 0)
  updateSelection(s, 17, 0)
  assert.equal(selectedText(s, grid), 'hello 你 world')
  // Truncating in the middle of the wide head still emits the full head once.
  startSelection(s, 0, 0)
  updateSelection(s, 9, 0)
  assert.equal(selectedText(s, grid), 'hello 你')
})

test('selection: getSelectedText on an empty selection returns the empty string', () => {
  const s = createSelectionState()
  const grid = screen(['abc'])
  assert.equal(selectedText(s, grid), '')
  startSelection(s, 1, 0)
  assert.equal(selectedText(s, grid), '')
})
