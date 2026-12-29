/**
 * paint: RTL text lines are reordered into visual order, with styles,
 * hyperlinks and mirroring carried through the reordering.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {
  appendChild,
  createElement,
  createText,
  setStyle,
  type DOMElement,
  type ElementStyle,
} from '../../src/dom/index.ts'
import {paint, type Painted} from '../../src/frame/index.ts'
import {createRenderer} from '../../src/renderer/index.ts'
import {getCell, type Cell} from '../../src/screen/index.ts'
import {defaultStyle, type Color} from '../../src/termio/index.ts'

const RED: Color = {type: 'named', name: 'red'}

function box(style: ElementStyle = {}, ...children: DOMElement[]): DOMElement {
  const element = createElement('glyph-box')
  setStyle(element, style)
  for (const child of children) appendChild(element, child)
  return element
}

function text(content: string, style: ElementStyle = {}): DOMElement {
  const element = createElement('glyph-text')
  setStyle(element, style)
  appendChild(element, createText(content))
  return element
}

function root(...children: DOMElement[]): DOMElement {
  const element = createElement('glyph-root')
  for (const child of children) appendChild(element, child)
  return element
}

function cell(painted: Painted, x: number, y: number): Cell {
  const found = getCell(painted.screen, x, y)
  assert.ok(found !== undefined, `cell (${x}, ${y}) must exist`)
  return found
}

function row(painted: Painted, y: number): string {
  let line = ''
  for (let x = 0; x < painted.screen.width; x++) line += cell(painted, x, y).text
  return line
}

function paintLine(content: string, width = 12, style: ElementStyle = {}): Painted {
  const element = text(content, {layout: {width}, ...style})
  return paint(root(box({layout: {alignItems: 'flex-start'}}, element)), {width, height: 1})
}

test('a Hebrew line in an auto paragraph paints reversed in visual order', () => {
  const painted = paintLine('\u05D0\u05D1\u05D2')
  assert.equal(row(painted, 0).trimEnd(), '\u05D2\u05D1\u05D0')
})

test('plain Latin text paints unchanged', () => {
  const painted = paintLine('hello world')
  assert.equal(row(painted, 0).trimEnd(), 'hello world')
})

test('mixed Latin and Hebrew runs keep their neighbours in place', () => {
  const painted = paintLine('abc \u05D0\u05D1 def')
  assert.equal(row(painted, 0).trimEnd(), 'abc \u05D1\u05D0 def')
})

test('Arabic letters with European digits paint digits left of the letters', () => {
  const painted = paintLine('\u0627\u0628 123')
  assert.equal(row(painted, 0).trimEnd(), '123 \u0628\u0627')
})

test('brackets at an odd level paint their mirroring glyphs', () => {
  const painted = paintLine('\u05D0(\u05D1)')
  assert.equal(row(painted, 0).trimEnd(), '(\u05D1)\u05D0')
})

test('segment styles land in the visual cells after reordering', () => {
  const element = createElement('glyph-text')
  setStyle(element, {layout: {width: 8}})
  appendChild(element, createText('ab '))
  const hebrew = createElement('glyph-virtual-text')
  setStyle(hebrew, {text: {color: RED}})
  appendChild(hebrew, createText('\u05D0\u05D1'))
  appendChild(element, hebrew)
  const painted = paint(root(box({layout: {alignItems: 'flex-start'}}, element)), {width: 8, height: 1})
  assert.equal(row(painted, 0).trimEnd(), 'ab \u05D1\u05D0')
  assert.deepEqual(cell(painted, 0, 0).style, defaultStyle())
  assert.deepEqual(cell(painted, 3, 0).style, {...defaultStyle(), fg: RED})
  assert.deepEqual(cell(painted, 4, 0).style, {...defaultStyle(), fg: RED})
})

test('a hyperlink inside RTL text keeps its link on the visual cells', () => {
  const m = createRenderer({onCommit: () => {}})
  m.render(
    h('glyph-box', {style: {layout: {alignItems: 'flex-start'}}},
      h('glyph-text', null, h('glyph-link', {href: 'https://example.test'}, '\u05D0\u05D1\u05D2')),
    ),
  )
  const painted = paint(m.element, {width: 6, height: 1})
  assert.equal(row(painted, 0).trimEnd(), '\u05D2\u05D1\u05D0')
  for (const x of [0, 1, 2]) assert.equal(cell(painted, x, 0).hyperlink, 'https://example.test', `x=${x}`)
})

test('a wide character between Hebrew letters keeps its two cells', () => {
  const painted = paintLine('\u05D0\u4F60\u05D1', 6)
  assert.equal(cell(painted, 0, 0).text, '\u05D1')
  assert.equal(cell(painted, 1, 0).text, '\u4F60')
  assert.equal(cell(painted, 1, 0).width, 2)
  assert.equal(cell(painted, 3, 0).text, '\u05D0')
})

test('an explicit isolate reorders its contents without painting the initiators as glyphs', () => {
  const painted = paintLine('a \u2066\u05D0\u05D1\u2069 b', 10)
  const visible = row(painted, 0).replace(/[\u2066\u2069]/g, '')
  assert.equal(visible.trimEnd(), 'a \u05D1\u05D0 b')
})

test('a combining mark stays attached to its base through reordering', () => {
  const painted = paintLine('a\u0301\u05D0\u05D1', 6)
  assert.equal(cell(painted, 0, 0).text, 'a\u0301')
  assert.equal(row(painted, 0).trimEnd(), 'a\u0301\u05D1\u05D0')
})

test('truncate-end fits the logical line, then reorders it with the ellipsis as a neutral', () => {
  const painted = paintLine('\u05D0\u05D1\u05D2\u05D3\u05D4\u05D5', 4, {textWrap: 'truncate-end'})
  assert.equal(row(painted, 0), '\u2026\u05D2\u05D1\u05D0')
})

test('paint drops clusters removed by X9 from the painted output', () => {
  const painted = paintLine('a\u200B \u00ADb \uFEFFc\u202B\u05D0\u05D1\u202Cd', 12)
  const line = row(painted, 0)
  assert.equal(line.trimEnd(), 'a b c\u05D1\u05D0d')
  const removed: readonly (readonly [string, string])[] = [
    ['U+200B', '\u200B'],
    ['U+00AD', '\u00AD'],
    ['U+FEFF', '\uFEFF'],
    ['U+202B', '\u202B'],
    ['U+202C', '\u202C'],
  ]
  for (const [name, character] of removed) {
    assert.ok(!line.includes(character), `painted output must not contain ${name}`)
  }
})
