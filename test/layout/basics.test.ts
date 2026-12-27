/**
 * Invariants proven here:
 * - `calculateLayout` is a function of both axis arguments; the height
 *   argument bounds the root exactly as the width argument does.
 * - Defaults are Yoga's: a node is a non-flexing column that stretches its
 *   children across its content box.
 * - Computed boxes are border boxes relative to the parent; getters report
 *   whole cells.
 */
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createLayoutNode} from '../../src/layout/index.ts'
import {box, quad, rect} from './helpers.ts'

test('a default root with only a width fills that width but has zero height for empty content', () => {
  const root = createLayoutNode()
  root.calculateLayout(20)
  assert.deepEqual(quad(root), [0, 0, 20, 0])
})

test('calculateLayout() honours both the width and the height argument', () => {
  const root = createLayoutNode()
  root.calculateLayout(20, 7)
  assert.deepEqual(quad(root), [0, 0, 20, 7])
  root.calculateLayout(12, 3)
  assert.deepEqual(quad(root), [0, 0, 12, 3])
})

test('an omitted height sizes the root by its content', () => {
  const root = box({width: 10}, [box({height: 2}), box({height: 3})])
  root.calculateLayout(10)
  assert.deepEqual(quad(root), [0, 0, 10, 5])
})

test('an omitted width sizes the root by its content', () => {
  const root = box({height: 4}, [box({width: 6})])
  root.calculateLayout(undefined, 4)
  assert.deepEqual(quad(root), [0, 0, 6, 4])
})

test('an explicit root width wins over the calculateLayout width argument', () => {
  const root = box({width: 8, height: 1})
  root.calculateLayout(50, 1)
  assert.deepEqual(quad(root), [0, 0, 8, 1])
})

test('a column is the default direction: children stack top to bottom at the content start', () => {
  const first = box({width: 10, height: 2})
  const second = box({width: 10, height: 1})
  const root = box({width: 10}, [first, second])
  root.calculateLayout(10)
  assert.deepEqual(quad(first), [0, 0, 10, 2])
  assert.deepEqual(quad(second), [0, 2, 10, 1])
  assert.deepEqual(quad(root), [0, 0, 10, 3])
})

test('a column with a content-sized height stacks children', () => {
  const first = box({height: 2})
  const second = box({height: 1})
  const root = box({width: 10}, [first, second])
  root.calculateLayout(10, 5)
  assert.deepEqual(quad(first), [0, 0, 10, 2])
  assert.deepEqual(quad(second), [0, 2, 10, 1])
  assert.deepEqual(quad(root), [0, 0, 10, 5])
})

test('align-items defaults to stretch, so auto-width column children fill the content width', () => {
  const child = box({height: 1})
  const root = box({width: 12, height: 1}, [child])
  root.calculateLayout(12, 1)
  assert.deepEqual(quad(child), [0, 0, 12, 1])
})

test('computed boxes start at zero before the first calculateLayout', () => {
  const node = box({width: 5, height: 5})
  assert.deepEqual(rect(node), {left: 0, top: 0, width: 0, height: 0})
})

test('getters report whole cells by rounding fractional layout', () => {
  const child = box({width: 10, flexGrow: 1, flexShrink: 1})
  const second = box({width: 10, flexGrow: 1, flexShrink: 1})
  const third = box({width: 10, flexGrow: 1, flexShrink: 1})
  const root = box({flexDirection: 'row', width: 10, height: 1}, [child, second, third])
  root.calculateLayout(10, 1)
  // 10 / 3 = 3.333 per child: edges round to 0, 3, 7, 10.
  assert.deepEqual([child, second, third].map(quad), [
    [0, 0, 3, 1],
    [3, 0, 4, 1],
    [7, 0, 3, 1],
  ])
})

test('re-laying out the same tree with a different size replaces all computed boxes', () => {
  const first = box({flexGrow: 1})
  const second = box({flexGrow: 1})
  const root = box({flexDirection: 'row', height: 1}, [first, second])
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(first), [0, 0, 5, 1])
  root.calculateLayout(6, 1)
  assert.deepEqual(quad(first), [0, 0, 3, 1])
  assert.deepEqual(quad(second), [3, 0, 3, 1])
})
