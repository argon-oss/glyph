/**
 * Invariants proven here:
 * - `flex-grow` distributes positive free space in proportion to the factors;
 *   a factor sum below one only claims that fraction of the free space.
 * - `flex-shrink` distributes a deficit in proportion to factor x flex base
 *   size; items never shrink below their minimum main size.
 * - `flex-basis` overrides the main size as the flex starting point and
 *   accepts cells, percentages of the container's inner main size, `auto`
 *   (the item's own size) and `content` (its intrinsic content size).
 */
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {box, quad, text} from './helpers.ts'

test('flex-grow: two equal grow factors split the free space evenly', () => {
  const a = box({flexGrow: 1})
  const b = box({flexGrow: 1})
  const root = box({flexDirection: 'row', width: 10, height: 1}, [a, b])
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(a), [0, 0, 5, 1])
  assert.deepEqual(quad(b), [5, 0, 5, 1])
})

test('flex-grow: factors 1 and 3 split the free space 5 and 15', () => {
  const a = box({flexGrow: 1})
  const b = box({flexGrow: 3})
  const root = box({flexDirection: 'row', width: 20, height: 1}, [a, b])
  root.calculateLayout(20, 1)
  assert.deepEqual(quad(a), [0, 0, 5, 1])
  assert.deepEqual(quad(b), [5, 0, 15, 1])
})

test('flex-grow: a growoing child starts from its fixed width and only grows past it', () => {
  const a = box({width: 4, flexGrow: 1})
  const b = box({width: 2, flexGrow: 1})
  const root = box({flexDirection: 'row', width: 10, height: 1}, [a, b])
  root.calculateLayout(10, 1)
  // Free space is 10 - 4 - 2 = 4: each gets 2 on top of its width.
  assert.deepEqual(quad(a), [0, 0, 6, 1])
  assert.deepEqual(quad(b), [6, 0, 4, 1])
})

test('flex-grow: a single child with flex-grow: 0.5 takes half the free space', () => {
  const a = box({flexGrow: 0.5})
  const root = box({flexDirection: 'row', width: 10, height: 1}, [a])
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(a), [0, 0, 5, 1])
})

test('flex-grow: a grow factor does not act in a content-sized (indefinite) container', () => {
  const a = box({width: 3, flexGrow: 1})
  const b = box({width: 4, flexGrow: 2})
  const root = box({flexDirection: 'row'}, [a, b])
  root.calculateLayout(undefined, 1)
  assert.deepEqual(quad(root), [0, 0, 7, 1])
  assert.deepEqual(quad(a), [0, 0, 3, 1])
  assert.deepEqual(quad(b), [3, 0, 4, 1])
})

test('flex-grow on the column axis adds height', () => {
  const header = box({height: 1})
  const body = box({flexGrow: 1})
  const root = box({flexDirection: 'column', width: 4, height: 10}, [header, body])
  root.calculateLayout(4, 10)
  assert.deepEqual(quad(header), [0, 0, 4, 1])
  assert.deepEqual(quad(body), [0, 1, 4, 9])
})

test('flex-shrink: equal shrink factors take equal shares of the deficit', () => {
  const kids = [0, 1, 2].map(() => box({width: 10, height: 1, flexShrink: 1}))
  const root = box({flexDirection: 'row', width: 12, height: 1}, kids)
  root.calculateLayout(12, 1)
  // Bases 30, container 12: deficit 18, each shrinks by 6 to 4.
  assert.deepEqual(kids.map(quad), [[0, 0, 4, 1], [4, 0, 4, 1], [8, 0, 4, 1]])
})

test('flex-shrink: shares are weighted by factor x base size', () => {
  const a = box({width: 10, height: 1, flexShrink: 1})
  const b = box({width: 10, height: 1, flexShrink: 3})
  const root = box({flexDirection: 'row', width: 12, height: 1}, [a, b])
  root.calculateLayout(12, 1)
  // Deficit 8, scaled factors 10 and 30: a loses 2 (-> 8), b loses 6 (-> 4).
  assert.deepEqual(quad(a), [0, 0, 8, 1])
  assert.deepEqual(quad(b), [8, 0, 4, 1])
})

test('flex-shrink: an item never shrinks below its min main size', () => {
  const a = box({width: 10, height: 1, flexShrink: 1, minWidth: 8})
  const b = box({width: 10, height: 1, flexShrink: 1})
  const root = box({flexDirection: 'row', width: 12, height: 1}, [a, b])
  root.calculateLayout(12, 1)
  // Naive split would give 6 each; a is clamped to 8 and b takes the rest (4).
  assert.deepEqual(quad(a), [0, 0, 8, 1])
  assert.deepEqual(quad(b), [8, 0, 4, 1])
})

test('flex-shrink: an item with flex-shrink: 0 keeps its size and pushes the others', () => {
  const fixed = box({width: 8, height: 1, flexShrink: 0})
  const flexible = box({width: 8, height: 1, flexShrink: 1})
  const root = box({flexDirection: 'row', width: 10, height: 1}, [fixed, flexible])
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(fixed), [0, 0, 8, 1])
  assert.deepEqual(quad(flexible), [8, 0, 2, 1])
})

test('flex-shrink is off by default, so overflowing items keep their size', () => {
  const a = box({width: 8, height: 1})
  const b = box({width: 8, height: 1})
  const root = box({flexDirection: 'row', width: 10, height: 1}, [a, b])
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(a), [0, 0, 8, 1])
  assert.deepEqual(quad(b), [8, 0, 8, 1])
})

test('flex-shrink on the column axis shrinks height', () => {
  const a = box({height: 8, flexShrink: 1})
  const b = box({height: 8, flexShrink: 1})
  const root = box({flexDirection: 'column', width: 3, height: 10}, [a, b])
  root.calculateLayout(3, 10)
  assert.deepEqual(quad(a), [0, 0, 3, 5])
  assert.deepEqual(quad(b), [0, 5, 3, 5])
})

test('flex-basis sets the starting size used for grow distribution', () => {
  const a = box({flexBasis: 4, flexGrow: 1})
  const b = box({flexBasis: 2, flexGrow: 3})
  const root = box({flexDirection: 'row', width: 14, height: 1}, [a, b])
  root.calculateLayout(14, 1)
  // Bases 4 and 2 leave 8 free: a gets 2 (-> 6), b gets 6 (-> 8).
  assert.deepEqual(quad(a), [0, 0, 6, 1])
  assert.deepEqual(quad(b), [6, 0, 8, 1])
})

test('flex-basis overrides width for shrinking as well', () => {
  const a = box({width: 100, flexBasis: 6, flexShrink: 1})
  const b = box({width: 1, flexBasis: 6, flexShrink: 1})
  const root = box({flexDirection: 'row', width: 8, height: 1}, [a, b])
  root.calculateLayout(8, 1)
  // Bases are 6 and 6 regardless of width; the deficit 4 shrinks each to 4.
  assert.deepEqual(quad(a), [0, 0, 4, 1])
  assert.deepEqual(quad(b), [4, 0, 4, 1])
})

test('flex-basis percentage resolves against the container inner main size', () => {
  const a = box({flexBasis: '25%', flexGrow: 1})
  const b = box({flexBasis: '25%', flexGrow: 1})
  const root = box({flexDirection: 'row', width: 20, height: 1}, [a, b])
  root.calculateLayout(20, 1)
  // Bases 5 and 5, free 10, each grows by 5 to 10.
  assert.deepEqual(quad(a), [0, 0, 10, 1])
  assert.deepEqual(quad(b), [10, 0, 10, 1])
})

test('flex-basis auto falls back to the item width', () => {
  const a = box({width: 7, flexBasis: 'auto'})
  const b = box({width: 3, flexBasis: 'auto'})
  const root = box({flexDirection: 'row', width: 10, height: 1}, [a, b])
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(a), [0, 0, 7, 1])
  assert.deepEqual(quad(b), [7, 0, 3, 1])
})

test('flex-basis content sizes the item from its measured content', () => {
  const a = text(4, 1, {flexBasis: 'content', flexGrow: 1})
  const b = text(2, 1, {flexBasis: 'content', flexGrow: 1})
  const root = box({flexDirection: 'row', width: 10, height: 1}, [a, b])
  root.calculateLayout(10, 1)
  // Content sizes 4 and 2 leave 4 free: each gets 2 -> 6 and 4.
  assert.deepEqual(quad(a), [0, 0, 6, 1])
  assert.deepEqual(quad(b), [6, 0, 4, 1])
})

test('flex-basis content ignores a width set on the item', () => {
  const a = text(4, 1, {width: 9, flexBasis: 'content'})
  const b = text(2, 1, {flexBasis: 'content'})
  const root = box({flexDirection: 'row', width: 10, height: 1}, [a, b])
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(a), [0, 0, 4, 1])
  assert.deepEqual(quad(b), [4, 0, 2, 1])
})

test('flex-basis percentage in a content-sized container behaves as content', () => {
  const a = text(3, 1, {flexBasis: '50%'})
  const b = text(4, 1, {flexBasis: '50%'})
  const root = box({flexDirection: 'row'}, [a, b])
  root.calculateLayout(undefined, 1)
  assert.deepEqual(quad(root), [0, 0, 7, 1])
  assert.deepEqual(quad(a), [0, 0, 3, 1])
  assert.deepEqual(quad(b), [3, 0, 4, 1])
})

test('flex-basis in a column controls the height', () => {
  const a = box({flexBasis: 2, flexGrow: 1})
  const b = box({flexBasis: 1})
  const root = box({flexDirection: 'column', width: 4, height: 7}, [a, b])
  root.calculateLayout(4, 7)
  assert.deepEqual(quad(a), [0, 0, 4, 6])
  assert.deepEqual(quad(b), [0, 6, 4, 1])
})
