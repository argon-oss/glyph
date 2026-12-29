import test from 'node:test'
import assert from 'node:assert/strict'
import {Activity, createElement as h} from 'react'
import {find, mount} from './helpers.ts'
import type {DOMElement, TextNode} from '../../src/dom/index.ts'
import type {ReactNode} from 'react'
import {LayoutDisplay, LayoutEdge} from '../../src/layout/index.ts'

/** `<Activity>` needs its child in props for the published React types. */
function activity(mode: 'visible' | 'hidden', child: ReactNode): ReturnType<typeof h> {
  return h(Activity, {mode, children: child})
}

function firstText(element: DOMElement): TextNode {
  const node = element.children[0]
  assert.ok(node !== undefined && node.nodeName === '#text')
  return node
}

test('mount builds glyph-root > glyph-box > glyph-text > #text and commits once', () => {
  const m = mount(h('glyph-box', null, h('glyph-text', null, 'hi')))
  assert.equal(m.shape(), 'box(text(#text("hi")))')
  assert.equal(m.text(), 'hi')
  assert.equal(m.commits(), 1)
  assert.equal(m.root.element.nodeName, 'glyph-root')
  const box = find(m.root.element, 'glyph-box')
  const textElement = find(m.root.element, 'glyph-text')
  assert.equal(box.parent, m.root.element)
  assert.equal(textElement.parent, box)
  assert.equal(firstText(textElement).parent, textElement)
})

test('text update changes the text node value and commits again', () => {
  const m = mount(h('glyph-text', null, 'A'))
  const textElement = find(m.root.element, 'glyph-text')
  const node = firstText(textElement)
  m.rerender(h('glyph-text', null, 'B'))
  assert.equal(node.nodeValue, 'B')
  assert.equal(m.text(), 'B')
  assert.equal(m.commits(), 2)
  assert.equal(firstText(find(m.root.element, 'glyph-text')), node)
})

test('a rerender with new element identities but identical values commits without changing the DOM', () => {
  const m = mount(h('glyph-box', null, h('glyph-text', null, 'same')))
  const textElement = find(m.root.element, 'glyph-text')
  const node = firstText(textElement)
  assert.equal(m.commits(), 1)
  m.rerender(h('glyph-box', null, h('glyph-text', null, 'same')))
  // React commits after reconciliation even when the host values are equal;
  // the DOM layer's value equality makes the writes no-ops and the nodes stay.
  assert.equal(m.commits(), 2)
  assert.equal(firstText(find(m.root.element, 'glyph-text')), node)
  assert.equal(m.text(), 'same')
})

test('unmount clears the container and calls onCommit', () => {
  const m = mount(h('glyph-box', null, h('glyph-text', null, 'bye')))
  assert.equal(m.commits(), 1)
  m.unmount()
  assert.equal(m.root.element.children.length, 0)
  assert.equal(m.text(), '')
  assert.equal(m.commits(), 2)
})

test('style is applied: border, layout width and text colour reach the DOM element', () => {
  const style = {
    border: 'single',
    layout: {width: 10},
    text: {bold: true, color: {type: 'named', name: 'red'}},
  }
  const m = mount(h('glyph-box', {style}, h('glyph-text', null, 'x')))
  const box = find(m.root.element, 'glyph-box')
  assert.deepEqual(box.style, style)
  assert.ok(box.layout !== null)
  assert.equal(box.layout.getComputedBorder(LayoutEdge.Top), 1)
  box.layout.calculateLayout(80, 24)
  assert.equal(box.layout.getComputedWidth(), 10)
  const textElement = find(m.root.element, 'glyph-text')
  assert.deepEqual(textElement.style, {})
  assert.deepEqual(firstText(textElement).nodeValue, 'x')
})

test('textStyles is merged over style.text and wins on conflict', () => {
  const m = mount(
    h('glyph-box', {
      style: {text: {color: {type: 'named', name: 'red'}, bold: false}, backgroundColor: {type: 'named', name: 'blue'}},
      textStyles: {color: {type: 'named', name: 'green'}, italic: true},
    }),
  )
  const box = find(m.root.element, 'glyph-box')
  assert.deepEqual(box.style, {
    backgroundColor: {type: 'named', name: 'blue'},
    text: {color: {type: 'named', name: 'green'}, bold: false, italic: true},
  })
})

test('textStyles alone produces the same text style as style.text', () => {
  const m = mount(h('glyph-text', {textStyles: {bold: true}}, 'x'))
  assert.deepEqual(find(m.root.element, 'glyph-text').style, {text: {bold: true}})
})

test('updating style replaces it and removing style resets it', () => {
  const m = mount(h('glyph-box', {style: {border: 'single', layout: {width: 5}}}))
  const box = find(m.root.element, 'glyph-box')
  assert.ok(box.layout !== null)
  box.layout.calculateLayout(80, 24)
  assert.equal(box.layout.getComputedBorder(LayoutEdge.Top), 1)
  assert.equal(box.layout.getComputedWidth(), 5)
  m.rerender(h('glyph-box', {style: {border: 'double', layout: {width: 7}}}))
  assert.deepEqual(box.style, {border: 'double', layout: {width: 7}})
  box.layout.calculateLayout(80, 24)
  assert.equal(box.layout.getComputedWidth(), 7)
  m.rerender(h('glyph-box', null))
  assert.deepEqual(box.style, {})
  box.layout.calculateLayout(80, 24)
  assert.equal(box.layout.getComputedBorder(LayoutEdge.Top), 0)
  assert.equal(box.layout.getComputedWidth(), 80)
})

test('removing textStyles drops only the keys it contributed', () => {
  const m = mount(h('glyph-box', {style: {text: {bold: true}}, textStyles: {italic: true}}))
  const box = find(m.root.element, 'glyph-box')
  assert.deepEqual(box.style.text, {bold: true, italic: true})
  m.rerender(h('glyph-box', {style: {text: {bold: true}}}))
  assert.deepEqual(box.style.text, {bold: true})
})

test('attribute props are stored, updated and removed', () => {
  const m = mount(h('glyph-text', {tabIndex: 2, autoFocus: true}, h('glyph-link', {href: 'https://example.test'}, 'link')))
  const textElement = find(m.root.element, 'glyph-text')
  const link = find(m.root.element, 'glyph-link')
  assert.deepEqual(textElement.attributes, {tabIndex: 2, autoFocus: true})
  assert.deepEqual(link.attributes, {href: 'https://example.test'})
  m.rerender(h('glyph-text', {tabIndex: 0, autoFocus: false}, h('glyph-link', {href: 'https://other.test'}, 'link')))
  assert.deepEqual(textElement.attributes, {tabIndex: 0})
  assert.deepEqual(link.attributes, {href: 'https://other.test'})
  m.rerender(h('glyph-text', null, h('glyph-link', null, 'link')))
  assert.deepEqual(textElement.attributes, {})
  assert.deepEqual(link.attributes, {})
})

test('an unknown prop throws with the prop name and the element type', () => {
  const m = mount(h('glyph-box', {colour: 'red'}), {silentErrors: true})
  assert.equal(m.uncaught.length, 1)
  const error = m.uncaught[0]?.error
  assert.ok(error instanceof Error)
  assert.equal(error.message, 'glyph: unknown prop "colour" on <glyph-box>')
  assert.equal(m.text(), '')
})

test('handler-like props outside the accepted handler set remain unknown props', () => {
  const m = mount(h('glyph-box', {onKeyUp: () => undefined}), {silentErrors: true})
  assert.equal((m.uncaught[0]?.error as Error).message, 'glyph: unknown prop "onKeyUp" on <glyph-box>')
  const hover = mount(h('glyph-box', {onHover: () => undefined}), {silentErrors: true})
  assert.equal((hover.uncaught[0]?.error as Error).message, 'glyph: unknown prop "onHover" on <glyph-box>')
})

test('every accepted handler prop is stored on the element handlers attribute', () => {
  const names = [
    'onClick',
    'onKeyDown',
    'onKeyDownCapture',
    'onFocus',
    'onFocusCapture',
    'onBlur',
    'onBlurCapture',
    'onPaste',
    'onPasteCapture',
    'onMouseEnter',
    'onMouseLeave',
  ] as const
  const fns = Object.fromEntries(names.map((name) => [name, () => undefined])) as Record<string, () => void>
  const box = mount(h('glyph-box', fns))
  assert.equal(find(box.root.element, 'glyph-box').attributes.handlers?.['onClick'], fns['onClick'])
  const text = mount(h('glyph-text', fns, 'x'))
  assert.deepEqual(find(text.root.element, 'glyph-text').attributes.handlers, fns)
  const nested = mount(h('glyph-text', null, h('glyph-text', fns, 'x'), h('glyph-link', {...fns, href: 'https://example.test'}, 'y')))
  assert.deepEqual(find(nested.root.element, 'glyph-virtual-text').attributes.handlers, fns)
  assert.deepEqual(find(nested.root.element, 'glyph-link').attributes.handlers, fns)
})

test('handler props are updated and removed on rerender', () => {
  const first = (): void => undefined
  const second = (): void => undefined
  const m = mount(h('glyph-box', {onClick: first, onKeyDown: () => undefined}))
  const box = find(m.root.element, 'glyph-box')
  m.rerender(h('glyph-box', {onClick: second, onKeyDown: undefined}))
  assert.deepEqual(box.attributes.handlers, {onClick: second})
  m.rerender(h('glyph-box', null))
  assert.equal(box.attributes.handlers, undefined)
  assert.deepEqual(box.attributes, {})
})

test('a non-function handler prop is rejected with the path-named error and leaves the element unchanged', () => {
  const m = mount(h('glyph-box', {onClick: 'click', tabIndex: 1}), {silentErrors: true})
  assert.equal(m.uncaught.length, 1)
  const error = m.uncaught[0]?.error
  assert.ok(error instanceof TypeError)
  assert.equal(error.message, 'glyph: the "onClick" prop on <glyph-box> must be a function, got "click"')
  assert.equal(m.root.element.children.length, 0)

  const ok = mount(h('glyph-box', {onClick: () => undefined, tabIndex: 1}), {silentErrors: true})
  const okBox = find(ok.root.element, 'glyph-box')
  const previous = okBox.attributes
  ok.rerender(h('glyph-box', {onClick: () => undefined, onKeyDown: 42, tabIndex: 2}))
  assert.equal(ok.uncaught.length, 1)
  assert.ok(ok.uncaught[0]?.error instanceof TypeError)
  assert.equal(ok.uncaught[0]?.error.message, 'glyph: the "onKeyDown" prop on <glyph-box> must be a function, got 42')
  assert.equal(okBox.attributes, previous)
  assert.equal(okBox.attributes.tabIndex, 1)
  assert.deepEqual(Object.keys(okBox.attributes.handlers ?? {}), ['onClick'])
})

test('href is only valid on a link and must be a string', () => {
  const onBox = mount(h('glyph-text', null, h('glyph-text', {href: 'x'}, 'y')), {silentErrors: true})
  assert.equal((onBox.uncaught[0]?.error as Error).message, 'glyph: unknown prop "href" on <glyph-virtual-text>')
  const numeric = mount(h('glyph-text', null, h('glyph-link', {href: 42}, 'y')), {silentErrors: true})
  assert.ok(numeric.uncaught[0]?.error instanceof TypeError)
  assert.equal((numeric.uncaught[0]?.error as Error).message, 'glyph: the "href" prop on <glyph-link> must be a string, got number')
})

test('tabIndex and autoFocus reject non-number and non-boolean values', () => {
  const tab = mount(h('glyph-box', {tabIndex: '0'}), {silentErrors: true})
  assert.ok(tab.uncaught[0]?.error instanceof TypeError)
  assert.equal((tab.uncaught[0]?.error as Error).message, 'glyph: the "tabIndex" prop on <glyph-box> must be a number, got string')
  const focus = mount(h('glyph-box', {autoFocus: 1}), {silentErrors: true})
  assert.ok(focus.uncaught[0]?.error instanceof TypeError)
  assert.equal((focus.uncaught[0]?.error as Error).message, 'glyph: the "autoFocus" prop on <glyph-box> must be a boolean, got number')
})

test('a prop rejected on update leaves the previous style and attributes in place', () => {
  const m = mount(h('glyph-box', {style: {border: 'single'}, tabIndex: 1}), {silentErrors: true})
  const box = find(m.root.element, 'glyph-box')
  m.rerender(h('glyph-box', {style: {border: 'double'}, tabIndex: 'bad'}))
  assert.equal(m.uncaught.length, 1)
  assert.deepEqual(box.style, {border: 'single'})
  assert.deepEqual(box.attributes, {tabIndex: 1})
})

test('unknown host element types are rejected', () => {
  const m = mount(h('glyph-div', null), {silentErrors: true})
  assert.equal((m.uncaught[0]?.error as Error).message, 'glyph: unknown element type "glyph-div"; expected <Box>, <Text> or <Link>')
  const root = mount(h('glyph-root', null), {silentErrors: true})
  assert.equal(
    (root.uncaught[0]?.error as Error).message,
    'glyph: <glyph-root> is created by the renderer and cannot be rendered as an element',
  )
})

test('a hidden instance gets layout display none and unhiding restores the declared display', () => {
  const style = {layout: {height: 3, width: 4}}
  const m = mount(
    h('glyph-box', null, activity('visible', h('glyph-box', {style}, h('glyph-text', null, 'txt')))),
  )
  const box = find(m.root.element, 'glyph-box').children[0]
  assert.ok(box !== undefined && box.nodeName !== '#text' && box.layout !== null)
  const layout = box.layout
  layout.calculateLayout(80, 24)
  assert.equal(layout.getDisplay(), LayoutDisplay.Flex)
  assert.equal(layout.getComputedHeight(), 3)

  m.rerender(h('glyph-box', null, activity('hidden', h('glyph-box', {style}, h('glyph-text', null, 'txt')))))
  assert.equal(find(m.root.element, 'glyph-box').children[0], box)
  assert.equal(layout.getDisplay(), LayoutDisplay.None)
  layout.calculateLayout(80, 24)
  assert.equal(layout.getComputedHeight(), 0)
  assert.equal(find(m.root.element, 'glyph-text').children[0]?.nodeName, '#text')
  assert.equal((find(m.root.element, 'glyph-text').children[0] as TextNode).nodeValue, 'txt')

  m.rerender(h('glyph-box', null, activity('visible', h('glyph-box', {style}, h('glyph-text', null, 'txt')))))
  assert.equal(layout.getDisplay(), LayoutDisplay.Flex)
  layout.calculateLayout(80, 24)
  assert.equal(layout.getComputedHeight(), 3)
})

test('unhiding keeps an explicitly declared display none', () => {
  const style = {layout: {height: 3, display: LayoutDisplay.None}}
  const m = mount(h('glyph-box', null, activity('hidden', h('glyph-box', {style}))))
  m.rerender(h('glyph-box', null, activity('visible', h('glyph-box', {style}))))
  const box = find(m.root.element, 'glyph-box').children[0]
  assert.ok(box !== undefined && box.nodeName !== '#text' && box.layout !== null)
  assert.equal(box.layout.getDisplay(), LayoutDisplay.None)
})

test('a hidden text instance is blanked and restored with its text', () => {
  const m = mount(h('glyph-text', null, 'before', activity('visible', 'secret'), 'after'))
  const value = (): string => m.text()
  assert.equal(value(), 'beforesecretafter')
  m.rerender(h('glyph-text', null, 'before', activity('hidden', 'secret'), 'after'))
  assert.equal(value(), 'beforeafter')
  assert.equal(find(m.root.element, 'glyph-text').children.length, 3)
  m.rerender(h('glyph-text', null, 'before', activity('visible', 'secret'), 'after'))
  assert.equal(value(), 'beforesecretafter')
})

test('a single renderer root element is independent from another', () => {
  const a = mount(h('glyph-text', null, 'a'))
  const b = mount(h('glyph-text', null, 'b'))
  assert.equal(a.text(), 'a')
  assert.equal(b.text(), 'b')
  assert.notEqual(a.root.element, b.root.element)
})
