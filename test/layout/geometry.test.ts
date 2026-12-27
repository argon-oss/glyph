/**
 * Geometry helpers are pure value functions: they never mutate their inputs
 * and always return values inside the documented bounds.
 */
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  addEdges,
  clamp,
  clampRect,
  edges,
  resolveEdges,
  unionRect,
  withinBounds,
  ZERO_EDGES,
} from '../../src/layout/geometry.ts'

test('edges() expands one, two and four arguments into top/right/bottom/left', () => {
  assert.deepEqual(edges(1), {top: 1, right: 1, bottom: 1, left: 1})
  assert.deepEqual(edges(1, 2), {top: 1, right: 2, bottom: 1, left: 2})
  assert.deepEqual(edges(1, 2, 3, 4), {top: 1, right: 2, bottom: 3, left: 4})
})

test('addEdges() sums each side independently', () => {
  assert.deepEqual(addEdges(edges(1, 2, 3, 4), edges(10, 20, 30, 40)), {
    top: 11,
    right: 22,
    bottom: 33,
    left: 44,
  })
})

test('resolveEdges() fills absent sides with zero and does not mutate the input', () => {
  const partial = {top: 2}
  assert.deepEqual(resolveEdges(partial), {top: 2, right: 0, bottom: 0, left: 0})
  assert.deepEqual(partial, {top: 2})
  assert.deepEqual(resolveEdges(), ZERO_EDGES)
})

test('ZERO_EDGES is the neutral element of addEdges()', () => {
  const e = edges(3, 4, 5, 6)
  assert.deepEqual(addEdges(e, ZERO_EDGES), e)
  assert.deepEqual(addEdges(ZERO_EDGES, e), e)
})

test('unionRect() returns the tight bounding box of two rectangles', () => {
  assert.deepEqual(unionRect({x: 2, y: 3, width: 4, height: 5}, {x: -1, y: 10, width: 2, height: 1}), {
    x: -1,
    y: 3,
    width: 7,
    height: 8,
  })
  assert.deepEqual(unionRect({x: 0, y: 0, width: 0, height: 0}, {x: 5, y: 5, width: 0, height: 0}), {
    x: 0,
    y: 0,
    width: 5,
    height: 5,
  })
})

test('clampRect() clips from below and returns zero extent for disjoint input', () => {
  const size = {width: 10, height: 5}
  assert.deepEqual(clampRect({x: 2, y: 1, width: 4, height: 2}, size), {x: 2, y: 1, width: 4, height: 2})
  assert.deepEqual(clampRect({x: -3, y: -2, width: 6, height: 4}, size), {x: 0, y: 0, width: 3, height: 2})
  assert.deepEqual(clampRect({x: 8, y: 4, width: 10, height: 10}, size), {x: 8, y: 4, width: 2, height: 1})
  assert.deepEqual(clampRect({x: 20, y: 0, width: 3, height: 3}, size), {x: 20, y: 0, width: 0, height: 3})
  assert.deepEqual(clampRect({x: 0, y: 0, width: 0, height: 0}, size), {x: 0, y: 0, width: 0, height: 0})
})

test('withinBounds() treats the lower edge as inside and the upper edge as outside', () => {
  const size = {width: 10, height: 5}
  assert.equal(withinBounds(size, {x: 0, y: 0}), true)
  assert.equal(withinBounds(size, {x: 9, y: 4}), true)
  assert.equal(withinBounds(size, {x: 10, y: 4}), false)
  assert.equal(withinBounds(size, {x: 9, y: 5}), false)
  assert.equal(withinBounds(size, {x: -1, y: 0}), false)
  assert.equal(withinBounds({width: 0, height: 0}, {x: 0, y: 0}), false)
})

test('clamp() applies the lower then the upper bound and leaves unbounded values untouched', () => {
  assert.equal(clamp(5, 0, 10), 5)
  assert.equal(clamp(-5, 0, 10), 0)
  assert.equal(clamp(15, 0, 10), 10)
  assert.equal(clamp(5, undefined, 3), 3)
  assert.equal(clamp(5, 8, undefined), 8)
  assert.equal(clamp(-2), -2)
})
