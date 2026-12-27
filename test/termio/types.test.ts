import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  colorsEqual,
  defaultStyle,
  stylesEqual,
  type Color,
  type TextStyle,
} from '../../src/termio/index.ts'

test('defaultStyle has every attribute off and default colors', () => {
  assert.deepEqual(defaultStyle(), {
    fg: {type: 'default'},
    bg: {type: 'default'},
    bold: false,
    dim: false,
    italic: false,
    underline: 'none',
    blink: false,
    inverse: false,
    hidden: false,
    strikethrough: false,
    overline: false,
  })
})

test('defaultStyle returns a fresh value on every call', () => {
  const a = defaultStyle()
  const b = defaultStyle()
  assert.notEqual(a, b)
  assert.notEqual(a.fg, b.fg)
  assert.deepEqual(a, b)
})

test('colorsEqual compares by value across all color variants', () => {
  const colors: Color[] = [
    {type: 'default'},
    {type: 'named', name: 'red'},
    {type: 'named', name: 'brightBlue'},
    {type: 'indexed', index: 196},
    {type: 'rgb', r: 1, g: 2, b: 3},
  ]
  for (const color of colors) {
    const copy = {...color}
    assert.equal(colorsEqual(color, copy), true)
  }
  assert.equal(colorsEqual({type: 'named', name: 'red'}, {type: 'named', name: 'blue'}), false)
  assert.equal(colorsEqual({type: 'indexed', index: 1}, {type: 'indexed', index: 2}), false)
  assert.equal(colorsEqual({type: 'rgb', r: 1, g: 2, b: 3}, {type: 'rgb', r: 1, g: 2, b: 4}), false)
  assert.equal(colorsEqual({type: 'default'}, {type: 'named', name: 'black'}), false)
  assert.equal(colorsEqual({type: 'indexed', index: 0}, {type: 'named', name: 'black'}), false)
})

test('stylesEqual reports differences in any single attribute', () => {
  const base = defaultStyle()
  assert.equal(stylesEqual(base, defaultStyle()), true)

  const variations: TextStyle[] = [
    {...base, fg: {type: 'named', name: 'red'}},
    {...base, bg: {type: 'indexed', index: 42}},
    {...base, bold: true},
    {...base, dim: true},
    {...base, italic: true},
    {...base, underline: 'curly'},
    {...base, blink: true},
    {...base, inverse: true},
    {...base, hidden: true},
    {...base, strikethrough: true},
    {...base, overline: true},
  ]
  for (const variation of variations) {
    assert.equal(stylesEqual(base, variation), false)
  }
  const red = variations[0]
  assert.ok(red !== undefined)
  assert.equal(stylesEqual(red, {...base, fg: {type: 'named', name: 'red'}}), true)
})
