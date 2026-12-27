/**
 * Invariants proven here:
 * - `flex-direction` sets the main axis and whether items flow from the main
 *   start or the main end; `row-reverse` and `column-reverse` only reverse
 *   placement, not the meaning of `left`/`top`/margins.
 * - `flex-wrap: nowrap` never breaks; `wrap` stacks lines along the cross
 *   axis; `wrap-reverse` stacks lines from the cross end.
 */
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {box, quad} from './helpers.ts'

test('flex-direction: row lays children out left to right', () => {
  const a = box({width: 3, height: 1})
  const b = box({width: 2, height: 1})
  const root = box({flexDirection: 'row', width: 10, height: 1}, [a, b])
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(a), [0, 0, 3, 1])
  assert.deepEqual(quad(b), [3, 0, 2, 1])
})

test('flex-direction: row-reverse places the first child at the right edge', () => {
  const a = box({width: 3, height: 1})
  const b = box({width: 2, height: 1})
  const root = box({flexDirection: 'row-reverse', width: 10, height: 1}, [a, b])
  root.calculateLayout(10, 1)
  // First child is at the main-start (right): left = 10 - 3 = 7; second: 10 - 3 - 2 = 5.
  assert.deepEqual(quad(a), [7, 0, 3, 1])
  assert.deepEqual(quad(b), [5, 0, 2, 1])
})

test('row-reverse keeps margins physical: the left margin stays on the left side', () => {
  const a = box({width: 3, height: 1, marginLeft: 1})
  const root = box({flexDirection: 'row-reverse', width: 10, height: 1}, [a])
  root.calculateLayout(10, 1)
  // Outer box is 4 wide (1 left + 3), placed at the main end: left = 10 - 4 + 1 = 7.
  assert.deepEqual(quad(a), [7, 0, 3, 1])
})

test('flex-direction: column lays children top to bottom and stretches their width', () => {
  const a = box({height: 2})
  const b = box({height: 1})
  const root = box({flexDirection: 'column', width: 8, height: 5}, [a, b])
  root.calculateLayout(8, 5)
  assert.deepEqual(quad(a), [0, 0, 8, 2])
  assert.deepEqual(quad(b), [0, 2, 8, 1])
})

test('flex-direction: column-reverse places the first child at the bottom', () => {
  const a = box({height: 2})
  const b = box({height: 1})
  const root = box({flexDirection: 'column-reverse', width: 8, height: 5}, [a, b])
  root.calculateLayout(8, 5)
  assert.deepEqual(quad(a), [0, 3, 8, 2])
  assert.deepEqual(quad(b), [0, 2, 8, 1])
})

test('row-reverse with justify-content: flex-end packs children at the main end (left)', () => {
  const a = box({width: 2, height: 1})
  const b = box({width: 2, height: 1})
  const root = box({flexDirection: 'row-reverse', width: 10, height: 1, justifyContent: 'flex-end'}, [a, b])
  root.calculateLayout(10, 1)
  // Free space is 6; flex-end pushes items to the main end, which is the left.
  assert.deepEqual(quad(a), [2, 0, 2, 1])
  assert.deepEqual(quad(b), [0, 0, 2, 1])
})

test('flex-wrap: nowrap keeps all items on one line even when they overflow', () => {
  const kids = [box({width: 6, height: 1}), box({width: 6, height: 1})]
  const root = box({flexDirection: 'row', width: 10, height: 3, flexWrap: 'nowrap'}, kids)
  root.calculateLayout(10, 3)
  assert.deepEqual(kids.map(quad), [[0, 0, 6, 1], [6, 0, 6, 1]])
})

test('flex-wrap: wrap breaks items that do not fit onto the next line', () => {
  const kids = [box({width: 4, height: 1}), box({width: 4, height: 1}), box({width: 4, height: 1})]
  const root = box({flexDirection: 'row', width: 10, height: 3, flexWrap: 'wrap'}, kids)
  root.calculateLayout(10, 3)
  // Two 4-wide items fit on line 1 (8 <= 10); the third starts line 2 at y = 1.
  assert.deepEqual(kids.map(quad), [[0, 0, 4, 1], [4, 0, 4, 1], [0, 1, 4, 1]])
})

test('flex-wrap: wrap in a column flows onto new columns along the row axis', () => {
  const kids = [box({width: 2, height: 3}), box({width: 2, height: 3}), box({width: 2, height: 3})]
  const root = box({flexDirection: 'column', width: 4, height: 5, flexWrap: 'wrap'}, kids)
  root.calculateLayout(4, 5)
  // Height 5 fits one 3-tall item per column, so each item opens a new column:
  // x = 0, 2, 4 (the third overflows the 4-wide container rather than shrinking).
  assert.deepEqual(kids.map(quad), [[0, 0, 2, 3], [2, 0, 2, 3], [4, 0, 2, 3]])
})

test('flex-wrap: wrap in a column keeps items that fit on the same column', () => {
  const kids = [box({width: 2, height: 2}), box({width: 2, height: 2}), box({width: 2, height: 2})]
  const root = box({flexDirection: 'column', width: 4, height: 5, flexWrap: 'wrap'}, kids)
  root.calculateLayout(4, 5)
  assert.deepEqual(kids.map(quad), [[0, 0, 2, 2], [0, 2, 2, 2], [2, 0, 2, 2]])
})

test('wrap-reverse stacks additional lines from the cross end', () => {
  const kids = [box({width: 4, height: 1}), box({width: 4, height: 1}), box({width: 4, height: 1})]
  const root = box({flexDirection: 'row', width: 10, height: 4, flexWrap: 'wrap-reverse'}, kids)
  root.calculateLayout(10, 4)
  // Two lines of height 1: line 0 at y = 3, line 1 at y = 2.
  assert.deepEqual(kids.map(quad), [[0, 3, 4, 1], [4, 3, 4, 1], [0, 2, 4, 1]])
})
