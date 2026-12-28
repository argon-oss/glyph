import assert from 'node:assert/strict'
import test from 'node:test'
import {hitTest, rectContains} from '../../src/input/index.ts'
import {box, rect, rects, root, text} from './fixtures.ts'

test('hit test: the deepest element containing the point wins', () => {
  const inner = box()
  const middle = box(inner)
  const app = root(middle)
  const map = rects([app, rect(0, 0, 20, 10)], [middle, rect(2, 2, 10, 6)], [inner, rect(4, 3, 3, 2)])
  assert.equal(hitTest(app, map, 0, 0), app)
  assert.equal(hitTest(app, map, 2, 2), middle)
  assert.equal(hitTest(app, map, 4, 3), inner)
  assert.equal(hitTest(app, map, 6, 4), inner)
  assert.equal(hitTest(app, map, 7, 4), middle)
  assert.equal(hitTest(app, map, 12, 8), app)
})

test('hit test: later siblings painted on top win over earlier siblings and the parent', () => {
  const back = box()
  const front = box()
  const app = root(back, front)
  const map = rects(
    [app, rect(0, 0, 10, 5)],
    [back, rect(0, 0, 10, 5)],
    [front, rect(3, 1, 4, 2)],
  )
  assert.equal(hitTest(app, map, 4, 1), front)
  assert.equal(hitTest(app, map, 2, 1), back)
  assert.equal(hitTest(app, map, 0, 0), back)
  // Overlap between two siblings: the later one wins.
  const earlier = box()
  const later = box()
  const overlap = root(earlier, later)
  const overlapMap = rects(
    [overlap, rect(0, 0, 10, 5)],
    [earlier, rect(0, 0, 6, 5)],
    [later, rect(2, 0, 6, 5)],
  )
  assert.equal(hitTest(overlap, overlapMap, 3, 2), later)
  assert.equal(hitTest(overlap, overlapMap, 1, 2), earlier)
})

test('hit test: edges belong to the element — inclusive left/top, exclusive right/bottom', () => {
  const target = box()
  const tree = root(target)
  const map = rects([tree, rect(0, 0, 10, 5)], [target, rect(2, 1, 4, 3)])
  assert.equal(hitTest(tree, map, 2, 1), target)
  assert.equal(hitTest(tree, map, 5, 3), target)
  assert.equal(hitTest(tree, map, 1, 1), tree)
  assert.equal(hitTest(tree, map, 2, 0), tree)
  assert.equal(hitTest(tree, map, 6, 1), tree)
  assert.equal(hitTest(tree, map, 2, 4), tree)
  assert.equal(rectContains(rect(2, 1, 0, 3), 2, 1), false)
})

test('hit test: a subtree without a rect is skipped even when its children have rects', () => {
  const child = box()
  const hidden = box(child)
  const visible = box()
  const app = root(hidden, visible)
  const map = rects(
    [app, rect(0, 0, 10, 5)],
    [child, rect(1, 1, 3, 3)],
    [visible, rect(6, 0, 4, 5)],
  )
  assert.equal(hitTest(app, map, 2, 2), app)
  assert.equal(hitTest(app, map, 7, 2), visible)
})

test('hit test: a painted child that overflows its parent is hittable through the parent', () => {
  const grandchild = box()
  const child = box(grandchild)
  const parent = box(child)
  const app = root(parent)
  const map = rects(
    [app, rect(0, 0, 10, 10)],
    [parent, rect(0, 0, 2, 2)],
    [child, rect(5, 5, 3, 3)],
    [grandchild, rect(6, 6, 1, 1)],
  )
  // The root contains the point, so descendants are searched even though
  // the parent rect does not: the overflowing child (and its grandchild)
  // were painted and must win over the root.
  assert.equal(hitTest(app, map, 6, 6), grandchild)
  assert.equal(hitTest(app, map, 5, 5), child)
  assert.equal(hitTest(app, map, 1, 1), parent)
  assert.equal(hitTest(app, map, 8, 8), app)

  // A later sibling subtree painted on top wins through an overflowing
  // descendant over an earlier sibling that contains the point directly.
  const overflowingChild = box()
  const laterParent = box(overflowingChild)
  const earlier = box()
  const overlap = root(earlier, laterParent)
  const overlapMap = rects(
    [overlap, rect(0, 0, 10, 10)],
    [earlier, rect(0, 0, 10, 10)],
    [laterParent, rect(0, 0, 2, 2)],
    [overflowingChild, rect(5, 5, 3, 3)],
  )
  assert.equal(hitTest(overlap, overlapMap, 6, 6), overflowingChild)
  assert.equal(hitTest(overlap, overlapMap, 9, 9), earlier)
})

test('hit test: root missing from rects yields null; outside root yields null', () => {
  const child = box()
  const app = root(child)
  assert.equal(hitTest(app, rects([child, rect(0, 0, 5, 5)]), 1, 1), null)
  const map = rects([app, rect(2, 2, 6, 4)])
  assert.equal(hitTest(app, map, 1, 2), null)
  assert.equal(hitTest(app, map, 2, 1), null)
  assert.equal(hitTest(app, map, 8, 2), null)
  assert.equal(hitTest(app, map, 2, 6), null)
  assert.equal(hitTest(app, map, 7, 5), app)
})

test('hit test: text nodes are ignored and a leaf element is returned itself', () => {
  const label = text('hello')
  const wrapper = root(label)
  const map = rects([wrapper, rect(0, 0, 10, 1)])
  assert.equal(hitTest(wrapper, map, 3, 0), wrapper)
})
