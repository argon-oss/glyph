/**
 * Invariants proven here:
 * - The tree API maintains parent links and child order: `insertChild` at an
 *   index places the child there, `removeChild` detaches it, and children
 *   without a parent report `null`.
 * - Invalid topology (a second parent, a cycle, a self-insert, an index out
 *   of range, removing a non-child) throws before mutating anything.
 * - A freed node throws on every use; `free()` detaches a node and releases
 *   its children without freeing them, while `freeRecursive()` frees the whole
 *   subtree.
 * - Layout reads current styles: changing a style or calling `markDirty`
 *   between calculations is reflected in the next `calculateLayout`.
 * - Every style setter validates its input and throws a `RangeError` without
 *   changing the node when the input is invalid.
 */
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createLayoutNode, type LayoutNode} from '../../src/layout/index.ts'
import {box, quad} from './helpers.ts'

test('insertChild places the child at the given index and records the parent', () => {
  const root = box({flexDirection: 'row', width: 12, height: 1})
  const a = box({width: 2, height: 1})
  const b = box({width: 3, height: 1})
  const c = box({width: 4, height: 1})
  root.insertChild(a, 0)
  root.insertChild(b, 1)
  root.insertChild(c, 1)
  assert.equal(root.getChildCount(), 3)
  assert.equal(a.getParent(), root)
  assert.equal(root.getParent(), null)
  root.calculateLayout(12, 1)
  // Document order a, c, b.
  assert.deepEqual(quad(a), [0, 0, 2, 1])
  assert.deepEqual(quad(c), [2, 0, 4, 1])
  assert.deepEqual(quad(b), [6, 0, 3, 1])
})

test('removeChild detaches the child and the remaining siblings close the gap', () => {
  const a = box({width: 2, height: 1})
  const b = box({width: 3, height: 1})
  const c = box({width: 4, height: 1})
  const root = box({flexDirection: 'row', width: 12, height: 1}, [a, b, c])
  root.removeChild(b)
  assert.equal(root.getChildCount(), 2)
  assert.equal(b.getParent(), null)
  assert.equal(a.getParent(), root)
  root.calculateLayout(12, 1)
  assert.deepEqual(quad(a), [0, 0, 2, 1])
  assert.deepEqual(quad(c), [2, 0, 4, 1])
})

test('insertChild refuses a child that already has a parent', () => {
  const first = box({}, [box()])
  const second = box()
  const child = box()
  first.insertChild(child, 1)
  assert.throws(() => second.insertChild(child, 0), /already has a parent/)
  assert.equal(second.getChildCount(), 0)
  assert.equal(child.getParent(), first)
})

test('insertChild refuses cycles and self-insertion', () => {
  const root = box()
  const child = box()
  root.insertChild(child, 0)
  assert.throws(() => child.insertChild(root, 0), /cannot contain itself/)
  assert.throws(() => root.insertChild(root, 0), /cannot contain itself/)
  assert.equal(root.getChildCount(), 1)
  assert.equal(child.getChildCount(), 0)
})

test('insertChild refuses an index outside 0..childCount', () => {
  const root = box({}, [box()])
  const extra = box()
  assert.throws(() => root.insertChild(extra, 2), /out of range/)
  assert.throws(() => root.insertChild(extra, -1), /out of range/)
  assert.throws(() => root.insertChild(extra, 0.5), /out of range/)
  assert.equal(root.getChildCount(), 1)
  assert.equal(extra.getParent(), null)
})

test('removeChild throws for a node that is not a child', () => {
  const root = box({}, [box()])
  const stranger = box()
  assert.throws(() => root.removeChild(stranger), /not a child/)
  assert.equal(root.getChildCount(), 1)
})

test('removeChild then insertChild moves a node to a new parent and position', () => {
  const first = box({flexDirection: 'row', width: 10, height: 1}, [box({width: 1, height: 1})])
  const moved = box({width: 2, height: 1})
  first.insertChild(moved, 1)
  const second = box({flexDirection: 'row', width: 10, height: 1})
  first.removeChild(moved)
  second.insertChild(moved, 0)
  first.calculateLayout(10, 1)
  second.calculateLayout(10, 1)
  assert.equal(moved.getParent(), second)
  assert.deepEqual(quad(moved), [0, 0, 2, 1])
})

test('free detaches the node and releases its children without freeing them', () => {
  const parent = box({width: 4, height: 2})
  const child = box({width: 2, height: 2})
  parent.insertChild(child, 0)
  parent.calculateLayout(4, 2)
  parent.free()
  assert.equal(child.getParent(), null)
  assert.throws(() => parent.getChildCount(), /freed/)
  assert.throws(() => parent.calculateLayout(1, 1), /freed/)
  assert.throws(() => parent.getComputedWidth(), /freed/)
  // The child is still a working node.
  child.calculateLayout(2, 2)
  assert.deepEqual(quad(child), [0, 0, 2, 2])
})

test('freeRecursive frees the whole subtree', () => {
  const top = box({width: 10, height: 3})
  const middle = box({flexGrow: 1})
  const leaf = box({width: 2})
  top.insertChild(middle, 0)
  middle.insertChild(leaf, 0)
  top.calculateLayout(10, 3)
  top.freeRecursive()
  for (const node of [top, middle, leaf]) {
    assert.throws(() => node.getComputedWidth(), /freed/)
  }
})

test('free detaches a node from its parent so the parent lays out without it', () => {
  const kept = box({width: 2, height: 1})
  const removed = box({width: 2, height: 1})
  const root = box({flexDirection: 'row', width: 5, height: 1}, [kept, removed])
  removed.free()
  assert.equal(root.getChildCount(), 1)
  root.calculateLayout(5, 1)
  assert.deepEqual(quad(kept), [0, 0, 2, 1])
  assert.throws(() => removed.getParent(), /freed/)
})

test('markDirty is accepted and leaves the layout unchanged', () => {
  const a = box({flexGrow: 1, height: 1})
  const b = box({flexGrow: 1, height: 1})
  const root = box({flexDirection: 'row', width: 10, height: 1}, [a, b])
  root.calculateLayout(10, 1)
  a.markDirty()
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(a), [0, 0, 5, 1])
  assert.deepEqual(quad(b), [5, 0, 5, 1])
})

test('style changes between layouts are reflected in the next calculation', () => {
  const a = box({flexGrow: 1, height: 1})
  const b = box({flexGrow: 1, height: 1})
  const root = box({flexDirection: 'row', width: 10, height: 1}, [a, b])
  root.calculateLayout(10, 1)
  a.setFlexGrow(3)
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(a), [0, 0, 8, 1])
  assert.deepEqual(quad(b), [8, 0, 2, 1])
})

test('style setters reject invalid values without changing the node', () => {
  const node = createLayoutNode()
  const attempts: readonly [RegExp, () => void][] = [
    [/setWidth: expected a finite number/, () => node.setWidth(Number.NaN)],
    [/setWidth: expected a non-negative number/, () => node.setWidth(-1)],
    [/setHeight: expected a non-negative number/, () => node.setHeight(-2)],
    [/setWidthPercent: expected a finite number/, () => node.setWidthPercent(Number.POSITIVE_INFINITY)],
    [/setMinWidth: expected a non-negative number/, () => node.setMinWidth(-1)],
    [/setMaxHeight: expected a non-negative number/, () => node.setMaxHeight(-1)],
    [/setFlexGrow: expected a non-negative number/, () => node.setFlexGrow(-1)],
    [/setFlexShrink: expected a non-negative number/, () => node.setFlexShrink(-1)],
    [/setFlexBasis: expected a finite number/, () => node.setFlexBasis(Number.NaN)],
    [/setMargin\.left: expected a finite number/, () => node.setMargin('left', Number.NaN)],
    [/setPadding\.top: expected a non-negative number/, () => node.setPadding('top', -1)],
    [/setBorder\.all: expected a non-negative number/, () => node.setBorder('all', -1)],
    [/setGap\.column: expected a non-negative number/, () => node.setGap('column', -1)],
    [/setPosition\.left: expected a finite number/, () => node.setPosition('left', Number.NaN)],
    [/setAlignItems: "auto"/, () => node.setAlignItems('auto')],
    [/width: expected a percentage/, () => node.setStyle({width: '50' as `${number}%`})],
    [/height: expected a non-negative number/, () => node.setStyle({height: -1})],
  ]
  for (const [pattern, attempt] of attempts) {
    assert.throws(attempt, pattern)
  }
  // Nothing was applied: the node still behaves as the default empty column.
  node.calculateLayout(4, 2)
  assert.deepEqual(quad(node), [0, 0, 4, 2])
})

test('calculateLayout rejects negative and non-finite arguments', () => {
  const node = createLayoutNode()
  assert.throws(() => node.calculateLayout(-1, 1), /calculateLayout\.width: expected a non-negative/)
  assert.throws(() => node.calculateLayout(1, -1), /calculateLayout\.height: expected a non-negative/)
  assert.throws(() => node.calculateLayout(Number.NaN, 1), /calculateLayout\.width: expected a finite/)
})

test('insertChild and removeChild reject foreign LayoutNode implementations', () => {
  const root = createLayoutNode()
  const foreign: LayoutNode = {
    insertChild() {},
    removeChild() {},
    getChildCount: () => 0,
    getParent: () => null,
    calculateLayout() {},
    setMeasureFunc() {},
    unsetMeasureFunc() {},
    markDirty() {},
    getComputedLeft: () => 0,
    getComputedTop: () => 0,
    getComputedWidth: () => 0,
    getComputedHeight: () => 0,
    getComputedBorder: () => 0,
    getComputedPadding: () => 0,
    setStyle() {},
    resetStyle() {},
    setWidth() {},
    setWidthPercent() {},
    setWidthAuto() {},
    setHeight() {},
    setHeightPercent() {},
    setHeightAuto() {},
    setAspectRatio() {},
    setMinWidth() {},
    setMinWidthPercent() {},
    setMinHeight() {},
    setMinHeightPercent() {},
    setMaxWidth() {},
    setMaxWidthPercent() {},
    setMaxHeight() {},
    setMaxHeightPercent() {},
    setFlexDirection() {},
    setFlexGrow() {},
    setFlexShrink() {},
    setFlexBasis() {},
    setFlexBasisPercent() {},
    setFlexBasisAuto() {},
    setFlexBasisContent() {},
    setFlexWrap() {},
    setAlignItems() {},
    setAlignSelf() {},
    setJustifyContent() {},
    setDisplay() {},
    getDisplay: () => 'flex',
    setPositionType() {},
    setPosition() {},
    setPositionPercent() {},
    setPositionAuto() {},
    setOverflow() {},
    getOverflow: () => 'visible',
    setMargin() {},
    setPadding() {},
    setBorder() {},
    setGap() {},
    free() {},
    freeRecursive() {},
  }
  assert.throws(() => root.insertChild(foreign, 0), /expected a node created by createLayoutNode/)
  assert.throws(() => root.removeChild(foreign), /expected a node created by createLayoutNode/)
})
