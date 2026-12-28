#!/usr/bin/env node
/**
 * Generates src/text/unicode-data.ts from the Unicode Character Database.
 *
 * This script is the only place in the repository allowed to fetch remote
 * data. Invariants:
 * - The generated table is a pure function of the pinned UCD files: the same
 *   Unicode version produces the same bytes, with no timestamps or ordering
 *   from the network.
 * - Fetched content is parsed as data only and is never executed.
 * - Every table is a sorted, merged, inclusive list of code point ranges.
 */

import {writeFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'

const UNICODE_VERSION = '18.0.0'
const BASE_URL = `https://www.unicode.org/Public/${UNICODE_VERSION}/ucd/`

const SOURCES = {
  eastAsianWidth: 'EastAsianWidth.txt',
  emojiData: 'emoji/emoji-data.txt',
  generalCategory: 'extracted/DerivedGeneralCategory.txt',
  derivedBidiClass: 'extracted/DerivedBidiClass.txt',
  bidiBrackets: 'BidiBrackets.txt',
  bidiMirroring: 'BidiMirroring.txt',
}

/** The 23 UAX #9 Bidi_Class short codes, in the order used for class indexes. */
const BIDI_CLASS_ORDER = [
  'L', 'R', 'AL', 'EN', 'ES', 'ET', 'AN', 'CS', 'NSM', 'BN', 'B', 'S', 'WS', 'ON',
  'LRE', 'LRO', 'RLE', 'RLO', 'PDF', 'LRI', 'RLI', 'FSI', 'PDI',
]

/** Long Bidi_Class property value names from DerivedBidiClass.txt to short codes. */
const BIDI_CLASS_LONG_NAMES = {
  Left_To_Right: 'L',
  Right_To_Left: 'R',
  Arabic_Letter: 'AL',
  European_Number: 'EN',
  European_Separator: 'ES',
  European_Terminator: 'ET',
  Arabic_Number: 'AN',
  Common_Separator: 'CS',
  Nonspacing_Mark: 'NSM',
  Boundary_Neutral: 'BN',
  Paragraph_Separator: 'B',
  Segment_Separator: 'S',
  White_Space: 'WS',
  Other_Neutral: 'ON',
  Left_To_Right_Embedding: 'LRE',
  Left_To_Right_Override: 'LRO',
  Right_To_Left_Embedding: 'RLE',
  Right_To_Left_Override: 'RLO',
  Pop_Directional_Format: 'PDF',
  Left_To_Right_Isolate: 'LRI',
  Right_To_Left_Isolate: 'RLI',
  First_Strong_Isolate: 'FSI',
  Pop_Directional_Isolate: 'PDI',
}

function bidiClassShortCode(value, source) {
  const long = BIDI_CLASS_LONG_NAMES[value]
  if (long !== undefined) return long
  if (BIDI_CLASS_ORDER.includes(value)) return value
  throw new Error(`${source}: unknown Bidi_Class value ${JSON.stringify(value)}`)
}

const OUTPUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'text', 'unicode-data.ts')

/** One parsed `range ; value` record from a UCD file. */
function parsePropertyFile(text, name) {
  const records = []
  const lines = text.split('\n')
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].split('#')[0].trim()
    if (line === '') continue
    const fields = line.split(';')
    if (fields.length < 2) {
      throw new Error(`${name}:${index + 1}: expected two fields, got ${JSON.stringify(line)}`)
    }
    const range = fields[0].trim()
    const value = fields[1].trim().replace(/\s+/g, ' ')
    const dots = range.indexOf('..')
    const start = Number.parseInt(dots === -1 ? range : range.slice(0, dots), 16)
    const end = Number.parseInt(dots === -1 ? range : range.slice(dots + 2), 16)
    if (!Number.isInteger(start) || !Number.isInteger(end) || start > end || end > 0x10ffff) {
      throw new Error(`${name}:${index + 1}: invalid code point range ${JSON.stringify(range)}`)
    }
    records.push({start, end, value})
  }
  return records
}

/** Sort and merge the selected records into inclusive ranges. */
function collectRanges(records, predicate) {
  const selected = records.filter(predicate).sort((a, b) => a.start - b.start)
  const merged = []
  for (const {start, end} of selected) {
    const last = merged[merged.length - 1]
    if (last !== undefined && start <= last[1] + 1) {
      if (end > last[1]) last[1] = end
    } else {
      merged.push([start, end])
    }
  }
  return merged
}

function formatCodePoint(codePoint) {
  return `0x${codePoint.toString(16).padStart(4, '0')}`
}

/** The `@missing` default records of DerivedBidiClass.txt, in file order. */
function parseMissingBidiClasses(text, name) {
  const records = []
  const lines = text.split('\n')
  for (let index = 0; index < lines.length; index++) {
    const match = /@missing:\s*([0-9A-Fa-f]+)(?:\.\.([0-9A-Fa-f]+))?;\s*([A-Za-z_]+)/.exec(lines[index])
    if (match === null) continue
    const start = Number.parseInt(match[1], 16)
    const end = match[2] === undefined ? start : Number.parseInt(match[2], 16)
    if (!Number.isInteger(start) || !Number.isInteger(end) || start > end || end > 0x10ffff) {
      throw new Error(`${name}:${index + 1}: invalid @missing range`)
    }
    records.push({start, end, value: bidiClassShortCode(match[3], name)})
  }
  if (records.length === 0) throw new Error(`${name}: no @missing records found`)
  return records
}

/**
 * Partition 0..0x10FFFF by Bidi_Class: explicit records win, otherwise the
 * last @missing record covering the code point wins. Adjacent ranges with
 * the same class merge, so the partition is the minimal range set.
 */
function bidiClassPartition(explicitText, name) {
  const explicit = parsePropertyFile(explicitText, name).map((record) => ({
    start: record.start,
    end: record.end,
    value: bidiClassShortCode(record.value, name),
  }))
  const missing = parseMissingBidiClasses(explicitText, name)
  const boundaries = new Set([0, 0x110000])
  for (const record of [...explicit, ...missing]) {
    boundaries.add(record.start)
    if (record.end + 1 <= 0x10ffff) boundaries.add(record.end + 1)
  }
  const sorted = [...boundaries].sort((a, b) => a - b)
  const partition = []
  for (let index = 0; index < sorted.length - 1; index++) {
    const start = sorted[index]
    const end = sorted[index + 1] - 1
    if (start > end) continue
    let value
    for (const record of missing) {
      if (start >= record.start && start <= record.end) value = record.value
    }
    for (const record of explicit) {
      if (start >= record.start && start <= record.end) {
        value = record.value
        break
      }
    }
    if (value === undefined) throw new Error(`${name}: no Bidi_Class for code point ${start}`)
    const classIndex = BIDI_CLASS_ORDER.indexOf(value)
    const last = partition[partition.length - 1]
    if (last !== undefined && last[2] === classIndex && last[1] + 1 === start) {
      last[1] = end
    } else {
      partition.push([start, end, classIndex])
    }
  }
  return partition
}

/** Canonical bracket pairs: the `o` records of BidiBrackets.txt, sorted by opening code point. */
function bidiBracketPairs(text, name) {
  const pairs = []
  const lines = text.split('\n')
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].split('#')[0].trim()
    if (line === '') continue
    const fields = line.split(';').map((field) => field.trim())
    if (fields.length !== 3) throw new Error(`${name}:${index + 1}: expected three fields`)
    const code = Number.parseInt(fields[0], 16)
    const paired = Number.parseInt(fields[1], 16)
    if (!Number.isInteger(code) || !Number.isInteger(paired) || code > 0x10ffff || paired > 0x10ffff) {
      throw new Error(`${name}:${index + 1}: invalid code point pair`)
    }
    if (fields[2] === 'o') pairs.push([code, paired])
    else if (fields[2] !== 'c') throw new Error(`${name}:${index + 1}: expected o or c`)
  }
  pairs.sort((a, b) => a[0] - b[0])
  return pairs
}

/** Bidi_Mirroring_Glyph pairs from BidiMirroring.txt, sorted by code point. */
function bidiMirroringPairs(text, name) {
  const pairs = []
  const lines = text.split('\n')
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].split('#')[0].trim()
    if (line === '') continue
    const fields = line.split(';').map((field) => field.trim())
    if (fields.length !== 2) throw new Error(`${name}:${index + 1}: expected two fields`)
    const code = Number.parseInt(fields[0], 16)
    const mirrored = Number.parseInt(fields[1], 16)
    if (!Number.isInteger(code) || !Number.isInteger(mirrored) || code > 0x10ffff || mirrored > 0x10ffff) {
      throw new Error(`${name}:${index + 1}: invalid code point pair`)
    }
    pairs.push([code, mirrored])
  }
  pairs.sort((a, b) => a[0] - b[0])
  return pairs
}

/** Render a flat `[start, end, ...]` list as wrapped TypeScript source. */
function formatFlatRanges(name, ranges) {
  const numbers = []
  for (const [start, end] of ranges) {
    numbers.push(formatCodePoint(start), formatCodePoint(end))
  }
  const lines = []
  let current = '  '
  for (const number of numbers) {
    const piece = `${number}, `
    if (current.length + piece.length > 100) {
      lines.push(current.trimEnd())
      current = '  '
    }
    current += piece
  }
  if (current.trim() !== '') lines.push(current.trimEnd())
  return `export const ${name}: readonly number[] = [\n${lines.join('\n')}\n]\n`
}

/** Render a flat `[start, end, classIndex, ...]` partition as wrapped TypeScript source. */
function formatBidiClassRanges(name, partition) {
  const pieces = []
  for (const [start, end, classIndex] of partition) {
    pieces.push(formatCodePoint(start), formatCodePoint(end), String(classIndex))
  }
  const lines = []
  let current = '  '
  for (const piece of pieces) {
    const text = `${piece}, `
    if (current.length + text.length > 100) {
      lines.push(current.trimEnd())
      current = '  '
    }
    current += text
  }
  if (current.trim() !== '') lines.push(current.trimEnd())
  return `export const ${name}: readonly number[] = [\n${lines.join('\n')}\n]\n`
}

/** Render a flat pair list (`[code, pair, ...]`) as wrapped TypeScript source. */
function formatFlatPairs(name, pairs) {
  const numbers = []
  for (const [code, pair] of pairs) {
    numbers.push(formatCodePoint(code), formatCodePoint(pair))
  }
  const lines = []
  let current = '  '
  for (const number of numbers) {
    const piece = `${number}, `
    if (current.length + piece.length > 100) {
      lines.push(current.trimEnd())
      current = '  '
    }
    current += piece
  }
  if (current.trim() !== '') lines.push(current.trimEnd())
  return `export const ${name}: readonly number[] = [\n${lines.join('\n')}\n]\n`
}

async function fetchText(relativePath) {
  const url = new URL(relativePath, BASE_URL).href
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`)
  }
  return response.text()
}

async function main() {
  const [eastAsianWidthText, emojiDataText, generalCategoryText, derivedBidiClassText, bidiBracketsText, bidiMirroringText] = await Promise.all([
    fetchText(SOURCES.eastAsianWidth),
    fetchText(SOURCES.emojiData),
    fetchText(SOURCES.generalCategory),
    fetchText(SOURCES.derivedBidiClass),
    fetchText(SOURCES.bidiBrackets),
    fetchText(SOURCES.bidiMirroring),
  ])

  const eastAsianWidth = parsePropertyFile(eastAsianWidthText, SOURCES.eastAsianWidth)
  const emojiData = parsePropertyFile(emojiDataText, SOURCES.emojiData)
  const generalCategory = parsePropertyFile(generalCategoryText, SOURCES.generalCategory)

  const wide = collectRanges(
    eastAsianWidth,
    (record) => record.value === 'W' || record.value === 'F',
  )
  const zeroWidth = collectRanges(generalCategory, (record) => {
    return (
      record.value === 'Mn' ||
      record.value === 'Mc' ||
      record.value === 'Me' ||
      record.value === 'Cf'
    )
  })
  const emoji = collectRanges(emojiData, (record) => record.value === 'Emoji')
  const emojiModifier = collectRanges(emojiData, (record) => record.value === 'Emoji_Modifier')
  const bidiPartition = bidiClassPartition(derivedBidiClassText, SOURCES.derivedBidiClass)
  const bracketPairs = bidiBracketPairs(bidiBracketsText, SOURCES.bidiBrackets)
  const mirroringPairs = bidiMirroringPairs(bidiMirroringText, SOURCES.bidiMirroring)

  const sourceList = Object.values(SOURCES)
    .map((path) => ` *   ${new URL(path, BASE_URL).href}`)
    .join('\n')

  const output = `/**
 * Unicode property tables for terminal cell width.
 *
 * Generated by scripts/generate-unicode.mjs. Do not edit by hand: change the
 * generator and regenerate.
 *
 * Unicode version: ${UNICODE_VERSION}
 * Sources:
${sourceList}
 *
 * Every table is a flat, sorted list of inclusive [start, end] code point
 * pairs (start0, end0, start1, end1, ...). Ranges never overlap and are
 * separated by at least one code point.
 *
 * - WIDE_RANGES: East_Asian_Width W or F.
 * - ZERO_WIDTH_RANGES: General_Category Mn, Mc, Me or Cf.
 * - EMOJI_RANGES: Emoji property (emoji-capable base code points).
 * - EMOJI_MODIFIER_RANGES: Emoji_Modifier property (skin tone modifiers).
 * - BIDI_CLASS_NAMES: the 23 UAX #9 Bidi_Class short codes; the index of a
 *   name in this list is its class index in BIDI_CLASS_RANGES.
 * - BIDI_CLASS_RANGES: a partition of 0..0x10FFFF by Bidi_Class as flat
 *   [start, end, classIndex] triples. Explicit DerivedBidiClass records win
 *   over the file's @missing defaults; adjacent ranges of one class merge.
 * - BIDI_BRACKET_PAIRS: canonical bracket pairs as flat [open, close] pairs
 *   from the open records of BidiBrackets.txt, sorted by opening code point.
 * - BIDI_MIRRORING: Bidi_Mirroring_Glyph pairs as flat [code, mirrored]
 *   pairs from BidiMirroring.txt, sorted by code point.
 */

${formatFlatRanges('WIDE_RANGES', wide)}
${formatFlatRanges('ZERO_WIDTH_RANGES', zeroWidth)}
${formatFlatRanges('EMOJI_RANGES', emoji)}
${formatFlatRanges('EMOJI_MODIFIER_RANGES', emojiModifier)}
export const BIDI_CLASS_NAMES: readonly string[] = [
  ${BIDI_CLASS_ORDER.map((name) => `'${name}'`).join(', ')},
]
${formatBidiClassRanges('BIDI_CLASS_RANGES', bidiPartition)}${formatFlatPairs('BIDI_BRACKET_PAIRS', bracketPairs)}${formatFlatPairs('BIDI_MIRRORING', mirroringPairs)}`

  writeFileSync(OUTPUT, output, 'utf8')
  process.stdout.write(`Wrote ${OUTPUT} from Unicode ${UNICODE_VERSION}\n`)
}

await main()
