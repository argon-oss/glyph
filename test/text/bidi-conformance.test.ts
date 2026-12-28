/**
 * Conformance subsets of the Unicode 18.0.0 BidiCharacterTest and BidiTest
 * files (every 100th / 500th case respectively, original lines preserved).
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {reorderBidi} from '../../src/text/index.ts'

function fixture(name: string): string {
  return readFileSync(new URL(`./${name}`, import.meta.url), 'utf8')
}

test('BidiCharacterTest subset: levels, paragraph level and visual order match', () => {
  const lines = fixture('bidi-conformance-characters.txt').trim().split('\n')
  assert.ok(lines.length > 500, 'character fixture should hold hundreds of cases')
  for (const line of lines) {
    const fields = line.split(';')
    assert.equal(fields.length, 5, line)
    const [inputField, directionField, paragraphField, levelsField, visualField] = fields
    assert.ok(
      inputField !== undefined && directionField !== undefined && paragraphField !== undefined &&
      levelsField !== undefined && visualField !== undefined,
      line,
    )
    const codePoints = inputField.trim().split(/\s+/).map((value) => Number.parseInt(value, 16))
    const direction = directionField.trim() === '0' ? 'ltr' : directionField.trim() === '1' ? 'rtl' : 'auto'
    const expectedLevels = levelsField.trim().split(/\s+/).map((value) => (value === 'x' ? null : Number(value)))
    const expectedVisual = visualField.trim() === '' ? [] : visualField.trim().split(/\s+/).map(Number)
    const result = reorderBidi(codePoints.map((cp) => String.fromCodePoint(cp)), direction)
    assert.equal(result.paragraphLevel, Number(paragraphField.trim()), line)
    assert.deepEqual([...result.levels], expectedLevels, line)
    assert.deepEqual([...result.visual], expectedVisual, line)
  }
})

const REPRESENTATIVES: ReadonlyMap<string, string> = new Map([
  ['L', 'a'],
  ['R', '\u05D0'],
  ['AL', '\u0627'],
  ['EN', '1'],
  ['ES', '+'],
  ['ET', '$'],
  ['AN', '\u0661'],
  ['CS', ','],
  ['NSM', '\u0301'],
  ['BN', '\u200D'],
  ['B', '\u2029'],
  ['S', '\t'],
  ['WS', ' '],
  ['ON', '&'],
  ['LRE', '\u202A'],
  ['LRO', '\u202D'],
  ['RLE', '\u202B'],
  ['RLO', '\u202E'],
  ['PDF', '\u202C'],
  ['LRI', '\u2066'],
  ['RLI', '\u2067'],
  ['FSI', '\u2068'],
  ['PDI', '\u2069'],
])

test('BidiTest subset: levels and visual order match for every selected paragraph level', () => {
  let expectedLevels: (number | null)[] = []
  let expectedVisual: number[] = []
  let cases = 0
  for (const line of fixture('bidi-conformance-classes.txt').trim().split('\n')) {
    if (line.startsWith('@Levels:')) {
      const rest = line.slice('@Levels:'.length).trim()
      expectedLevels = rest === '' ? [] : rest.split(/\s+/).map((value) => (value === 'x' ? null : Number(value)))
      continue
    }
    if (line.startsWith('@Reorder:')) {
      const rest = line.slice('@Reorder:'.length).trim()
      expectedVisual = rest === '' ? [] : rest.split(/\s+/).map(Number)
      continue
    }
    const [input, bitsetText] = line.split(';')
    assert.ok(input !== undefined && bitsetText !== undefined, line)
    const classes = input.trim().split(/\s+/).filter((value) => value !== '')
    const bitset = Number.parseInt(bitsetText.trim(), 16)
    const clusters = classes.map((cls) => {
      const representative = REPRESENTATIVES.get(cls)
      assert.ok(representative !== undefined, `unknown Bidi_Class ${cls}`)
      return representative
    })
    for (const [bit, direction] of [[1, 'auto'], [2, 'ltr'], [4, 'rtl']] as const) {
      if ((bitset & bit) === 0) continue
      cases++
      const result = reorderBidi(clusters, direction)
      assert.deepEqual([...result.levels], expectedLevels, `${line} bit ${bit}`)
      assert.deepEqual([...result.visual], expectedVisual, `${line} bit ${bit}`)
    }
  }
  assert.ok(cases > 500, 'class fixture should hold hundreds of cases')
})
