import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {elements, find, mount} from './helpers.ts'
import type {DOMElement, TextNode} from '../../src/dom/index.ts'

function names(element: DOMElement): string[] {
  return element.children.map((child) => child.nodeName)
}

test('nested glyph-text inside text becomes glyph-virtual-text', () => {
  const m = mount(h('glyph-text', null, 'a', h('glyph-text', {textStyles: {bold: true}}, 'b'), 'c'))
  assert.equal(m.shape(), 'text(#text("a"), virtual-text(#text("b")), #text("c"))')
  const virtual = find(m.root.element, 'glyph-virtual-text')
  assert.equal(virtual.layout, null)
  assert.deepEqual(virtual.style, {text: {bold: true}})
  assert.equal(m.text(), 'abc')
})

test('a bare string outside a text context throws with the exact message', () => {
  const m = mount(h('glyph-box', null, 'oops'), {silentErrors: true})
  assert.equal(m.uncaught.length, 1)
  assert.equal((m.uncaught[0]?.error as Error).message, 'Text string "oops" must be rendered inside <Text> component')
  assert.equal(m.text(), '')
  assert.equal(m.commits(), 0)
})

test('a bare string at the root throws the same message', () => {
  const m = mount('loose', {silentErrors: true})
  assert.equal((m.uncaught[0]?.error as Error).message, 'Text string "loose" must be rendered inside <Text> component')
})

test('a number child is text and obeys the same rule', () => {
  const ok = mount(h('glyph-text', null, 42))
  assert.equal(ok.text(), '42')
  const bad = mount(h('glyph-box', null, 42), {silentErrors: true})
  assert.equal((bad.uncaught[0]?.error as Error).message, 'Text string "42" must be rendered inside <Text> component')
})

test('a box inside a text context throws', () => {
  const m = mount(h('glyph-text', null, h('glyph-box', null, 'x')), {silentErrors: true})
  assert.equal(m.uncaught.length, 1)
  assert.equal((m.uncaught[0]?.error as Error).message, "<Box> can't be nested inside <Text> component")
})

test('a box inside a text nested in a box is still rejected: the context does not leak out', () => {
  const m = mount(
    h('glyph-box', null, h('glyph-text', null, 'a'), h('glyph-box', null, h('glyph-text', null, 'b'))),
  )
  assert.equal(m.shape(), 'box(text(#text("a")), box(text(#text("b"))))')
})

test('a link inside text is allowed and carries its href attribute', () => {
  const m = mount(h('glyph-text', null, 'see ', h('glyph-link', {href: 'https://example.test'}, 'docs')))
  assert.equal(m.shape(), 'text(#text("see "), link(#text("docs")))')
  const link = find(m.root.element, 'glyph-link')
  assert.equal(link.layout, null)
  assert.deepEqual(link.attributes, {href: 'https://example.test'})
  assert.equal(m.text(), 'see docs')
})

test('a link outside text throws', () => {
  const m = mount(h('glyph-box', null, h('glyph-link', {href: 'https://example.test'}, 'docs')), {silentErrors: true})
  assert.equal((m.uncaught[0]?.error as Error).message, '<Link> must be rendered inside <Text> component')
  const root = mount(h('glyph-link', {href: 'x'}, 'docs'), {silentErrors: true})
  assert.equal((root.uncaught[0]?.error as Error).message, '<Link> must be rendered inside <Text> component')
})

test('a text nested inside a link inside text stays in the text context', () => {
  const m = mount(
    h('glyph-text', null, h('glyph-link', {href: 'https://example.test'}, h('glyph-text', {textStyles: {italic: true}}, 'inner'))),
  )
  assert.equal(m.shape(), 'text(link(virtual-text(#text("inner"))))')
})

test('menu-style conditional text does not keep a stale text context', () => {
  const m = mount(h('glyph-box', null, h('glyph-text', null, 'first')))
  m.rerender(h('glyph-box', null, h('glyph-box', null, h('glyph-text', null, 'second'))))
  assert.equal(m.shape(), 'box(box(text(#text("second"))))')
})

test('keyed reorder moves nodes so DOM and layout children follow key order', () => {
  const items = (order: string[]): ReturnType<typeof h> =>
    h(
      'glyph-box',
      null,
      ...order.map((key) => h('glyph-box', {key}, h('glyph-text', null, key))),
    )
  const m = mount(items(['a', 'b', 'c']))
  const box = find(m.root.element, 'glyph-box')
  const byKey = new Map<string, DOMElement>()
  for (const child of box.children) {
    if (child.nodeName !== 'glyph-text' || child.children.length === 0) continue
    const text = child.children[0]
    if (text !== undefined && text.nodeName === '#text') byKey.set(text.nodeValue, child.parent ?? box)
  }
  const nodeFor = (key: string): DOMElement => {
    const match = elements(box, 'glyph-box').filter((child) => {
      const childText = child.children[0]?.children[0]
      return childText !== undefined && childText.nodeName === '#text' && childText.nodeValue === key
    })
    assert.equal(match.length, 1)
    const found = match[0]
    assert.ok(found !== undefined)
    return found
  }
  const [a, b, c] = ['a', 'b', 'c'].map(nodeFor)
  assert.deepEqual(box.children, [a, b, c])

  m.rerender(items(['c', 'a', 'b']))
  assert.deepEqual(box.children, [c, a, b])
  assert.deepEqual(box.children.map(nodeFor), [c, a, b])
  assert.ok(box.layout !== null)
  assert.equal(box.layout.getChildCount(), 3)
  assert.equal(box.children[0], c)
  assert.equal(box.children[1], a)
  assert.equal(box.children[2], b)

  m.rerender(items(['b', 'c']))
  assert.deepEqual(box.children, [b, c])
  assert.equal(box.layout.getChildCount(), 2)
  assert.equal(a.parent, null)
})

test('mixed element and text children keep document order across reorder', () => {
  const m = mount(
    h('glyph-text', null, 'a', h('glyph-box', {key: 'k'}, '') === undefined ? null : h('glyph-text', {key: 'v'}, 'v'), 'b'),
  )
  assert.deepEqual(names(find(m.root.element, 'glyph-text')), ['#text', 'glyph-virtual-text', '#text'])
  m.rerender(h('glyph-text', null, 'b', h('glyph-text', {key: 'v'}, 'v'), 'a'))
  assert.equal(m.text(), 'bva')
  assert.deepEqual(names(find(m.root.element, 'glyph-text')), ['#text', 'glyph-virtual-text', '#text'])
})

test('inserting a child between existing ones places it in both DOM and layout order', () => {
  const m = mount(
    h('glyph-box', null, h('glyph-box', {key: 'a'}), h('glyph-box', {key: 'c'})),
  )
  const box = find(m.root.element, 'glyph-box')
  const first = box.children[0]
  const last = box.children[1]
  m.rerender(h('glyph-box', null, h('glyph-box', {key: 'a'}), h('glyph-box', {key: 'b'}), h('glyph-box', {key: 'c'})))
  assert.equal(box.children.length, 3)
  assert.equal(box.children[0], first)
  assert.equal(box.children[2], last)
  const middle = box.children[1]
  assert.ok(middle !== undefined && middle.nodeName === 'glyph-box' && middle.layout !== null)
  assert.equal(middle.parent, box)
  assert.equal(box.layout?.getChildCount(), 3)
})

test('removing every child leaves the container empty and layout childless', () => {
  const m = mount(h('glyph-box', null, h('glyph-text', null, 'x'), h('glyph-box')))
  const box = find(m.root.element, 'glyph-box')
  m.rerender(h('glyph-box', null))
  assert.equal(box.children.length, 0)
  assert.equal(box.layout?.getChildCount(), 0)
})

test('a text node inside a text element is updated in place when siblings move', () => {
  const m = mount(h('glyph-text', null, 'one'))
  const textElement = find(m.root.element, 'glyph-text')
  const node = textElement.children[0]
  assert.ok(node !== undefined && node.nodeName === '#text')
  m.rerender(h('glyph-text', null, 'one', 'two'))
  assert.equal(textElement.children[0], node)
  assert.equal(m.text(), 'onetwo')
  assert.equal((textElement.children[1] as TextNode).nodeValue, 'two')
})
