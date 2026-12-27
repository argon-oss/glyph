/**
 * wrapText contract tests.
 */

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {stringWidth, wrapText} from '../../src/text/index.ts'

test('wrapText wrap: empty text stays empty at any width', () => {
  assert.equal(wrapText('', 10, 'wrap'), '')
  assert.equal(wrapText('', 0, 'wrap'), '')
})

test('wrapText wrap: text that fits is returned unchanged', () => {
  assert.equal(wrapText('hello', 5, 'wrap'), 'hello')
  assert.equal(wrapText('hello world', 20, 'wrap'), 'hello world')
})

test('wrapText wrap: breaks at spaces and drops the spaces at the break', () => {
  assert.equal(wrapText('hello world', 5, 'wrap'), 'hello\nworld')
  assert.equal(wrapText('one two three', 7, 'wrap'), 'one two\nthree')
  assert.equal(wrapText('a b c d', 3, 'wrap'), 'a b\nc d')
})

test('wrapText wrap: spaces inside a line are preserved', () => {
  assert.equal(wrapText('a  b', 10, 'wrap'), 'a  b')
})

test('wrapText wrap: a word longer than the width is broken at cluster boundaries', () => {
  assert.equal(wrapText('abcdefgh', 3, 'wrap'), 'abc\ndef\ngh')
  assert.equal(wrapText('ab cdefgh', 4, 'wrap'), 'ab c\ndefg\nh')
  // The start of a long word fills the remaining cells of the open line.
  assert.equal(wrapText('ab cdefgh', 5, 'wrap'), 'ab cd\nefgh')
})

test('wrapText wrap: every wrapped line fits the width unless a single cluster is wider', () => {
  const text = 'the quick brown fox jumps over the lazy dog'
  for (let width = 1; width <= 12; width++) {
    for (const line of wrapText(text, width, 'wrap').split('\n')) {
      assert.ok(stringWidth(line) <= width, `line ${JSON.stringify(line)} exceeds ${width}`)
    }
  }
  // A CJK ideograph is two cells; at width 1 it stands alone on its line.
  assert.equal(wrapText('中文', 1, 'wrap'), '中\n文')
})

test('wrapText wrap: wide characters are never split and count as two cells', () => {
  assert.equal(wrapText('中文中文', 4, 'wrap'), '中文\n中文')
  assert.equal(wrapText('中文中文', 5, 'wrap'), '中文\n中文')
  assert.equal(wrapText('a中文b', 4, 'wrap'), 'a中\n文b')
  assert.equal(wrapText('中文中文中文', 3, 'wrap'), '中\n文\n中\n文\n中\n文')
})

test('wrapText wrap: combining marks stay attached to their base', () => {
  // 'e\u0301' is one cell; each cluster must remain intact after wrapping.
  assert.equal(wrapText('e\u0301e\u0301e\u0301', 2, 'wrap'), 'e\u0301e\u0301\ne\u0301')
})

test('wrapText wrap: emoji clusters stay intact and count as two cells', () => {
  const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}'
  assert.equal(wrapText(`${family}${family}`, 2, 'wrap'), `${family}\n${family}`)
  assert.equal(wrapText(`${family}${family}`, 4, 'wrap'), `${family}${family}`)
  assert.equal(wrapText(`ab${family}`, 3, 'wrap'), `ab\n${family}`)
})

test('wrapText wrap: existing newlines are preserved and paragraphs wrap independently', () => {
  assert.equal(wrapText('a\nb', 10, 'wrap'), 'a\nb')
  assert.equal(wrapText('hello world\nfoo bar', 5, 'wrap'), 'hello\nworld\nfoo\nbar')
  assert.equal(wrapText('a\n\nb', 10, 'wrap'), 'a\n\nb')
  assert.equal(wrapText('aa bb\ncc', 2, 'wrap'), 'aa\nbb\ncc')
})

test('wrapText wrap: a width of zero puts one cluster on each line', () => {
  assert.equal(wrapText('abc', 0, 'wrap'), 'a\nb\nc')
})

test('wrapText wrap: Cyrillic words break at spaces like Latin', () => {
  assert.equal(wrapText('привет мир', 6, 'wrap'), 'привет\nмир')
  assert.equal(wrapText('приветмир', 4, 'wrap'), 'прив\nетми\nр')
})

test('wrapText truncate: text within the width is returned unchanged', () => {
  assert.equal(wrapText('hello', 5, 'truncate-end'), 'hello')
  assert.equal(wrapText('hello', 10, 'truncate-end'), 'hello')
  assert.equal(wrapText('hello', 5, 'truncate'), 'hello')
  assert.equal(wrapText('hello', 5, 'truncate-start'), 'hello')
  assert.equal(wrapText('hello', 5, 'truncate-middle'), 'hello')
})

test('wrapText truncate-end: keeps the start and ends in an ellipsis that fits the width', () => {
  assert.equal(wrapText('hello world', 8, 'truncate-end'), 'hello w\u2026')
  assert.equal(wrapText('hello world', 8, 'truncate'), 'hello w\u2026')
  assert.equal(stringWidth(wrapText('hello world', 8, 'truncate-end')), 8)
})

test('wrapText truncate-start: keeps the end and starts with an ellipsis that fits the width', () => {
  assert.equal(wrapText('hello world', 8, 'truncate-start'), '\u2026o world')
  assert.equal(stringWidth(wrapText('hello world', 8, 'truncate-start')), 8)
})

test('wrapText truncate-middle: keeps both ends around an ellipsis that fits the width', () => {
  assert.equal(wrapText('hello world', 9, 'truncate-middle'), 'hell\u2026orld')
  assert.equal(wrapText('hello world', 8, 'truncate-middle'), 'hell\u2026rld')
  assert.equal(stringWidth(wrapText('hello world', 8, 'truncate-middle')), 8)
})

test('wrapText truncate: a width of one yields only the ellipsis', () => {
  for (const mode of ['truncate', 'truncate-end', 'truncate-start', 'truncate-middle'] as const) {
    assert.equal(wrapText('abc', 1, mode), '\u2026')
    assert.equal(wrapText('a', 1, mode), 'a')
  }
})

test('wrapText truncate: a width of zero or less yields the empty string', () => {
  for (const mode of ['truncate', 'truncate-end', 'truncate-start', 'truncate-middle'] as const) {
    assert.equal(wrapText('abc', 0, mode), '')
    assert.equal(wrapText('abc', -3, mode), '')
  }
})

test('wrapText truncate: wide characters are cut only at whole clusters', () => {
  assert.equal(wrapText('中文中文', 5, 'truncate-end'), '中文\u2026')
  assert.equal(wrapText('中文中文', 4, 'truncate-end'), '中\u2026')
  assert.equal(wrapText('中文中文', 5, 'truncate-start'), '\u2026中文')
  assert.equal(wrapText('中文中文', 6, 'truncate-middle'), '中\u2026文')
  for (let width = 1; width <= 8; width++) {
    for (const mode of ['truncate-end', 'truncate-start', 'truncate-middle'] as const) {
      assert.ok(stringWidth(wrapText('中文中文', width, mode)) <= width)
    }
  }
})

test('wrapText truncate: combining and emoji clusters are never split', () => {
  const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}'
  assert.equal(wrapText(`ab${family}cde`, 5, 'truncate-end'), `ab${family}\u2026`)
  assert.equal(wrapText(`ab${family}cde`, 6, 'truncate-end'), `ab${family}c\u2026`)
  assert.equal(wrapText('e\u0301e\u0301e\u0301', 2, 'truncate-end'), 'e\u0301\u2026')
})

test('wrapText truncate: never introduces a newline of its own', () => {
  for (const mode of ['truncate', 'truncate-end', 'truncate-start', 'truncate-middle'] as const) {
    const result = wrapText('hello world', 5, mode)
    assert.equal(result.includes('\n'), false, `${mode} returned ${JSON.stringify(result)}`)
  }
  // An input newline is data and is kept like any other cluster.
  assert.equal(wrapText('hello\nworld', 8, 'truncate-end'), 'hello\nwo\u2026')
})

test('wrapText: every mode returns a value whose lines fit the requested width', () => {
  const samples = ['', 'a', 'hello world', '中文中文中文', 'a\nb\nc', 'e\u0301e\u0301 e\u0301', '😀😀😀']
  const modes = ['wrap', 'truncate', 'truncate-end', 'truncate-start', 'truncate-middle'] as const
  for (const sample of samples) {
    for (const mode of modes) {
      for (let width = 1; width <= 10; width++) {
        const result = wrapText(sample, width, mode)
        if (mode === 'wrap') {
          for (const line of result.split('\n')) {
            const clusters = Array.from(new Intl.Segmenter('en', {granularity: 'grapheme'}).segment(line))
            const fits = stringWidth(line) <= width || clusters.length === 1
            assert.ok(fits, `wrap(${JSON.stringify(sample)}, ${width}) line ${JSON.stringify(line)}`)
          }
        } else {
          assert.ok(stringWidth(result) <= width, `${mode}(${JSON.stringify(sample)}, ${width}) = ${JSON.stringify(result)}`)
        }
      }
    }
  }
})
