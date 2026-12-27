import test from 'node:test'
import assert from 'node:assert/strict'
import {appendChild, createElement, createText, setAttribute, setStyle, textSegments} from '../../src/dom/index.ts'
import {defaultStyle} from '../../src/termio/index.ts'

const RED = {type: 'named', name: 'red'} as const
const BLUE = {type: 'named', name: 'blue'} as const
const GREEN = {type: 'named', name: 'green'} as const

test('textSegments inherit defaultStyle and merge parent to child overlays', () => {
  const text = createElement('glyph-text')
  setStyle(text, {text: {color: RED, bold: true, underline: true}})
  const virtual = createElement('glyph-virtual-text')
  setStyle(virtual, {text: {color: BLUE, underline: false, italic: true}})
  appendChild(virtual, createText('a'))
  appendChild(text, createText('b'))
  appendChild(text, virtual)
  const segments = textSegments(text)
  assert.equal(segments.length, 2)
  assert.deepEqual(segments[0]?.text, 'b')
  assert.deepEqual(segments[0]?.style, {...defaultStyle(), fg: RED, bold: true, underline: 'single'})
  assert.equal(segments[0]?.hyperlink, undefined)
  assert.deepEqual(segments[1]?.text, 'a')
  assert.deepEqual(segments[1]?.style, {...defaultStyle(), fg: BLUE, bold: true, italic: true, underline: 'none'})
})

test('textSegments resolve string underline and background overrides', () => {
  const text = createElement('glyph-text')
  const red = {type: 'named', name: 'red'} as const
  const blue = {type: 'named', name: 'blue'} as const
  setStyle(text, {text: {backgroundColor: red, underline: 'curly'}})
  const virtual = createElement('glyph-virtual-text')
  setStyle(virtual, {text: {backgroundColor: blue, underline: 'double'}})
  appendChild(virtual, createText('v'))
  appendChild(text, virtual)
  appendChild(text, createText('t'))
  const segments = textSegments(text)
  assert.deepEqual(segments[0]?.style.bg, blue)
  assert.equal(segments[0]?.style.underline, 'double')
  assert.deepEqual(segments[1]?.style.bg, red)
  assert.equal(segments[1]?.style.underline, 'curly')
})

test('glyph-link sets hyperlink for descendants and nested links override', () => {
  const text = createElement('glyph-text')
  const outer = createElement('glyph-link')
  setAttribute(outer, 'href', 'https://outer.test')
  const inner = createElement('glyph-link')
  setAttribute(inner, 'href', 'https://inner.test')
  const noHref = createElement('glyph-link')
  appendChild(outer, createText('outer'))
  appendChild(inner, createText('inner'))
  appendChild(noHref, createText('empty'))
  appendChild(outer, inner)
  appendChild(outer, noHref)
  appendChild(text, outer)
  appendChild(text, createText('plain'))
  const segments = textSegments(text)
  assert.deepEqual(segments.map((s) => [s.text, s.hyperlink]), [
    ['outer', 'https://outer.test'],
    ['inner', 'https://inner.test'],
    ['empty', undefined],
    ['plain', undefined],
  ])
})

test('empty text nodes produce no segments and order is preserved', () => {
  const text = createElement('glyph-text')
  appendChild(text, createText(''))
  appendChild(text, createText('one'))
  appendChild(text, createText(''))
  appendChild(text, createText('two'))
  assert.deepEqual(textSegments(text).map((s) => s.text), ['one', 'two'])
})

test('textSegments applies root style.text to its own direct text children', () => {
  const text = createElement('glyph-text')
  setStyle(text, {text: {color: GREEN, dim: true}})
  appendChild(text, createText('hi'))
  assert.deepEqual(textSegments(text)[0]?.style, {...defaultStyle(), fg: GREEN, dim: true})
})
