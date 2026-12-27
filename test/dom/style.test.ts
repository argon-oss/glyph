import test from 'node:test'
import assert from 'node:assert/strict'
import {
  appendChild,
  clearDirty,
  createElement,
  createText,
  getAttribute,
  insertBefore,
  markDirty,
  removeChild,
  setAttribute,
  setStyle,
  setTextNodeValue,
} from '../../src/dom/index.ts'
import {LayoutEdge} from '../../src/layout/index.ts'

test('new nodes start dirty and clearDirty clears the whole subtree', () => {
  const root = createElement('glyph-root')
  const box = createElement('glyph-box')
  const text = createElement('glyph-text')
  const leaf = createText('a')
  appendChild(text, leaf)
  appendChild(box, text)
  appendChild(root, box)
  assert.equal(clearDirty(root), true)
  assert.equal(root.dirty, false)
  assert.equal(box.dirty, false)
  assert.equal(text.dirty, false)
  assert.equal(clearDirty(root), false)
})

test('tree mutations mark the node and all ancestors dirty', () => {
  const root = createElement('glyph-root')
  const box = createElement('glyph-box')
  const text = createElement('glyph-text')
  const leaf = createText('a')
  appendChild(root, box)
  appendChild(box, text)
  appendChild(text, leaf)
  clearDirty(root)
  setTextNodeValue(leaf, 'b')
  assert.equal(root.dirty, true)
  assert.equal(box.dirty, true)
  assert.equal(text.dirty, true)
  clearDirty(root)
  insertBefore(root, createElement('glyph-box'), box)
  assert.equal(root.dirty, true)
  clearDirty(root)
  removeChild(root, box)
  assert.equal(root.dirty, true)
})

test('equal values do not mark dirty', () => {
  const root = createElement('glyph-root')
  const box = createElement('glyph-box')
  const text = createElement('glyph-text')
  const leaf = createText('a')
  appendChild(text, leaf)
  appendChild(box, text)
  appendChild(root, box)
  setStyle(box, {layout: {padding: 2}, text: {bold: true}})
  setAttribute(box, 'tabIndex', 3)
  clearDirty(root)

  setStyle(box, {layout: {padding: 2}, text: {bold: true}})
  setAttribute(box, 'tabIndex', 3)
  setTextNodeValue(leaf, 'a')
  assert.equal(root.dirty, false)
  assert.equal(box.dirty, false)
  assert.equal(text.dirty, false)
})

test('markDirty marks ancestors and clearDirty returns the previous root flag', () => {
  const root = createElement('glyph-root')
  const box = createElement('glyph-box')
  appendChild(root, box)
  clearDirty(root)
  markDirty(box)
  assert.equal(root.dirty, true)
  assert.equal(clearDirty(box), true)
  assert.equal(root.dirty, true)
})

test('setStyle applies layout style and resets omitted properties', () => {
  const box = createElement('glyph-box')
  const layout = box.layout
  assert.ok(layout !== null)
  setStyle(box, {layout: {padding: 2, width: 10, flexGrow: 1}})
  assert.equal(layout.getComputedPadding(LayoutEdge.Top), 2)
  setStyle(box, {layout: {width: 5}})
  assert.equal(layout.getComputedPadding(LayoutEdge.Top), 0)
  assert.equal(layout.getComputedWidth(), 0)
})

test('border decoration sets 1-cell borders unless a side is disabled', () => {
  const box = createElement('glyph-box')
  const layout = box.layout
  assert.ok(layout !== null)
  setStyle(box, {border: 'round', layout: {padding: 3}})
  assert.equal(layout.getComputedBorder(LayoutEdge.Top), 1)
  assert.equal(layout.getComputedBorder(LayoutEdge.Right), 1)
  assert.equal(layout.getComputedBorder(LayoutEdge.Bottom), 1)
  assert.equal(layout.getComputedBorder(LayoutEdge.Left), 1)
  setStyle(box, {border: 'round', borderSides: {top: false, left: false}})
  assert.equal(layout.getComputedBorder(LayoutEdge.Top), 0)
  assert.equal(layout.getComputedBorder(LayoutEdge.Left), 0)
  assert.equal(layout.getComputedBorder(LayoutEdge.Right), 1)
  assert.equal(layout.getComputedBorder(LayoutEdge.Bottom), 1)
})

test('border decoration overrides layout border except on sides disabled by borderSides', () => {
  const box = createElement('glyph-box')
  const layout = box.layout
  assert.ok(layout !== null)
  setStyle(box, {border: 'round', borderSides: {top: false}, layout: {border: 3, padding: 2}})
  assert.equal(layout.getComputedBorder(LayoutEdge.Top), 3)
  assert.equal(layout.getComputedBorder(LayoutEdge.Right), 1)
  assert.equal(layout.getComputedBorder(LayoutEdge.Bottom), 1)
  assert.equal(layout.getComputedBorder(LayoutEdge.Left), 1)
  assert.equal(layout.getComputedPadding(LayoutEdge.Top), 2)
  setStyle(box, {layout: {border: 3, padding: 2}})
  assert.equal(layout.getComputedBorder(LayoutEdge.Top), 3)
  assert.equal(layout.getComputedBorder(LayoutEdge.Right), 3)
  assert.equal(layout.getComputedBorder(LayoutEdge.Bottom), 3)
  assert.equal(layout.getComputedBorder(LayoutEdge.Left), 3)
})

test('mutating the passed style object after setStyle does not change element.style', () => {
  const box = createElement('glyph-box')
  const layout = box.layout
  assert.ok(layout !== null)
  const passed = {layout: {padding: 2}, text: {bold: true}}
  setStyle(box, passed)
  passed.layout.padding = 9
  passed.text.bold = false
  assert.deepEqual(box.style, {layout: {padding: 2}, text: {bold: true}})
  assert.notEqual(box.style, passed)
  assert.notEqual(box.style.layout, passed.layout)
  assert.notEqual(box.style.text, passed.text)
  assert.equal(layout.getComputedPadding(LayoutEdge.Top), 2)
  clearDirty(box)
  setStyle(box, {layout: {padding: 2}, text: {bold: true}})
  assert.equal(box.dirty, false)
})

test('borderText alone does not affect layout borders', () => {
  const box = createElement('glyph-box')
  const layout = box.layout
  assert.ok(layout !== null)
  setStyle(box, {borderText: {text: 'title'}})
  assert.equal(layout.getComputedBorder(LayoutEdge.Top), 0)
  assert.equal(layout.getComputedBorder(LayoutEdge.Bottom), 0)
})

test('setAttribute stores, replaces, compares and removes attributes', () => {
  const link = createElement('glyph-link')
  setAttribute(link, 'href', 'https://example.com')
  setAttribute(link, 'tabIndex', 0)
  assert.equal(getAttribute(link, 'href'), 'https://example.com')
  assert.equal(getAttribute(link, 'tabIndex'), 0)
  assert.equal(getAttribute(link, 'autoFocus'), undefined)
  clearDirty(link)
  setAttribute(link, 'href', 'https://example.com')
  assert.equal(link.dirty, false)
  setAttribute(link, 'href', undefined)
  assert.equal(getAttribute(link, 'href'), undefined)
  assert.equal(link.dirty, true)
})

test('setStyle is atomic when layout style validation fails', () => {
  const box = createElement('glyph-box')
  const layout = box.layout
  assert.ok(layout !== null)
  setStyle(box, {layout: {padding: 2}, border: 'round'})
  const beforeStyle = box.style
  const beforePadding = layout.getComputedPadding(LayoutEdge.Top)
  const beforeBorder = layout.getComputedBorder(LayoutEdge.Top)
  clearDirty(box)
  assert.throws(() => setStyle(box, {layout: {padding: -1}, text: {italic: true}}))
  assert.equal(box.style, beforeStyle)
  assert.equal(layout.getComputedPadding(LayoutEdge.Top), beforePadding)
  assert.equal(layout.getComputedBorder(LayoutEdge.Top), beforeBorder)
  assert.equal(box.dirty, false)
})
