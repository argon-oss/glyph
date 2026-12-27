import test from 'node:test'
import assert from 'node:assert/strict'
import {appendChild, clearDirty, createElement, createText, insertBefore, removeChild, setStyle} from '../../src/dom/index.ts'

function layoutChildren(element: ReturnType<typeof createElement>): number {
  return element.layout?.getChildCount() ?? 0
}

function heightOneBox(): ReturnType<typeof createElement> {
  const box = createElement('glyph-box')
  setStyle(box, {layout: {height: 1}})
  return box
}

function computedTops(
  root: ReturnType<typeof createElement>,
  nodes: readonly ReturnType<typeof createElement>[],
): number[] {
  const layout = root.layout
  if (layout === null) throw new Error('root must have a layout node')
  layout.calculateLayout(10, 10)
  return nodes.map((node) => {
    const childLayout = node.layout
    if (childLayout === null) throw new Error('box must have a layout node')
    return childLayout.getComputedTop()
  })
}

test('appendChild moves a node from its old parent and detaches its layout node', () => {
  const root = createElement('glyph-root')
  const left = createElement('glyph-box')
  const right = createElement('glyph-box')
  appendChild(root, left)
  appendChild(root, right)
  const box = createElement('glyph-box')
  appendChild(left, box)
  assert.equal(layoutChildren(left), 1)
  assert.equal(box.parent, left)
  appendChild(right, box)
  assert.equal(box.parent, right)
  assert.equal(layoutChildren(left), 0)
  assert.equal(layoutChildren(right), 1)
  assert.equal(left.children.length, 0)
  assert.deepEqual(right.children, [box])
})

test('insertBefore preserves DOM order and layout order across style carriers', () => {
  const root = createElement('glyph-root')
  const a = createElement('glyph-box')
  const b = createElement('glyph-box')
  const text = createElement('glyph-virtual-text')
  const link = createElement('glyph-link')
  appendChild(root, a)
  appendChild(root, text)
  appendChild(root, b)
  assert.equal(layoutChildren(root), 2)
  insertBefore(root, link, b)
  assert.deepEqual(root.children, [a, text, link, b])
  assert.equal(root.children[1]?.layout, null)
  assert.equal(root.children[2]?.layout, null)
  const c = createElement('glyph-box')
  insertBefore(root, c, b)
  assert.deepEqual(root.children, [a, text, link, c, b])
  assert.equal(root.layout?.getChildCount(), 3)
})

test('insertBefore moving an earlier sibling keeps layout order in sync with DOM order', () => {
  const root = createElement('glyph-root')
  const a = heightOneBox()
  const b = heightOneBox()
  const c = heightOneBox()
  appendChild(root, a)
  appendChild(root, b)
  appendChild(root, c)
  insertBefore(root, a, c)
  assert.deepEqual(root.children, [b, a, c])
  assert.deepEqual(computedTops(root, [b, a, c]), [0, 1, 2])
})

test('insertBefore moving a node before its next sibling is a layout no-op', () => {
  const root = createElement('glyph-root')
  const a = heightOneBox()
  const b = heightOneBox()
  const c = heightOneBox()
  appendChild(root, a)
  appendChild(root, b)
  appendChild(root, c)
  insertBefore(root, a, b)
  assert.deepEqual(root.children, [a, b, c])
  assert.deepEqual(computedTops(root, [a, b, c]), [0, 1, 2])
})

test('insertBefore computes layout index past interleaved non-layout children after detach', () => {
  const root = createElement('glyph-root')
  const a = heightOneBox()
  const b = heightOneBox()
  const c = heightOneBox()
  const virtual = createElement('glyph-virtual-text')
  const link = createElement('glyph-link')
  appendChild(root, a)
  appendChild(root, virtual)
  appendChild(root, b)
  appendChild(root, link)
  appendChild(root, c)
  insertBefore(root, a, c)
  assert.deepEqual(root.children, [virtual, b, link, a, c])
  assert.deepEqual(computedTops(root, [b, a, c]), [0, 1, 2])
  insertBefore(root, c, link)
  assert.deepEqual(root.children, [virtual, b, c, link, a])
  assert.deepEqual(computedTops(root, [b, c, a]), [0, 1, 2])
})

test('appendChild rejects a layout element into glyph-text without mutating any tree', () => {
  for (const name of ['glyph-root', 'glyph-box', 'glyph-text'] as const) {
    const glyphText = createElement('glyph-text')
    const originalParent = createElement('glyph-box')
    const child = createElement(name)
    appendChild(originalParent, child)
    clearDirty(glyphText)
    clearDirty(originalParent)
    assert.throws(() => appendChild(glyphText, child), /Cannot insert a layout element into glyph-text/)
    assert.deepEqual(glyphText.children, [])
    assert.equal(layoutChildren(glyphText), 0)
    assert.equal(child.parent, originalParent)
    assert.deepEqual(originalParent.children, [child])
    assert.equal(layoutChildren(originalParent), 1)
    assert.equal(glyphText.dirty, false)
    assert.equal(originalParent.dirty, false)
    removeChild(originalParent, child)
    assert.equal(child.parent, null)
    assert.deepEqual(originalParent.children, [])
    assert.equal(layoutChildren(originalParent), 0)
  }
})

test('insertBefore rejects a layout element into glyph-text without mutating any tree', () => {
  const glyphText = createElement('glyph-text')
  const leaf = createText('x')
  appendChild(glyphText, leaf)
  const originalParent = createElement('glyph-box')
  const box = createElement('glyph-box')
  appendChild(originalParent, box)
  clearDirty(glyphText)
  clearDirty(originalParent)
  assert.throws(() => insertBefore(glyphText, box, leaf), /Cannot insert a layout element into glyph-text/)
  assert.deepEqual(glyphText.children, [leaf])
  assert.equal(leaf.parent, glyphText)
  assert.equal(layoutChildren(glyphText), 0)
  assert.equal(box.parent, originalParent)
  assert.deepEqual(originalParent.children, [box])
  assert.equal(layoutChildren(originalParent), 1)
  assert.equal(glyphText.dirty, false)
  assert.equal(originalParent.dirty, false)
  removeChild(originalParent, box)
  assert.equal(box.parent, null)
  const virtual = createElement('glyph-virtual-text')
  const link = createElement('glyph-link')
  appendChild(glyphText, virtual)
  appendChild(glyphText, link)
  appendChild(glyphText, createText('y'))
  assert.equal(layoutChildren(glyphText), 0)
})

test('insertBefore and removeChild reject nodes outside the parent', () => {
  const root = createElement('glyph-root')
  const other = createElement('glyph-box')
  const child = createElement('glyph-box')
  assert.throws(() => insertBefore(root, child, other), /not a child/)
  assert.throws(() => removeChild(root, child), /not a child/)
})

test('inserting an ancestor into its own descendant throws', () => {
  const root = createElement('glyph-root')
  const box = createElement('glyph-box')
  const inner = createElement('glyph-box')
  appendChild(root, box)
  appendChild(box, inner)
  assert.throws(() => appendChild(inner, root), /ancestor/)
  assert.throws(() => insertBefore(inner, box, inner), /not a child/)
})

test('removeChild detaches layout node but keeps the removed subtree intact', () => {
  const root = createElement('glyph-root')
  const box = createElement('glyph-box')
  const text = createElement('glyph-text')
  const leaf = createText('hi')
  appendChild(text, leaf)
  appendChild(box, text)
  appendChild(root, box)
  removeChild(root, box)
  assert.equal(box.parent, null)
  assert.deepEqual(root.children, [])
  assert.equal(layoutChildren(root), 0)
  assert.equal(box.layout !== null, true)
  assert.equal(text.layout !== null, true)
  assert.equal(text.parent, box)
  assert.equal(leaf.parent, text)
})

test('moving a node onto itself is a no-op', () => {
  const root = createElement('glyph-root')
  const box = createElement('glyph-box')
  const text = createElement('glyph-text')
  appendChild(root, box)
  appendChild(root, text)
  appendChild(root, box)
  assert.deepEqual(root.children, [text, box])
})

test('moving a node dirties its old parent and all ancestors', () => {
  const root = createElement('glyph-root')
  const left = createElement('glyph-box')
  const right = createElement('glyph-box')
  const box = createElement('glyph-box')
  appendChild(root, left)
  appendChild(root, right)
  appendChild(left, box)
  clearDirty(root)
  appendChild(right, box)
  assert.equal(left.dirty, true)
  assert.equal(right.dirty, true)
  assert.equal(root.dirty, true)
})
