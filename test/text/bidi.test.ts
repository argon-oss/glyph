/**
 * UAX #9 reordering: paragraph levels, explicit formatting, brackets,
 * numbers, mirroring and the class-level core.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mirrorCluster,
  reorderBidi,
  resolveBidiClasses,
} from '../../src/text/index.ts'

const HEBREW = ['\u05D0', '\u05D1', '\u05D2']

test('auto direction finds the first strong character', () => {
  const latin = reorderBidi(['a', 'b'])
  assert.equal(latin.paragraphLevel, 0)
  assert.deepEqual([...latin.levels], [0, 0])
  assert.deepEqual([...latin.visual], [0, 1])
  const hebrew = reorderBidi(HEBREW)
  assert.equal(hebrew.paragraphLevel, 1)
  assert.deepEqual([...hebrew.levels], [1, 1, 1])
  assert.deepEqual([...hebrew.visual], [2, 1, 0])
  assert.equal(reorderBidi(['1', '2']).paragraphLevel, 0)
})

test('explicit directions override the auto paragraph level', () => {
  assert.equal(reorderBidi(HEBREW, 'ltr').paragraphLevel, 0)
  assert.deepEqual([...reorderBidi(['a', 'b'], 'rtl').levels], [2, 2])
  assert.deepEqual([...reorderBidi(['a', 'b'], 'rtl').visual], [0, 1])
})

test('a Hebrew run inside Latin text reverses in place', () => {
  const result = reorderBidi([...'abc \u05D0\u05D1 def'])
  assert.equal(result.paragraphLevel, 0)
  assert.deepEqual([...result.levels], [0, 0, 0, 0, 1, 1, 0, 0, 0, 0])
  assert.deepEqual([...result.visual], [0, 1, 2, 3, 5, 4, 6, 7, 8, 9])
})

test('the UAX #9 neutral-resolution example resolves brackets by their contents', () => {
  const codePoints = [0x05D0, 0x05D1, 0x0028, 0x05D2, 0x05D3, 0x005B, 0x0026, 0x0065, 0x0066, 0x005D, 0x002E, 0x0029, 0x0067, 0x0068]
  const result = reorderBidi(codePoints.map((cp) => String.fromCodePoint(cp)), 'ltr')
  assert.deepEqual([...result.levels], [1, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0])
  assert.deepEqual([...result.visual], [1, 0, 2, 4, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13])
})

test('explicit embeddings assign levels and disappear from the output (X9)', () => {
  const result = reorderBidi(['a', '\u202B', '\u05D0', '\u05D1', '\u202C', 'b'])
  assert.deepEqual([...result.levels], [0, null, 1, 1, null, 0])
  assert.deepEqual([...result.visual], [0, 3, 2, 5])
})

test('a directional override forces the enclosed text to its direction', () => {
  const result = reorderBidi(['\u202E', 'a', 'b', '\u202C', 'c'])
  assert.deepEqual([...result.levels], [null, 1, 1, null, 0])
  assert.deepEqual([...result.visual], [2, 1, 4])
})

test('isolate initiators and PDI keep outer levels and their content reorders separately', () => {
  const result = reorderBidi(['a', '\u2066', '\u05D0', '\u05D1', '\u2069', 'b'])
  assert.deepEqual([...result.levels], [0, 0, 3, 3, 0, 0])
  assert.deepEqual([...result.visual], [0, 1, 3, 2, 4, 5])
})

test('boundary neutrals take the European number level inside RTL text', () => {
  const result = reorderBidi([...'\u05D0\u05D1', '1', '2'])
  assert.deepEqual([...result.levels], [1, 1, 2, 2])
  assert.deepEqual([...result.visual], [2, 3, 1, 0])
})

test('Arabic numbers sit two levels up in an LTR paragraph', () => {
  const result = reorderBidi(['a', '\u0661'], 'ltr')
  assert.deepEqual([...result.levels], [0, 2])
  assert.deepEqual([...result.visual], [0, 1])
})

test('brackets at an odd level are mirrored and reported', () => {
  const result = reorderBidi(['\u05D0', '(', '\u05D1', ')'])
  assert.deepEqual([...result.levels], [1, 1, 1, 1])
  assert.deepEqual([...result.visual], [3, 2, 1, 0])
  assert.deepEqual([...result.mirrored].sort(), [1, 3])
  assert.equal(mirrorCluster('('), ')')
  assert.equal(mirrorCluster(')'), '(')
  assert.equal(mirrorCluster('a'), 'a')
  assert.equal(mirrorCluster('(\u0301'), ')\u0301')
})

test('brackets at an even level are not mirrored', () => {
  const result = reorderBidi(['a', '(', 'b', ')'])
  assert.deepEqual([...result.mirrored], [])
  assert.deepEqual([...result.visual], [0, 1, 2, 3])
})

test('a combining cluster follows its base code point', () => {
  const result = reorderBidi(['a\u0301', '\u05D0', '\u05D1'])
  assert.deepEqual([...result.levels], [0, 1, 1])
  assert.deepEqual([...result.visual], [0, 2, 1])
})

test('trailing whitespace resets to the paragraph level (L1)', () => {
  assert.deepEqual([...resolveBidiClasses(['LRE', 'WS'], 0).levels], [null, 0])
  assert.deepEqual([...reorderBidi(['a', ' ']).levels], [0, 0])
})

test('BN clusters are removed by X9', () => {
  const result = reorderBidi(['a', '\u200D', 'b'])
  assert.deepEqual([...result.levels], [0, null, 0])
  assert.deepEqual([...result.visual], [0, 2])
})

test('the class-level core resolves explicit embeddings', () => {
  assert.deepEqual(resolveBidiClasses(['R', 'L', 'R'], 0), {levels: [1, 0, 1], visual: [0, 1, 2]})
  assert.deepEqual(
    resolveBidiClasses(['L', 'RLE', 'R', 'PDF', 'L'], 0),
    {levels: [0, null, 1, null, 0], visual: [0, 2, 4]},
  )
})

test('empty input resolves to an empty LTR paragraph', () => {
  const result = reorderBidi([])
  assert.equal(result.paragraphLevel, 0)
  assert.deepEqual([...result.levels], [])
  assert.deepEqual([...result.visual], [])
  assert.equal(result.mirrored.size, 0)
})
