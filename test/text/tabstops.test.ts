/**
 * expandTabs contract tests.
 */

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {expandTabs, stringWidth} from '../../src/text/index.ts'

test('expandTabs: text without tabs is returned unchanged', () => {
  assert.equal(expandTabs('plain text'), 'plain text')
  assert.equal(expandTabs(''), '')
})

test('expandTabs: a tab advances to the next multiple of 8 columns by default', () => {
  assert.equal(expandTabs('\t'), ' '.repeat(8))
  assert.equal(expandTabs('a\tb'), `a${' '.repeat(7)}b`)
  assert.equal(expandTabs('abcdefg\t'), `abcdefg `)
  assert.equal(expandTabs('abcdefgh\t'), `abcdefgh${' '.repeat(8)}`)
})

test('expandTabs: consecutive tabs each advance to the following stop', () => {
  assert.equal(expandTabs('a\t\tb'), `a${' '.repeat(15)}b`)
})

test('expandTabs: a newline resets the column to zero', () => {
  assert.equal(expandTabs('abc\n\tx'), `abc\n${' '.repeat(8)}x`)
})

test('expandTabs: a CRLF pair counts as a newline and resets the column', () => {
  assert.equal(expandTabs('ab\r\n\tc'), 'ab\r\n' + ' '.repeat(8) + 'c')
  assert.equal(expandTabs('ab\r\n\tc', 4), 'ab\r\n' + ' '.repeat(4) + 'c')
})

test('expandTabs: an explicit width sets the stop interval', () => {
  assert.equal(expandTabs('ab\tc', 4), 'ab  c')
  assert.equal(expandTabs('abcd\tc', 4), 'abcd    c')
  assert.equal(expandTabs('\tx', 1), ' x')
})

test('expandTabs: columns are counted in terminal cells, not UTF-16 units', () => {
  // Two CJK ideographs occupy four columns, so the tab fills four cells to column 8.
  assert.equal(expandTabs('中文\tx'), `中文${' '.repeat(4)}x`)
  // A combining mark adds no column before the tab.
  assert.equal(expandTabs('e\u0301\t', 4), `e\u0301${' '.repeat(3)}`)
})

test('expandTabs: the expanded string occupies columns up to the next stop', () => {
  // Stop 5: 'ab' + 3 spaces; stop 10: 'cd' + 3 spaces; 10 + 2 (中) + 3 spaces = 15.
  const expanded = expandTabs('ab\tcd\t中\te', 5)
  assert.equal(expanded, 'ab   cd   中   e')
  assert.equal(stringWidth(expanded), 16)
})

test('expandTabs: a non-positive or fractional width is rejected', () => {
  assert.throws(() => expandTabs('a\tb', 0), RangeError)
  assert.throws(() => expandTabs('a\tb', -4), RangeError)
  assert.throws(() => expandTabs('a\tb', 2.5), RangeError)
})
