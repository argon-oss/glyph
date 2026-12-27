/**
 * Invariants proven here:
 * - `justify-content` places items along the main axis using the free space
 *   left after flexing; distribution values fall back to flex-start on
 *   overflow.
 * - `align-items` and `align-self` place items on the cross axis; `stretch`
 *   fills the line, `auto` inherits from the container, anything else wins.
 */
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {box, quad} from './helpers.ts'

// -- justify-content: row of three 2x1 items in a 10x1 container (free 4) -----

function rowWithJustify(justify: Parameters<ReturnType<typeof box>['setJustifyContent']>[0]) {
  const kids = [box({width: 2, height: 1}), box({width: 2, height: 1}), box({width: 2, height: 1})]
  const root = box({flexDirection: 'row', width: 10, height: 1, justifyContent: justify}, kids)
  root.calculateLayout(10, 1)
  return kids.map(quad)
}

test('justify-content: flex-start packs items at the content start', () => {
  assert.deepEqual(rowWithJustify('flex-start'), [[0, 0, 2, 1], [2, 0, 2, 1], [4, 0, 2, 1]])
})

test('justify-content: center puts half the free space on each side', () => {
  assert.deepEqual(rowWithJustify('center'), [[2, 0, 2, 1], [4, 0, 2, 1], [6, 0, 2, 1]])
})

test('justify-content: flex-end puts all free space before the items', () => {
  assert.deepEqual(rowWithJustify('flex-end'), [[4, 0, 2, 1], [6, 0, 2, 1], [8, 0, 2, 1]])
})

test('justify-content: space-between puts equal space only between items', () => {
  assert.deepEqual(rowWithJustify('space-between'), [[0, 0, 2, 1], [4, 0, 2, 1], [8, 0, 2, 1]])
})

test('justify-content: space-around gives each item half a share on both sides', () => {
  assert.deepEqual(rowWithJustify('space-around'), [[1, 0, 2, 1], [4, 0, 2, 1], [7, 0, 2, 1]])
})

test('justify-content: space-evenly gives equal gaps including the edges', () => {
  assert.deepEqual(rowWithJustify('space-evenly'), [[1, 0, 2, 1], [4, 0, 2, 1], [7, 0, 2, 1]])
})

test('justify-content falls back to flex-start when items overflow', () => {
  const kids = [box({width: 6, height: 1}), box({width: 6, height: 1})]
  const root = box({flexDirection: 'row', width: 10, height: 1, justifyContent: 'space-between'}, kids)
  root.calculateLayout(10, 1)
  assert.deepEqual(kids.map(quad), [[0, 0, 6, 1], [6, 0, 6, 1]])
})

test('justify-content: space-between with one item puts it at the start', () => {
  const kid = box({width: 2, height: 1})
  const root = box({flexDirection: 'row', width: 10, height: 1, justifyContent: 'space-between'}, [kid])
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(kid), [0, 0, 2, 1])
})

test('justify-content works on the column axis (vertical placement)', () => {
  const kids = [box({width: 1, height: 2}), box({width: 1, height: 2})]
  const root = box({flexDirection: 'column', width: 1, height: 10, justifyContent: 'space-between'}, kids)
  root.calculateLayout(1, 10)
  assert.deepEqual(kids.map(quad), [[0, 0, 1, 2], [0, 8, 1, 2]])
})

test('justify-content includes the main-axis gap in its free space', () => {
  const kids = [box({width: 2, height: 1}), box({width: 2, height: 1})]
  const root = box({flexDirection: 'row', width: 10, height: 1, justifyContent: 'space-between', columnGap: 2}, kids)
  root.calculateLayout(10, 1)
  // Free space is 10 - 2 - 2 - gap 2 = 4, all placed between the two items: 6.
  assert.deepEqual(kids.map(quad), [[0, 0, 2, 1], [8, 0, 2, 1]])
})

// -- align-items / align-self: one 2-cell tall child in a 10x5 row -------------

function rowWithAlign(align: 'flex-start' | 'center' | 'flex-end' | 'stretch', childHeight?: number) {
  const kid = box({width: 2, ...(childHeight === undefined ? {} : {height: childHeight})})
  const root = box({flexDirection: 'row', width: 10, height: 5, alignItems: align}, [kid])
  root.calculateLayout(10, 5)
  return quad(kid)
}

test('align-items: flex-start keeps the child at the line start', () => {
  assert.deepEqual(rowWithAlign('flex-start', 2), [0, 0, 2, 2])
})

test('align-items: center centers the child on the cross axis', () => {
  assert.deepEqual(rowWithAlign('center', 2), [0, 2, 2, 2])
})

test('align-items: flex-end pushes the child to the line end', () => {
  assert.deepEqual(rowWithAlign('flex-end', 2), [0, 3, 2, 2])
})

test('align-items: stretch fills the line cross size when the child has no cross size', () => {
  assert.deepEqual(rowWithAlign('stretch'), [0, 0, 2, 5])
})

test('align-items: stretch does not override a definite child cross size', () => {
  assert.deepEqual(rowWithAlign('stretch', 2), [0, 0, 2, 2])
})

test('align-items defaults to stretch', () => {
  const kid = box({width: 2})
  const root = box({flexDirection: 'row', width: 10, height: 5}, [kid])
  root.calculateLayout(10, 5)
  assert.deepEqual(quad(kid), [0, 0, 2, 5])
})

test('align-self overrides align-items for one child', () => {
  const kid = box({width: 2, height: 2, alignSelf: 'flex-end'})
  const root = box({flexDirection: 'row', width: 10, height: 5, alignItems: 'center'}, [kid])
  root.calculateLayout(10, 5)
  assert.deepEqual(quad(kid), [0, 3, 2, 2])
})

test('align-self overrides align-items for one child only', () => {
  const a = box({width: 2, height: 2, alignSelf: 'flex-start'})
  const b = box({width: 2, height: 2})
  const root = box({flexDirection: 'row', width: 10, height: 5, alignItems: 'flex-end'}, [a, b])
  root.calculateLayout(10, 5)
  assert.deepEqual(quad(a), [0, 0, 2, 2])
  assert.deepEqual(quad(b), [2, 3, 2, 2])
})

test('align-self: auto inherits align-items', () => {
  const kid = box({width: 2, height: 2, alignSelf: 'auto'})
  const root = box({flexDirection: 'row', width: 10, height: 5, alignItems: 'center'}, [kid])
  root.calculateLayout(10, 5)
  assert.deepEqual(quad(kid), [0, 2, 2, 2])
})

test('align-self: stretch stretches an auto-cross-size child in a single line', () => {
  const kid = box({width: 2, alignSelf: 'stretch'})
  const root = box({flexDirection: 'row', width: 10, height: 5, alignItems: 'center'}, [kid])
  root.calculateLayout(10, 5)
  assert.deepEqual(quad(kid), [0, 0, 2, 5])
})
