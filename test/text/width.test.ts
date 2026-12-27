/**
 * stringWidth contract tests.
 *
 * Each test name states the invariant it proves.
 */

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {stringWidth} from '../../src/text/index.ts'

test('stringWidth: empty string has width 0', () => {
  assert.equal(stringWidth(''), 0)
})

test('stringWidth: printable ASCII is one cell per character', () => {
  assert.equal(stringWidth('hello'), 5)
  assert.equal(stringWidth('hello, world!'), 13)
})

test('stringWidth: Cyrillic and Latin accented letters are one cell each', () => {
  assert.equal(stringWidth('привет'), 6)
  assert.equal(stringWidth('é'), 1)
  assert.equal(stringWidth('Ж'), 1)
})

test('stringWidth: CJK ideographs and fullwidth forms are two cells each', () => {
  assert.equal(stringWidth('中'), 2)
  assert.equal(stringWidth('中文'), 4)
  assert.equal(stringWidth('Ａ'), 2)
  assert.equal(stringWidth('あ'), 2)
})

test('stringWidth: halfwidth katakana is one cell', () => {
  assert.equal(stringWidth('ｱ'), 1)
})

test('stringWidth: combining marks add no width to the cluster', () => {
  assert.equal(stringWidth('e\u0301'), 1)
  assert.equal(stringWidth('a\u0308\u0304'), 1)
  assert.equal(stringWidth('и\u0306'), 1)
})

test('stringWidth: variation selector-16 is zero-width on a non-emoji base', () => {
  // U+FE0F is a format character: alone it occupies no cell.
  assert.equal(stringWidth('\uFE0F'), 0)
})

test('stringWidth: ZWJ family emoji is one cluster of width 2', () => {
  const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}'
  assert.equal(stringWidth(family), 2)
})

test('stringWidth: regional indicator pairs (flags) are width 2, single indicators width 1', () => {
  assert.equal(stringWidth('\u{1F1FA}\u{1F1F8}'), 2)
  assert.equal(stringWidth('\u{1F1FA}\u{1F1F8}\u{1F1EB}\u{1F1F7}'), 4)
  assert.equal(stringWidth('\u{1F1FA}'), 1)
})

test('stringWidth: skin tone modifier attaches to the base and keeps width 2', () => {
  assert.equal(stringWidth('\u{1F44D}\u{1F3FB}'), 2)
  assert.equal(stringWidth('\u{1F469}\u{1F3FD}\u200D\u{1F4BB}'), 2)
})

test('stringWidth: code point plus VS16 is emoji presentation of width 2', () => {
  assert.equal(stringWidth('\u2764\uFE0F'), 2)
  assert.equal(stringWidth('\u26A0\uFE0F'), 2)
  // Without VS16 the same code points are text presentation, width 1.
  assert.equal(stringWidth('\u2764'), 1)
  assert.equal(stringWidth('\u26A0'), 1)
})

test('stringWidth: keycap sequence is an emoji cluster of width 2', () => {
  assert.equal(stringWidth('1\uFE0F\u20E3'), 2)
  assert.equal(stringWidth('#\uFE0F\u20E3'), 2)
  // The enclosing keycap (U+20E3) alone is a combining mark.
  assert.equal(stringWidth('\u20E3'), 0)
})

test('stringWidth: emoji presentation code points from EastAsianWidth W are width 2', () => {
  assert.equal(stringWidth('\u{1F600}'), 2)
  assert.equal(stringWidth('\u2728'), 2)
})

test('stringWidth: ambiguous-width code points are narrow (width 1)', () => {
  // U+00A1 INVERTED EXCLAMATION MARK and U+2013 EN DASH are East_Asian_Width A.
  assert.equal(stringWidth('\u00A1'), 1)
  assert.equal(stringWidth('\u2013'), 1)
  assert.equal(stringWidth('\u03B1'), 1)
})

test('stringWidth: tabs and C0/C1 controls are zero width', () => {
  assert.equal(stringWidth('\t'), 0)
  assert.equal(stringWidth('a\tb'), 2)
  assert.equal(stringWidth('\u0000'), 0)
  assert.equal(stringWidth('\u001B'), 0)
  assert.equal(stringWidth('\u007F'), 0)
  assert.equal(stringWidth('\u0085'), 0)
  assert.equal(stringWidth('\n'), 0)
})

test('stringWidth: format characters and zero-width joiners are zero width', () => {
  assert.equal(stringWidth('\u200B'), 0)
  assert.equal(stringWidth('\u200D'), 0)
  assert.equal(stringWidth('\uFEFF'), 0)
  assert.equal(stringWidth('\u200F'), 0)
})

test('stringWidth: ANSI escape sequences are measured as plain characters, not interpreted', () => {
  // ESC is zero-width; `[31m`, `red` and `[0m` are ordinary printable ASCII.
  assert.equal(stringWidth('\u001B[31mred\u001B[0m'), 4 + 3 + 3)
})

test('stringWidth: width is additive over the concatenation of clusters', () => {
  const parts = ['ab', '中', 'e\u0301', '\u{1F600}', 'x']
  const joined = parts.join('')
  const sum = parts.reduce((total, part) => total + stringWidth(part), 0)
  assert.equal(stringWidth(joined), sum)
})

test('stringWidth: astral code points are counted once, not once per UTF-16 unit', () => {
  assert.equal(stringWidth('\u{1F600}'), 2)
  assert.equal(stringWidth('\u{1D11E}'), 1)
})
