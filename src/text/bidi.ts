/**
 * The Unicode Bidirectional Algorithm (UAX #9) for a single paragraph.
 *
 * Invariants:
 * - The algorithm runs through rule L2; mirroring (L4) is reported as data
 *   (`mirrored` indices) instead of being applied to the text.
 * - Characters removed by X9 (explicit embeddings, overrides, PDF and BN)
 *   keep no level and never appear in the visual order.
 * - All working state lives in the items created for one call; the module
 *   holds only the generated read-only Unicode tables.
 */

import {BIDI_BRACKET_PAIRS, BIDI_CLASS_NAMES, BIDI_CLASS_RANGES, BIDI_MIRRORING} from './unicode-data.ts'

/** The 23 UAX #9 Bidi_Class short codes. */
export type BidiClass =
  | 'L' | 'R' | 'AL' | 'EN' | 'ES' | 'ET' | 'AN' | 'CS' | 'NSM' | 'BN' | 'B' | 'S' | 'WS' | 'ON'
  | 'LRE' | 'LRO' | 'RLE' | 'RLO' | 'PDF' | 'LRI' | 'RLI' | 'FSI' | 'PDI'

/** How the paragraph embedding level is chosen. */
export type BidiDirection = 'auto' | 'ltr' | 'rtl'

/**
 * The result of reordering one line of clusters.
 *
 * `levels[i]` is the resolved level of input cluster `i` after L1, or null
 * when X9 removed it. `visual` lists the kept input indices in display
 * order. `mirrored` holds the kept input indices whose base character has a
 * Bidi_Mirroring_Glyph and whose resolved level is odd (L4).
 */
export type BidiResult = {
  readonly paragraphLevel: 0 | 1
  readonly levels: readonly (number | null)[]
  readonly visual: readonly number[]
  readonly mirrored: ReadonlySet<number>
}

/** One input unit flowing through the algorithm; `class` is rewritten by the W and N rules. */
type BidiItem = {
  readonly index: number
  readonly originalClass: BidiClass
  class: BidiClass
  level: number
  embeddingLevel: number
  removed: boolean
  readonly codePoint: number | undefined
}

/** An entry of the directional embedding stack built by X1–X8. */
type EmbeddingEntry = {
  readonly level: number
  readonly override: 'neutral' | 'L' | 'R'
  readonly isolate: boolean
}

function classFromIndex(classIndex: number): BidiClass {
  switch (classIndex) {
    case 0: return 'L'
    case 1: return 'R'
    case 2: return 'AL'
    case 3: return 'EN'
    case 4: return 'ES'
    case 5: return 'ET'
    case 6: return 'AN'
    case 7: return 'CS'
    case 8: return 'NSM'
    case 9: return 'BN'
    case 10: return 'B'
    case 11: return 'S'
    case 12: return 'WS'
    case 13: return 'ON'
    case 14: return 'LRE'
    case 15: return 'LRO'
    case 16: return 'RLE'
    case 17: return 'RLO'
    case 18: return 'PDF'
    case 19: return 'LRI'
    case 20: return 'RLI'
    case 21: return 'FSI'
    case 22: return 'PDI'
    default: throw new Error(`bidi: class index ${classIndex} out of range`)
  }
}

/** The Bidi_Class of a code point, from the generated partition of the codespace. */
function bidiClassOfCodePoint(codePoint: number): BidiClass {
  let low = 0
  let high = BIDI_CLASS_RANGES.length / 3 - 1
  while (low <= high) {
    const mid = (low + high) >>> 1
    const start = BIDI_CLASS_RANGES[mid * 3] ?? 0
    const end = BIDI_CLASS_RANGES[mid * 3 + 1] ?? -1
    const classIndex = BIDI_CLASS_RANGES[mid * 3 + 2] ?? 0
    if (codePoint < start) {
      high = mid - 1
    } else if (codePoint > end) {
      low = mid + 1
    } else {
      return classFromIndex(classIndex)
    }
  }
  throw new Error(`bidi: no Bidi_Class range covers code point ${codePoint}`)
}

/**
 * BD16 matches canonically equivalent brackets: U+2329/U+232A (the CJK
 * angle brackets) are the deprecated canonically equivalent forms of
 * U+3008/U+3009, so both spellings map onto the same bracket identity.
 */
function canonicalBracketCodePoint(codePoint: number): number {
  if (codePoint === 0x2329) return 0x3008
  if (codePoint === 0x232a) return 0x3009
  return codePoint
}

/** The paired bracket of a code point, when the code point is a canonical bracket. */
function bracketPairOf(rawCodePoint: number): {readonly paired: number; readonly open: boolean} | undefined {
  const codePoint = canonicalBracketCodePoint(rawCodePoint)
  for (let offset = 0; offset < BIDI_BRACKET_PAIRS.length; offset += 2) {
    const open = BIDI_BRACKET_PAIRS[offset]
    const close = BIDI_BRACKET_PAIRS[offset + 1]
    if (open === undefined || close === undefined) continue
    if (codePoint === open) return {paired: close, open: true}
    if (codePoint === close) return {paired: open, open: false}
  }
  return undefined
}

/** The Bidi_Mirroring_Glyph of a code point, when one exists. */
function mirroringGlyphOf(codePoint: number): number | undefined {
  let low = 0
  let high = BIDI_MIRRORING.length / 2 - 1
  while (low <= high) {
    const mid = (low + high) >>> 1
    const code = BIDI_MIRRORING[mid * 2] ?? 0
    const mirrored = BIDI_MIRRORING[mid * 2 + 1]
    if (codePoint < code) {
      high = mid - 1
    } else if (codePoint > code) {
      low = mid + 1
    } else {
      return mirrored
    }
  }
  return undefined
}

/**
 * `cluster` with its base character replaced by the mirroring glyph, when a
 * Bidi_Mirroring_Glyph exists for the base character; otherwise unchanged.
 * The rest of the cluster (combining marks, ZWJ sequences) rides along.
 */
export function mirrorCluster(cluster: string): string {
  const base = cluster.codePointAt(0)
  if (base === undefined) return cluster
  const mirrored = mirroringGlyphOf(base)
  if (mirrored === undefined) return cluster
  return String.fromCodePoint(mirrored) + cluster.slice(String.fromCodePoint(base).length)
}

/** The smallest level greater than `level` with the given parity (0 even, 1 odd). */
function leastGreaterLevel(level: number, parity: 0 | 1): number {
  const next = level + 1
  return next % 2 === parity ? next : next + 1
}

function isIsolateInitiator(cls: BidiClass): boolean {
  return cls === 'LRI' || cls === 'RLI' || cls === 'FSI'
}

/**
 * Narrow a lookup whose absence would violate an algorithm invariant.
 * The indexing rules run with `noUncheckedIndexedAccess`, so every place
 * the algorithm walks a table it constructed itself states the invariant
 * here instead of inventing a fallback value.
 */
function required<T>(value: T | undefined, message: string): T {
  if (value === undefined) throw new Error(`bidi: ${message}`)
  return value
}

function isStrongForBrackets(cls: BidiClass): boolean {
  return cls === 'L' || cls === 'R' || cls === 'EN' || cls === 'AN'
}

/** N0 and N1 count L as L and R, EN and AN as R. */
function strongDirection(cls: BidiClass): 'L' | 'R' {
  return cls === 'L' ? 'L' : 'R'
}

function directionOfLevel(level: number): 'L' | 'R' {
  return level % 2 === 1 ? 'R' : 'L'
}

/**
 * P2/P3 scan: the first strong type (L, R or AL) at or after `start`,
 * skipping the contents of nested isolates. In paragraph mode an unmatched
 * PDI is skipped and the scan runs to the end; in isolate mode the matching
 * PDI ends the scan. Returns the strong direction, or undefined.
 */
function scanFirstStrong(
  classes: readonly BidiClass[],
  start: number,
  mode: 'paragraph' | 'isolate',
): 'L' | 'R' | undefined {
  let nesting = 0
  for (let index = start; index < classes.length; index++) {
    const cls = classes[index]
    if (cls === undefined) continue
    if (isIsolateInitiator(cls)) {
      nesting++
      continue
    }
    if (cls === 'PDI') {
      if (nesting > 0) {
        nesting--
        continue
      }
      if (mode === 'isolate') return undefined
      continue
    }
    if (nesting > 0) continue
    if (cls === 'L') return 'L'
    if (cls === 'R' || cls === 'AL') return 'R'
  }
  return undefined
}

function paragraphLevelFor(classes: readonly BidiClass[], direction: BidiDirection): 0 | 1 {
  if (direction === 'ltr') return 0
  if (direction === 'rtl') return 1
  return scanFirstStrong(classes, 0, 'paragraph') === 'R' ? 1 : 0
}

/**
 * X1–X8: assign embedding levels and apply directional overrides. Mutates
 * the working types of `items` (override replacement) and fills in levels,
 * removal flags and isolate matches. Returns the matches by initiator index.
 */
function runExplicitPhase(items: BidiItem[], paragraphLevel: 0 | 1): ReadonlyMap<number, number> {
  const classes = items.map((item) => item.originalClass)
  const stack: EmbeddingEntry[] = [{level: paragraphLevel, override: 'neutral', isolate: false}]
  let overflowIsolateCount = 0
  let overflowEmbeddingCount = 0
  let validIsolateCount = 0
  const frames: {readonly index: number; readonly overflow: boolean}[] = []
  const matches = new Map<number, number>()

  const top = (): EmbeddingEntry => {
    const entry = stack[stack.length - 1]
    if (entry === undefined) throw new Error('bidi: embedding stack underflow')
    return entry
  }

  for (const item of items) {
    const cls = item.originalClass
    switch (cls) {
      case 'RLE':
      case 'LRE':
      case 'RLO':
      case 'LRO': {
        item.removed = true
        item.embeddingLevel = top().level
        const parity: 0 | 1 = cls === 'RLE' || cls === 'RLO' ? 1 : 0
        const override: EmbeddingEntry['override'] = cls === 'RLO' ? 'R' : cls === 'LRO' ? 'L' : 'neutral'
        const newLevel = leastGreaterLevel(top().level, parity)
        if (newLevel <= 125 && overflowIsolateCount === 0 && overflowEmbeddingCount === 0) {
          item.level = newLevel
          stack.push({level: newLevel, override, isolate: false})
        } else {
          item.level = top().level
          if (overflowIsolateCount === 0) overflowEmbeddingCount++
        }
        break
      }
      case 'PDF': {
        item.removed = true
        item.level = top().level
        item.embeddingLevel = top().level
        if (overflowIsolateCount > 0) {
          // An embedding terminator inside an overflowing isolate does nothing.
        } else if (overflowEmbeddingCount > 0) {
          overflowEmbeddingCount--
        } else if (stack.length > 1 && !top().isolate) {
          stack.pop()
        }
        break
      }
      case 'RLI':
      case 'LRI':
      case 'FSI': {
        item.level = top().level
        item.embeddingLevel = item.level
        // X5a/X5b/X5c: an override resets the initiator's type like any
        // other character, while its isolate scope still gets a neutral
        // override and the raised level.
        const initiatorOverride = top().override
        if (initiatorOverride !== 'neutral') item.class = initiatorOverride
        let rtl: boolean
        if (cls === 'RLI') {
          rtl = true
        } else if (cls === 'LRI') {
          rtl = false
        } else {
          rtl = scanFirstStrong(classes, item.index + 1, 'isolate') === 'R'
        }
        const newLevel = leastGreaterLevel(top().level, rtl ? 1 : 0)
        if (newLevel <= 125 && overflowIsolateCount === 0 && overflowEmbeddingCount === 0) {
          stack.push({level: newLevel, override: 'neutral', isolate: true})
          validIsolateCount++
          frames.push({index: item.index, overflow: false})
        } else {
          overflowIsolateCount++
          frames.push({index: item.index, overflow: true})
        }
        break
      }
      case 'PDI': {
        const frame = frames.pop()
        if (frame === undefined) {
          item.level = top().level
        } else {
          matches.set(frame.index, item.index)
          if (frame.overflow) {
            overflowIsolateCount--
            item.level = top().level
          } else {
            validIsolateCount--
            let poppedIsolate = false
            while (stack.length > 1 && !poppedIsolate) {
              const entry = stack.pop()
              if (entry === undefined) break
              poppedIsolate = entry.isolate
            }
            if (!poppedIsolate) throw new Error(`bidi: PDI at ${item.index} has no isolate stack entry`)
            overflowEmbeddingCount = 0
            item.level = top().level
          }
        }
        item.embeddingLevel = item.level
        // X6a: the PDI takes the override status of the scope it returns to.
        const pdiOverride = top().override
        if (pdiOverride !== 'neutral') item.class = pdiOverride
        break
      }
      case 'B': {
        // X8: a paragraph separator terminates every embedding and override.
        item.level = paragraphLevel
        item.embeddingLevel = paragraphLevel
        stack.length = 1
        overflowIsolateCount = 0
        overflowEmbeddingCount = 0
        validIsolateCount = 0
        frames.length = 0
        break
      }
      case 'BN': {
        item.removed = true
        item.level = top().level
        item.embeddingLevel = item.level
        break
      }
      default: {
        item.level = top().level
        item.embeddingLevel = item.level
        const override = top().override
        if (override !== 'neutral') item.class = override
        break
      }
    }
  }
  return matches
}

/**
 * BD7: split the kept items (X9 removals already deleted) into level runs:
 * maximal stretches of consecutive kept items at one embedding level.
 */
function levelRuns(kept: readonly BidiItem[]): BidiItem[][] {
  const runs: BidiItem[][] = []
  for (const item of kept) {
    const current = runs[runs.length - 1]
    const last = current?.[current.length - 1]
    if (current !== undefined && last !== undefined && last.level === item.level) {
      current.push(item)
    } else {
      runs.push([item])
    }
  }
  return runs
}

/**
 * BD13: chain level runs through matched isolate initiator/PDI pairs.
 * The first run of a chain ends at an isolate initiator whose PDI starts
 * another run, and that run continues the chain.
 */
function isolatingRunSequences(
  runs: readonly BidiItem[][],
  matches: ReadonlyMap<number, number>,
): BidiItem[][] {
  const runStartingAt = new Map<number, number>()
  for (let index = 0; index < runs.length; index++) {
    const first = runs[index]?.[0]
    if (first !== undefined) runStartingAt.set(first.index, index)
  }
  const hasPredecessor = new Set<number>()
  const nextRun = new Map<number, number>()
  for (let index = 0; index < runs.length; index++) {
    const run = runs[index]
    if (run === undefined) continue
    const last = run[run.length - 1]
    if (last === undefined || !isIsolateInitiator(last.originalClass)) continue
    const pdi = matches.get(last.index)
    if (pdi === undefined) continue
    const successor = runStartingAt.get(pdi)
    if (successor === undefined) continue
    nextRun.set(index, successor)
    hasPredecessor.add(successor)
  }
  const sequences: BidiItem[][] = []
  for (let index = 0; index < runs.length; index++) {
    if (hasPredecessor.has(index)) continue
    const sequence: BidiItem[] = []
    let cursor: number | undefined = index
    while (cursor !== undefined) {
      const run = runs[cursor]
      if (run === undefined) break
      for (const item of run) sequence.push(item)
      cursor = nextRun.get(cursor)
    }
    if (sequence.length > 0) sequences.push(sequence)
  }
  return sequences
}

/** W1: a nonspacing mark takes the type of the preceding item, or ON after an isolate initiator or PDI, or sos at the sequence start. */
function applyW1(run: BidiItem[], sosType: 'L' | 'R'): void {
  for (let index = 0; index < run.length; index++) {
    const item = run[index]
    const previous = index > 0 ? run[index - 1] : undefined
    if (item === undefined || item.class !== 'NSM') continue
    if (previous === undefined) {
      item.class = sosType
    } else if (isIsolateInitiator(previous.class) || previous.class === 'PDI') {
      item.class = 'ON'
    } else {
      item.class = previous.class
    }
  }
}

/**
 * The nearest strong type (L, R, AL) before `before` in the sequence, or
 * `sosType` when none precedes it. W2 and W7 both search the types as they
 * stand at that point of the pipeline.
 */
function precedingStrong(
  sequence: readonly BidiItem[],
  before: number,
  sosType: 'L' | 'R',
): 'L' | 'R' | 'AL' {
  for (let index = before - 1; index >= 0; index--) {
    const item = sequence[index]
    if (item === undefined) continue
    if (item.class === 'L' || item.class === 'R' || item.class === 'AL') return item.class
  }
  return sosType
}

/** W2: a European number preceded by an Arabic letter becomes an Arabic number. */
function applyW2(sequence: BidiItem[], sosType: 'L' | 'R'): void {
  for (let index = 0; index < sequence.length; index++) {
    const item = sequence[index]
    if (item === undefined || item.class !== 'EN') continue
    if (precedingStrong(sequence, index, sosType) === 'AL') item.class = 'AN'
  }
}

/** W3: Arabic letters become right-to-left strong types. */
function applyW3(sequence: readonly BidiItem[]): void {
  for (const item of sequence) {
    if (item.class === 'AL') item.class = 'R'
  }
}

/** W4: a single separator between two numbers of one kind takes that kind. */
function applyW4(sequence: readonly BidiItem[]): void {
  for (let index = 1; index + 1 < sequence.length; index++) {
    const item = required(sequence[index], 'W4 item')
    const previous = required(sequence[index - 1], 'W4 preceding item').class
    const following = required(sequence[index + 1], 'W4 following item').class
    if (item.class === 'ES' && previous === 'EN' && following === 'EN') {
      item.class = 'EN'
    } else if (item.class === 'CS' && (previous === 'EN' || previous === 'AN') && following === previous) {
      item.class = previous
    }
  }
}

/** W5: a run of European terminators next to a European number takes EN. */
function applyW5(sequence: readonly BidiItem[]): void {
  let index = 0
  while (index < sequence.length) {
    if (required(sequence[index], 'W5 item').class !== 'ET') {
      index++
      continue
    }
    let end = index
    while (end + 1 < sequence.length && required(sequence[end + 1], 'W5 item').class === 'ET') end++
    const before = index > 0 ? required(sequence[index - 1], 'W5 preceding item').class : undefined
    const after = end + 1 < sequence.length ? required(sequence[end + 1], 'W5 following item').class : undefined
    if (before === 'EN' || after === 'EN') {
      for (let offset = index; offset <= end; offset++) required(sequence[offset], 'W5 terminator').class = 'EN'
    }
    index = end + 1
  }
}

/** W6: every remaining separator and terminator becomes a neutral. */
function applyW6(sequence: readonly BidiItem[]): void {
  for (const item of sequence) {
    if (item.class === 'ES' || item.class === 'ET' || item.class === 'CS') item.class = 'ON'
  }
}

/** W7: European numbers preceded by L become L. */
function applyW7(sequence: BidiItem[], sosType: 'L' | 'R'): void {
  for (let index = 0; index < sequence.length; index++) {
    const item = sequence[index]
    if (item === undefined || item.class !== 'EN') continue
    if (precedingStrong(sequence, index, sosType) === 'L') item.class = 'L'
  }
}

/**
 * The W rules W1–W7 in order. W2 runs once, before W3: only AL triggers it,
 * and W3 turns AL into R afterwards, so a later pass would have no AL left.
 */
function applyWeakRules(sequence: BidiItem[], sosType: 'L' | 'R'): void {
  applyW1(sequence, sosType)
  applyW2(sequence, sosType)
  applyW3(sequence)
  applyW4(sequence)
  applyW5(sequence)
  applyW6(sequence)
  applyW7(sequence, sosType)
}

/**
 * BD16: match canonical bracket pairs in the sequence. A closing bracket
 * matches the nearest unpopped opener of its pair; a stack of at most 63
 * openers is tracked, and a 64th opener stops matching for the sequence.
 */
function matchBracketPairs(sequence: readonly BidiItem[]): {readonly opening: number; readonly closing: number}[] {
  const stack: {readonly position: number; readonly closingCodePoint: number}[] = []
  const pairs: {readonly opening: number; readonly closing: number}[] = []
  for (let position = 0; position < sequence.length; position++) {
    const item = required(sequence[position], 'N0 item')
    if (item.codePoint === undefined || item.class !== 'ON') continue
    const bracket = bracketPairOf(item.codePoint)
    if (bracket === undefined) continue
    if (bracket.open) {
      if (stack.length >= 63) break
      stack.push({position, closingCodePoint: bracket.paired})
      continue
    }
    let match = -1
    for (let candidate = stack.length - 1; candidate >= 0; candidate--) {
      if (required(stack[candidate], 'N0 stack entry').closingCodePoint === canonicalBracketCodePoint(item.codePoint)) {
        match = candidate
        break
      }
    }
    if (match < 0) continue
    const opening = required(stack[match], 'N0 matched opener')
    stack.length = match
    pairs.push({opening: opening.position, closing: position})
  }
  return pairs
}

/**
 * N0: resolve the matched bracket pairs in the order of their opening
 * brackets. EN and AN count as R when reading strong types here. A pair
 * whose enclosed text holds a strong type matching the embedding
 * direction takes that direction; a pair whose enclosed text holds only
 * the opposite direction takes it when the strong type before the opener
 * also has it, and the embedding direction otherwise; a pair with no
 * strong type inside is left to N1/N2. The brackets that take a direction
 * pass it on to the nonspacing marks that took their type in W1.
 */
function applyN0(sequence: BidiItem[], sosType: 'L' | 'R'): void {
  const pairs = matchBracketPairs(sequence)
  pairs.sort((left, right) => left.opening - right.opening)
  const setBracket = (position: number, direction: 'L' | 'R'): void => {
    const bracket = sequence[position]
    if (bracket === undefined || bracket.class !== 'ON') return
    bracket.class = direction
    for (let next = position + 1; next < sequence.length; next++) {
      const mark = sequence[next]
      if (mark === undefined || mark.originalClass !== 'NSM' || mark.class !== 'ON') break
      mark.class = direction
    }
  }
  for (const pair of pairs) {
    const embeddingLevel = required(sequence[pair.opening], 'N0 opener').embeddingLevel
    const embeddingDirection = directionOfLevel(embeddingLevel)
    const oppositeDirection: 'L' | 'R' = embeddingDirection === 'L' ? 'R' : 'L'
    let hasEmbedding = false
    let hasOpposite = false
    for (let position = pair.opening + 1; position < pair.closing; position++) {
      const item = required(sequence[position], 'N0 inside item')
      if (!isStrongForBrackets(item.class)) continue
      if (strongDirection(item.class) === embeddingDirection) hasEmbedding = true
      else hasOpposite = true
    }
    if (!hasEmbedding && !hasOpposite) continue
    let direction: 'L' | 'R'
    if (hasEmbedding) {
      direction = embeddingDirection
    } else {
      let preceding: 'L' | 'R' = sosType
      for (let position = pair.opening - 1; position >= 0; position--) {
        const item = required(sequence[position], 'N0 preceding item')
        if (isStrongForBrackets(item.class)) {
          preceding = strongDirection(item.class)
          break
        }
      }
      direction = preceding === oppositeDirection ? oppositeDirection : embeddingDirection
    }
    setBracket(pair.opening, direction)
    setBracket(pair.closing, direction)
  }
}

function isNeutralForN(cls: BidiClass): boolean {
  return (
    cls === 'ON' || cls === 'WS' || cls === 'B' || cls === 'S' ||
    cls === 'LRI' || cls === 'RLI' || cls === 'FSI' || cls === 'PDI'
  )
}

/** N1: a neutral run takes the direction of the surrounding strong types when they agree. */
function applyN1(sequence: BidiItem[], sosType: 'L' | 'R', eosType: 'L' | 'R'): void {
  let index = 0
  while (index < sequence.length) {
    const item = required(sequence[index], 'N1 item')
    if (!isNeutralForN(item.class)) {
      index++
      continue
    }
    let end = index
    while (end + 1 < sequence.length && isNeutralForN(required(sequence[end + 1], 'N1 following item').class)) end++
    const previousItem = index > 0 ? sequence[index - 1] : undefined
    const followingItem = end + 1 < sequence.length ? sequence[end + 1] : undefined
    const previous: 'L' | 'R' =
      previousItem !== undefined && isStrongForBrackets(previousItem.class)
        ? strongDirection(previousItem.class)
        : sosType
    const following: 'L' | 'R' =
      followingItem !== undefined && isStrongForBrackets(followingItem.class)
        ? strongDirection(followingItem.class)
        : eosType
    if (previous === following) {
      for (let offset = index; offset <= end; offset++) required(sequence[offset], 'N1 neutral').class = previous
    }
    index = end + 1
  }
}

/** N2: every remaining neutral takes the embedding direction of its sequence. */
function applyN2(sequence: BidiItem[], embeddingDirection: 'L' | 'R'): void {
  for (const item of sequence) {
    if (isNeutralForN(item.class)) item.class = embeddingDirection
  }
}

/** I1–I2: raise strong and number types one step toward their direction (I1 for even levels, I2 for odd). */
function applyImplicitLevels(sequence: readonly BidiItem[]): void {
  for (const item of sequence) {
    if (item.level % 2 === 0) {
      if (item.class === 'R') item.level += 1
      else if (item.class === 'AN' || item.class === 'EN') item.level += 2
    } else {
      if (item.class === 'L' || item.class === 'EN') item.level += 1
      else if (item.class === 'AN') item.level += 1
    }
  }
}

/**
 * X10: apply the W, N and I rules to one isolating run sequence. sos/eos
 * are fixed for the whole sequence from its first and last character: the
 * max of the sequence's embedding level and the level of the nearest kept
 * character before/after the sequence in the paragraph, or the paragraph
 * level when there is none. A character at a level run boundary inside
 * the sequence does not reset sos/eos; the sequence is processed as one
 * string in logical order.
 */
function processSequence(
  sequence: BidiItem[],
  kept: readonly BidiItem[],
  keptPositions: ReadonlyMap<number, number>,
  paragraphLevel: 0 | 1,
): void {
  const first = sequence[0]
  const last = sequence[sequence.length - 1]
  if (first === undefined || last === undefined) return
  const firstPosition = required(keptPositions.get(first.index), 'first kept position')
  const lastPosition = required(keptPositions.get(last.index), 'last kept position')
  const preceding = firstPosition > 0 ? kept[firstPosition - 1] : undefined
  // X10: an unmatched isolate initiator at the end of the sequence has no
  // following character; the paragraph level stands in for it.
  const following =
    !isIsolateInitiator(last.originalClass) && lastPosition + 1 < kept.length ? kept[lastPosition + 1] : undefined
  const sosLevel = Math.max(first.embeddingLevel, preceding?.embeddingLevel ?? paragraphLevel)
  const eosLevel = Math.max(last.embeddingLevel, following?.embeddingLevel ?? paragraphLevel)
  const sosType = directionOfLevel(sosLevel)
  const eosType = directionOfLevel(eosLevel)
  applyWeakRules(sequence, sosType)
  applyN0(sequence, sosType)
  const embeddingDirection = directionOfLevel(first.embeddingLevel)
  applyN1(sequence, sosType, eosType)
  applyN2(sequence, embeddingDirection)
  applyImplicitLevels(sequence)
}

/** L1, for a single line: separators, preceding whitespace and the trailing run reset to the paragraph level. */
function applyLineReset(kept: readonly BidiItem[], paragraphLevel: 0 | 1): void {
  for (const item of kept) {
    if (item.originalClass === 'B' || item.originalClass === 'S') item.level = paragraphLevel
  }
  for (let index = 0; index < kept.length; index++) {
    const item = kept[index]
    if (item === undefined || (item.originalClass !== 'B' && item.originalClass !== 'S')) continue
    for (let before = index - 1; before >= 0; before--) {
      const preceding = kept[before]
      if (preceding === undefined) break
      const cls = preceding.originalClass
      if (cls !== 'WS' && !isIsolateInitiator(cls) && cls !== 'PDI') break
      preceding.level = paragraphLevel
    }
  }
  for (let index = kept.length - 1; index >= 0; index--) {
    const item = kept[index]
    if (item === undefined) break
    const cls = item.originalClass
    if (cls !== 'WS' && cls !== 'B' && cls !== 'S' && !isIsolateInitiator(cls) && cls !== 'PDI') break
    item.level = paragraphLevel
  }
}

/** L2: reverse contiguous runs from the highest level down to the lowest odd level. */
function visualOrder(kept: readonly BidiItem[]): number[] {
  const visual = kept.map((item) => item.index)
  if (visual.length === 0) return visual
  let highest = 0
  let lowestOdd: number | undefined
  for (const item of kept) {
    if (item.level > highest) highest = item.level
    if (item.level % 2 === 1 && (lowestOdd === undefined || item.level < lowestOdd)) lowestOdd = item.level
  }
  if (lowestOdd === undefined) return visual
  const levelOf = new Map<number, number>(kept.map((item) => [item.index, item.level]))
  for (let level = highest; level >= lowestOdd; level--) {
    let start = 0
    while (start < visual.length) {
      const first = visual[start]
      if (first === undefined || (levelOf.get(first) ?? 0) < level) {
        start++
        continue
      }
      let end = start
      while (end + 1 < visual.length) {
        const next = visual[end + 1]
        if (next === undefined || (levelOf.get(next) ?? 0) < level) break
        end++
      }
      const reversed = visual.slice(start, end + 1).reverse()
      for (let offset = 0; offset < reversed.length; offset++) {
        const value = reversed[offset]
        if (value !== undefined) visual[start + offset] = value
      }
      start = end + 1
    }
  }
  return visual
}

function resolveItems(
  items: BidiItem[],
  paragraphLevel: 0 | 1,
): {readonly levels: readonly (number | null)[]; readonly visual: readonly number[]} {
  const matches = runExplicitPhase(items, paragraphLevel)
  const kept = items.filter((item) => !item.removed)
  const keptPositions = new Map<number, number>(kept.map((item, position) => [item.index, position]))
  const runs = levelRuns(kept)
  for (const sequence of isolatingRunSequences(runs, matches)) {
    processSequence(sequence, kept, keptPositions, paragraphLevel)
  }
  applyLineReset(kept, paragraphLevel)
  const levels: (number | null)[] = items.map((item) => (item.removed ? null : item.level))
  return {levels, visual: visualOrder(kept)}
}

/**
 * Resolve Bidi_Class values at a fixed paragraph level. This is the
 * algorithm core behind `reorderBidi`, exposed for property-based
 * conformance tests: without code points there are no bracket pairs, so
 * N0 cannot fire. `paragraphLevel` 0 is left-to-right, 1 is right-to-left.
 */
export function resolveBidiClasses(
  classes: readonly BidiClass[],
  paragraphLevel: 0 | 1,
): {readonly levels: readonly (number | null)[]; readonly visual: readonly number[]} {
  const items: BidiItem[] = classes.map((cls, index) => ({
    index,
    originalClass: cls,
    class: cls,
    level: 0,
    embeddingLevel: 0,
    removed: false,
    codePoint: undefined,
  }))
  return resolveItems(items, paragraphLevel)
}

/**
 * Reorder display clusters (in logical order) into visual order for one
 * paragraph. A cluster's Bidi_Class and bracket identity come from its
 * first code point; combining sequences therefore follow their base.
 */
export function reorderBidi(
  clusters: readonly string[],
  direction: BidiDirection = 'auto',
): BidiResult {
  const items: BidiItem[] = clusters.map((cluster, index) => {
    const codePoint = cluster.codePointAt(0)
    const cls: BidiClass = codePoint === undefined ? 'L' : bidiClassOfCodePoint(codePoint)
    return {
      index,
      originalClass: cls,
      class: cls,
      level: 0,
      embeddingLevel: 0,
      removed: false,
      codePoint,
    }
  })
  const paragraphLevel = paragraphLevelFor(items.map((item) => item.originalClass), direction)
  const {levels, visual} = resolveItems(items, paragraphLevel)
  const mirrored = new Set<number>()
  for (const item of items) {
    if (item.removed || item.codePoint === undefined) continue
    const level = levels[item.index]
    if (level !== null && level !== undefined && level % 2 === 1 && mirroringGlyphOf(item.codePoint) !== undefined) {
      mirrored.add(item.index)
    }
  }
  return {paragraphLevel, levels, visual, mirrored}
}

// The generated names must agree with the index switch above, so the
// partition encoding and the short codes cannot drift apart silently.
for (let index = 0; index < BIDI_CLASS_NAMES.length; index++) {
  if (BIDI_CLASS_NAMES[index] !== classFromIndex(index)) {
    throw new Error(`bidi: generated class name ${index} disagrees with the class table`)
  }
}
