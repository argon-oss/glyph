/**
 * styleToSgr contract tests.
 *
 * Round-trip tests feed the emitted bytes through the termio parser and
 * compare the resulting style with the input, which proves the emission is
 * in the vocabulary the rest of the repository reads.
 */

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createParser, defaultStyle, stylesEqual, type TextStyle} from '../../src/termio/index.ts'
import {styleToSgr} from '../../src/text/index.ts'

function styleWith(patch: Partial<TextStyle>): TextStyle {
  return {...defaultStyle(), ...patch}
}

/** Feed `bytes` to a fresh parser and return the style after the last byte. */
function styleAfter(bytes: string): TextStyle {
  const parser = createParser()
  parser.feed(bytes)
  return parser.style
}

const ROUND_TRIP_CASES: readonly [string, TextStyle][] = [
  ['default style', defaultStyle()],
  ['bold', styleWith({bold: true})],
  ['dim', styleWith({dim: true})],
  ['italic', styleWith({italic: true})],
  ['underline single', styleWith({underline: 'single'})],
  ['underline double', styleWith({underline: 'double'})],
  ['underline curly', styleWith({underline: 'curly'})],
  ['underline dotted', styleWith({underline: 'dotted'})],
  ['underline dashed', styleWith({underline: 'dashed'})],
  ['blink', styleWith({blink: true})],
  ['inverse', styleWith({inverse: true})],
  ['hidden', styleWith({hidden: true})],
  ['strikethrough', styleWith({strikethrough: true})],
  ['overline', styleWith({overline: true})],
  ['named foreground', styleWith({fg: {type: 'named', name: 'red'}})],
  ['bright named background', styleWith({bg: {type: 'named', name: 'brightWhite'}})],
  ['indexed foreground', styleWith({fg: {type: 'indexed', index: 208}})],
  ['indexed background', styleWith({bg: {type: 'indexed', index: 0}})],
  ['rgb foreground', styleWith({fg: {type: 'rgb', r: 1, g: 2, b: 3}})],
  ['rgb background', styleWith({bg: {type: 'rgb', r: 255, g: 128, b: 0}})],
  [
    'all attributes together',
    styleWith({
      fg: {type: 'rgb', r: 10, g: 20, b: 30},
      bg: {type: 'indexed', index: 235},
      bold: true,
      dim: true,
      italic: true,
      underline: 'curly',
      blink: true,
      inverse: true,
      hidden: true,
      strikethrough: true,
      overline: true,
    }),
  ],
]

test('styleToSgr: the default style emits nothing', () => {
  assert.deepEqual(styleToSgr(defaultStyle()), {prefix: '', suffix: ''})
})

test('styleToSgr: prefix starts with a reset and non-default styles end with a reset suffix', () => {
  for (const [name, style] of ROUND_TRIP_CASES) {
    const {prefix, suffix} = styleToSgr(style)
    if (name === 'default style') continue
    assert.ok(prefix.startsWith('\u001B[0;'), `${name}: ${JSON.stringify(prefix)}`)
    assert.equal(suffix, '\u001B[0m', name)
  }
})

test('styleToSgr: applying prefix and suffix through the parser yields the input style', () => {
  for (const [name, style] of ROUND_TRIP_CASES) {
    const {prefix, suffix} = styleToSgr(style)
    const applied = styleAfter(`${prefix}x${suffix}`)
    assert.ok(stylesEqual(applied, defaultStyle()), `${name}: suffix did not reset`)
    const entered = styleAfter(prefix)
    assert.ok(stylesEqual(entered, style), `${name}: prefix parsed as ${JSON.stringify(entered)}`)
  }
})

test('styleToSgr: emission is independent of the style the terminal was in before', () => {
  const bold = styleWith({bold: true})
  const colored = styleWith({fg: {type: 'named', name: 'green'}})
  const prefix = styleToSgr(colored).prefix
  const parser = createParser()
  parser.feed(styleToSgr(bold).prefix)
  parser.feed(prefix)
  assert.ok(stylesEqual(parser.style, colored))
})

test('styleToSgr: named colors use the 16 ANSI codes in both grounds', () => {
  assert.equal(styleToSgr(styleWith({fg: {type: 'named', name: 'black'}})).prefix, '\u001B[0;30m')
  assert.equal(styleToSgr(styleWith({fg: {type: 'named', name: 'red'}})).prefix, '\u001B[0;31m')
  assert.equal(styleToSgr(styleWith({bg: {type: 'named', name: 'white'}})).prefix, '\u001B[0;47m')
  assert.equal(styleToSgr(styleWith({fg: {type: 'named', name: 'brightRed'}})).prefix, '\u001B[0;91m')
  assert.equal(styleToSgr(styleWith({bg: {type: 'named', name: 'brightBlack'}})).prefix, '\u001B[0;100m')
})

test('styleToSgr: extended colors use 38/48 with the indexed or rgb operand form', () => {
  assert.equal(styleToSgr(styleWith({fg: {type: 'indexed', index: 208}})).prefix, '\u001B[0;38;5;208m')
  assert.equal(styleToSgr(styleWith({bg: {type: 'rgb', r: 1, g: 2, b: 3}})).prefix, '\u001B[0;48;2;1;2;3m')
})

test('styleToSgr: underline variants use the 4:x colon subparameters', () => {
  assert.equal(styleToSgr(styleWith({underline: 'single'})).prefix, '\u001B[0;4m')
  assert.equal(styleToSgr(styleWith({underline: 'double'})).prefix, '\u001B[0;21m')
  assert.equal(styleToSgr(styleWith({underline: 'curly'})).prefix, '\u001B[0;4:3m')
  assert.equal(styleToSgr(styleWith({underline: 'dotted'})).prefix, '\u001B[0;4:4m')
  assert.equal(styleToSgr(styleWith({underline: 'dashed'})).prefix, '\u001B[0;4:5m')
})

test('styleToSgr: out-of-range color components are rejected', () => {
  assert.throws(() => styleToSgr(styleWith({fg: {type: 'rgb', r: 256, g: 0, b: 0}})), RangeError)
  assert.throws(() => styleToSgr(styleWith({bg: {type: 'rgb', r: 0, g: -1, b: 0}})), RangeError)
  assert.throws(() => styleToSgr(styleWith({fg: {type: 'rgb', r: 0, g: 0, b: 1.5}})), RangeError)
  assert.throws(() => styleToSgr(styleWith({fg: {type: 'indexed', index: 256}})), RangeError)
})
