import test from 'node:test'
import assert from 'node:assert/strict'
import {
  appendChild,
  createElement,
  createText,
  layoutText,
  plainText,
  setStyle,
} from '../../src/dom/index.ts'
import {LayoutMeasureMode} from '../../src/layout/index.ts'
import {expandTabs, stringWidth} from '../../src/text/index.ts'

function textWith(content: string) {
  const text = createElement('glyph-text')
  appendChild(text, createText(content))
  return text
}

function measure(text: ReturnType<typeof createElement>, width: number | undefined, widthMode: LayoutMeasureMode) {
  const layout = text.layout
  if (layout === null) throw new Error('glyph-text must have a layout node')
  const w = widthMode === LayoutMeasureMode.Undefined ? undefined : width
  const lines = layoutText(text, w)
  let widest = 0
  for (const line of lines) widest = Math.max(widest, stringWidth(line))
  return {width: widest, height: lines.length}
}

test('createElement gives a layout node to root, box and text only', () => {
  for (const name of ['glyph-root', 'glyph-box', 'glyph-text', 'glyph-virtual-text', 'glyph-link'] as const) {
    const element = createElement(name)
    const wantsLayout = name === 'glyph-root' || name === 'glyph-box' || name === 'glyph-text'
    assert.equal(element.layout !== null, wantsLayout, name)
    assert.equal(element.dirty, true)
    assert.deepEqual(element.children, [])
    assert.equal(element.parent, null)
    assert.deepEqual(element.style, {})
    assert.deepEqual(element.attributes, {})
  }
})

test('createText stores the exact value and starts detached', () => {
  const node = createText('hi')
  assert.equal(node.nodeName, '#text')
  assert.equal(node.nodeValue, 'hi')
  assert.equal(node.parent, null)
})

test('glyph-text measure returns natural size, zero for empty, and line counts', () => {
  assert.deepEqual(measure(textWith('hello\nhi'), undefined, LayoutMeasureMode.Undefined), {width: 5, height: 2})
  assert.deepEqual(measure(textWith('hello\nhi'), 3, LayoutMeasureMode.Exactly), {width: 3, height: 3})
  assert.deepEqual(measure(textWith(''), undefined, LayoutMeasureMode.Undefined), {width: 0, height: 0})
  assert.deepEqual(measure(textWith('a\n'), undefined, LayoutMeasureMode.Undefined), {width: 1, height: 2})
  assert.deepEqual(measure(textWith('你好'), undefined, LayoutMeasureMode.Undefined), {width: 4, height: 1})
})

test('wide text measures by cell width through the real layout node', () => {
  const root = createElement('glyph-root')
  setStyle(root, {layout: {alignItems: 'flex-start'}})
  const text = textWith('你好')
  appendChild(root, text)
  const rootLayout = root.layout
  assert.ok(rootLayout !== null)
  rootLayout.calculateLayout(10, undefined)
  const textLayout = text.layout
  assert.ok(textLayout !== null)
  assert.equal(textLayout.getComputedWidth(), 4)
  assert.equal(textLayout.getComputedHeight(), 1)
})

test('layoutText wraps, expands tabs, and handles unbounded widths', () => {
  const text = textWith('hello world')
  assert.deepEqual(layoutText(text, 5), ['hello', 'world'])
  assert.deepEqual(layoutText(text, undefined), ['hello world'])
  assert.deepEqual(layoutText(text, 0), ['hello world'])
  assert.deepEqual(layoutText(textWith('a\tb'), undefined), [expandTabs('a\tb')])
  assert.deepEqual(layoutText(textWith('a\n'), 10), ['a', ''])
  assert.deepEqual(layoutText(textWith(''), 10), [])
})

test('truncate modes stay on one line', () => {
  const text = textWith('abcdefghij')
  for (const mode of ['truncate', 'truncate-end', 'truncate-start', 'truncate-middle'] as const) {
    setStyle(text, {textWrap: mode})
    const lines = layoutText(text, 5)
    assert.equal(lines.length, 1, mode)
    assert.equal(lines[0]?.length, 5, mode)
  }
})

test('nested virtual-text and link contribute to plainText and measure', () => {
  const text = createElement('glyph-text')
  const virtual = createElement('glyph-virtual-text')
  const link = createElement('glyph-link')
  appendChild(virtual, createText('abc'))
  appendChild(link, createText('def'))
  appendChild(text, virtual)
  appendChild(text, link)
  assert.equal(plainText(text), 'abcdef')
  assert.deepEqual(measure(text, undefined, LayoutMeasureMode.Undefined), {width: 6, height: 1})
  assert.deepEqual(layoutText(text, 3), ['abc', 'def'])
})

test('layoutText and plainText reject non-text elements', () => {
  assert.throws(() => layoutText(createElement('glyph-box'), 10), /glyph-text/)
  assert.throws(() => plainText(createElement('glyph-root')), /glyph-text/)
})
