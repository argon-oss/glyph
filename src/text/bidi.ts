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

/** The paired bracket of a code point, when the code point is a canonical bracket. */
function bracketPairOf(codePoint: number): {readonly paired: number; readonly open: boolean} | undefined {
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

function isStrongForNumbers(cls: BidiClass): boolean {
  return cls === 'L' || cls === 'R' || cls === 'AL'
}

function isStrongForBrackets(cls: BidiClass): boolean {
  return cls === 'L' || cls === 'R' || cls === 'EN' || cls === 'AN'
}

function directionOf(cls: BidiClass): 'L' | 'R' {
  return cls === 'L' || cls === 'EN' ? 'L' : 'R'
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
        break
      }
      case 'BN': {
        item.removed = true
        item.level = top().level
        break
      }
      default: {
        item.level = top().level
        const override = top().override
        if (override !== 'neutral') item.class = override
        break
      }
    }
  }
  return matches
}

/**
 * X10: group the kept items into isolating run sequences. An item belongs to
 * the sequence of its innermost enclosing isolate initiator (the initiator
 * and its matching PDI belong to the enclosing sequence), or to the
 * paragraph sequence when there is none.
 */
function isolatingRunSequences(
  kept: readonly BidiItem[],
  matches: ReadonlyMap<number, number>,
): {readonly sequence: BidiItem[]; readonly initiator: number}[] {
  const sequences = new Map<number, BidiItem[]>()
  const stack: {readonly initiator: number; readonly pdi: number | undefined}[] = []
  const sequenceOf = (): number => {
    const frame = stack[stack.length - 1]
    return frame === undefined ? -1 : frame.initiator
  }
  const append = (item: BidiItem): void => {
    const key = sequenceOf()
    const existing = sequences.get(key)
    if (existing !== undefined) {
      existing.push(item)
    } else {
      sequences.set(key, [item])
    }
  }
  for (const item of kept) {
    if (isIsolateInitiator(item.originalClass)) {
      append(item)
      stack.push({initiator: item.index, pdi: matches.get(item.index)})
    } else if (item.originalClass === 'PDI' && stack.length > 0 && stack[stack.length - 1]?.pdi === item.index) {
      stack.pop()
      append(item)
    } else {
      append(item)
    }
  }
  return [...sequences.entries()].map(([initiator, sequence]) => ({sequence, initiator}))
}

/**
 * The W and N rules (except N0) run per level run: a maximal contiguous
 * stretch of one isolating run sequence at a single embedding level. A
 * run's own embedding direction is its sos fallback.
 */
function runDirection(run: readonly BidiItem[]): 'L' | 'R' {
  const first = run[0]
  return first !== undefined && first.level % 2 === 1 ? 'R' : 'L'
}

/** W1: a nonspacing mark takes the type of the preceding item in its level run, or sos. */
function applyW1(run: BidiItem[], sosType: 'L' | 'R'): void {
  for (let index = 0; index < run.length; index++) {
    const item = run[index]
    if (item === undefined || item.class !== 'NSM') continue
    const previous = index > 0 ? run[index - 1] : undefined
    item.class = previous === undefined ? sosType : previous.class
  }
}

/**
 * The first strong type found by searching backward inside the level run,
 * or `sosType` when the run holds no such type before `before`.
 */
function precedingStrongInRun(
  run: readonly BidiItem[],
  before: number,
  sosType: 'L' | 'R',
  accepted: (cls: BidiClass) => boolean,
): BidiClass {
  for (let index = before - 1; index >= 0; index--) {
    const item = run[index]
    if (item !== undefined && accepted(item.class)) return item.class
  }
  return sosType
}

function isEmbeddingInitiator(cls: BidiClass): boolean {
  return cls === 'RLE' || cls === 'LRE' || cls === 'RLO' || cls === 'LRO'
}

/**
 * W2, in two passes around W4/W5: European numbers preceded by AL become
 * Arabic numbers first (so W4/W5 see them as AN), and numbers preceded by
 * R become Arabic numbers after W4/W5 (so separators and terminators they
 * turned into EN convert along).
 */
function applyW2(run: BidiItem[], sosType: 'L' | 'R', trigger: 'AL' | 'R'): void {
  for (let index = 0; index < run.length; index++) {
    const item = run[index]
    if (item === undefined || item.class !== 'EN') continue
    const found = precedingStrongInRun(run, index, sosType, isStrongForNumbers)
    if (found === trigger) item.class = 'AN'
  }
}

/** W3: Arabic letters become right-to-left strong types. */
function applyW3(sequence: BidiItem[]): void {
  for (const item of sequence) {
    if (item.class === 'AL') item.class = 'R'
  }
}

/** W4: a single separator between two numbers of one kind takes that kind. */
function applyW4(sequence: BidiItem[]): void {
  const types = sequence.map((item) => item.class)
  for (let index = 1; index + 1 < types.length; index++) {
    const item = sequence[index]
    const previous = types[index - 1]
    const current = types[index]
    const following = types[index + 1]
    if (item === undefined || previous === undefined || current === undefined || following === undefined) continue
    if (current === 'ES' && previous === 'EN' && following === 'EN') {
      item.class = 'EN'
    } else if (current === 'CS' && (previous === 'EN' || previous === 'AN') && following === previous) {
      item.class = previous
    }
  }
}

/** W5: a run of European terminators next to a European number in its level run takes EN (W2 may yet turn it into AN). */
function applyW5(run: BidiItem[]): void {
  const types = run.map((item) => item.class)
  let index = 0
  while (index < types.length) {
    if (types[index] !== 'ET') {
      index++
      continue
    }
    let end = index
    while (end + 1 < types.length && types[end + 1] === 'ET') end++
    const before = index > 0 ? types[index - 1] : undefined
    const after = end + 1 < types.length ? types[end + 1] : undefined
    if (before === 'EN' || after === 'EN') {
      for (let offset = index; offset <= end; offset++) {
        const item = run[offset]
        if (item !== undefined) item.class = 'EN'
      }
    }
    index = end + 1
  }
}

/** W6: every remaining separator and terminator becomes a neutral. */
function applyW6(sequence: BidiItem[]): void {
  for (const item of sequence) {
    if (item.class === 'ES' || item.class === 'ET' || item.class === 'CS') item.class = 'ON'
  }
}

/** W7: European numbers preceded by L become L. */
function applyW7(run: BidiItem[], sosType: 'L' | 'R'): void {
  for (let index = 0; index < run.length; index++) {
    const item = run[index]
    if (item === undefined || item.class !== 'EN') continue
    const found = precedingStrongInRun(run, index, sosType, (cls) => cls === 'L' || cls === 'R')
    if (found === 'L') item.class = 'L'
  }
}

/**
 * The type N0 assigns to a bracket pair: the direction of the strong type
 * nearest the closing bracket when it matches the embedding direction or
 * the preceding strong type, and the embedding direction otherwise.
 * Arabic numbers count as R here (their level would overshoot the pair).
 */
function bracketAssignment(
  strongInside: BidiClass,
  preceding: BidiClass | undefined,
  embeddingLevel: number,
): BidiClass {
  const insideDirection = directionOf(strongInside)
  const embeddingDirection: 'L' | 'R' = embeddingLevel % 2 === 0 ? 'L' : 'R'
  if (insideDirection !== embeddingDirection && preceding !== undefined && directionOf(preceding) === insideDirection) {
    return strongInside === 'EN' ? 'EN' : insideDirection
  }
  if (insideDirection === embeddingDirection) {
    return strongInside === 'EN' ? 'EN' : insideDirection
  }
  return embeddingDirection
}

/**
 * Assign a resolved type to a bracket and to the nonspacing marks that
 * travelled with it (the marks W1 typed from the bracket itself).
 */
function assignBracket(sequence: BidiItem[], position: number, assigned: BidiClass): void {
  const bracket = sequence[position]
  if (bracket === undefined || bracket.class !== 'ON') return
  bracket.class = assigned
  for (let next = position + 1; next < sequence.length; next++) {
    const item = sequence[next]
    if (item === undefined || item.originalClass !== 'NSM' || item.class !== 'ON') break
    item.class = assigned
  }
}

/**
 * N0: resolve canonical bracket pairs. Pairs are matched with a stack of at
 * most 63 openers (BD16); a closing bracket resolves the matching opener
 * and everything above it, based on the strong type nearest the closing
 * bracket inside the pair and the strong type preceding the opener.
 */
function applyN0(sequence: BidiItem[]): void {
  const stack: {readonly position: number; readonly closing: number}[] = []
  let overflowOpeners = 0
  for (let position = 0; position < sequence.length; position++) {
    const item = sequence[position]
    if (item === undefined || item.codePoint === undefined) continue
    const bracket = bracketPairOf(item.codePoint)
    if (bracket === undefined) continue
    if (bracket.open) {
      if (item.class === 'ON' && stack.length < 63) stack.push({position, closing: bracket.paired})
      else overflowOpeners++
    } else if (overflowOpeners > 0) {
      overflowOpeners--
    } else {
      let match = -1
      for (let candidate = stack.length - 1; candidate >= 0; candidate--) {
        if (stack[candidate]?.closing === item.codePoint) {
          match = candidate
          break
        }
      }
      if (match === -1) continue
      const opening = stack[match]
      if (opening === undefined) continue
      stack.length = match
      const opener = sequence[opening.position]
      if (opener === undefined) continue
      let strongInside: BidiClass | undefined
      for (let inside = position - 1; inside > opening.position; inside--) {
        const inner = sequence[inside]
        if (inner === undefined) continue
        if (inner.codePoint !== undefined && bracketPairOf(inner.codePoint) !== undefined) continue
        if (isStrongForBrackets(inner.class)) {
          strongInside = inner.class
          break
        }
      }
      if (strongInside === undefined) continue
      let preceding: BidiClass | undefined
      for (let before = opening.position - 1; before >= 0; before--) {
        const candidate = sequence[before]
        if (candidate === undefined) break
        if (candidate.class === 'ON') continue
        if (isStrongForBrackets(candidate.class)) preceding = candidate.class
        break
      }
      const assigned = bracketAssignment(strongInside, preceding, opener.level)
      assignBracket(sequence, opening.position, assigned)
      assignBracket(sequence, position, assigned)
    }
  }
}

function isNeutralForN(cls: BidiClass): boolean {
  return (
    cls === 'ON' || cls === 'WS' || cls === 'B' || cls === 'S' ||
    cls === 'LRI' || cls === 'RLI' || cls === 'FSI' || cls === 'PDI'
  )
}

/**
 * N1–N2, per level run: a neutral run between strongs of one direction
 * takes that direction; any other neutral takes the run direction. At a
 * run edge, the missing side takes the neighbouring run's direction;
 * isolate formatting characters resolve only within their run.
 */
function applyN1N2(run: BidiItem[], previousLevel: number | undefined, nextLevel: number | undefined): void {
  const embeddingDirection = runDirection(run)
  const isStrong = (cls: BidiClass): boolean => cls === 'L' || cls === 'R' || cls === 'EN' || cls === 'AN'
  const byLevel = (level: number | undefined): 'L' | 'R' =>
    level !== undefined ? (level % 2 === 1 ? 'R' : 'L') : embeddingDirection
  let index = 0
  while (index < run.length) {
    const first = run[index]
    if (first === undefined || !isNeutralForN(first.class)) {
      index++
      continue
    }
    let end = index
    while (end + 1 < run.length) {
      const following = run[end + 1]
      if (following === undefined || !isNeutralForN(following.class)) break
      end++
    }
    const previousItem = index > 0 ? run[index - 1] : undefined
    const followingItem = end + 1 < run.length ? run[end + 1] : undefined
    const withinPrevious: 'L' | 'R' =
      previousItem !== undefined && isStrong(previousItem.class) ? directionOf(previousItem.class) : embeddingDirection
    const withinFollowing: 'L' | 'R' =
      followingItem !== undefined && isStrong(followingItem.class) ? directionOf(followingItem.class) : embeddingDirection
    const isolateAssigned: 'L' | 'R' = withinPrevious === withinFollowing ? withinPrevious : embeddingDirection
    const boundaryPrevious: 'L' | 'R' = index > 0 ? withinPrevious : byLevel(previousLevel)
    const boundaryFollowing: 'L' | 'R' = end + 1 < run.length ? withinFollowing : byLevel(nextLevel)
    const boundaryAssigned: 'L' | 'R' = boundaryPrevious === boundaryFollowing ? boundaryPrevious : embeddingDirection
    for (let offset = index; offset <= end; offset++) {
      const item = run[offset]
      if (item === undefined) continue
      const isolate = isIsolateInitiator(item.originalClass) || item.originalClass === 'PDI'
      item.class = isolate ? isolateAssigned : boundaryAssigned
    }
    index = end + 1
  }
}

/** I1–I2: raise strong and number types one step toward their direction. */
function applyImplicitLevels(run: BidiItem[]): void {
  for (const item of run) {
    if (item.level % 2 === 0) {
      if (item.class === 'R') item.level += 1
      else if (item.class === 'AN') item.level += 2
    } else {
      if (item.class === 'L' || item.class === 'EN') item.level += 1
      else if (item.class === 'AN') item.level += 1
    }
  }
}

/**
 * Apply the W, N and I rules to one isolating run sequence: the W rules
 * per level run (W2 runs in two passes around W4/W5, for AL before them
 * and for R after them, converted separators included), then N0 over the
 * whole sequence, then N1/N2 and I per level run.
 */
function processSequence(
  sequence: BidiItem[],
  allItems: readonly BidiItem[],
  embeddingLevels: readonly number[],
): void {
  if (sequence.length === 0) return
  const runs: BidiItem[][] = []
  for (const item of sequence) {
    const last = runs[runs.length - 1]
    if (last !== undefined && last.length > 0 && last[last.length - 1]?.level === item.level) {
      last.push(item)
    } else {
      runs.push([item])
    }
  }
  const runSosType = (runIndex: number): 'L' | 'R' => {
    const run = runs[runIndex]
    const first = run?.[0]
    if (run === undefined || first === undefined) return 'L'
    const ownLevel = first.level
    const previous = first.index > 0 ? allItems[first.index - 1] : undefined
    let sosLevel = ownLevel
    if (previous !== undefined && previous.removed) {
      if (isEmbeddingInitiator(previous.originalClass) || previous.originalClass === 'BN') {
        sosLevel = embeddingLevels[first.index - 1] ?? ownLevel
      } else if (runIndex > 0) {
        sosLevel = runs[runIndex - 1]?.[0]?.level ?? ownLevel
      }
    }
    return sosLevel % 2 === 1 ? 'R' : 'L'
  }
  for (let runIndex = 0; runIndex < runs.length; runIndex++) {
    const run = runs[runIndex]
    if (run === undefined) continue
    const sosType = runSosType(runIndex)
    applyW1(run, sosType)
    applyW2(run, sosType, 'AL')
    applyW4(run)
    applyW5(run)
    applyW2(run, sosType, 'R')
    applyW3(run)
    applyW6(run)
    applyW7(run, sosType)
  }
  applyN0(sequence)
  const runEmbeddingLevels = runs.map((run) => run[0]?.level)
  for (let runIndex = 0; runIndex < runs.length; runIndex++) {
    const run = runs[runIndex]
    if (run === undefined) continue
    applyN1N2(run, runEmbeddingLevels[runIndex - 1], runEmbeddingLevels[runIndex + 1])
    applyImplicitLevels(run)
  }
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
  const embeddingLevels = items.map((item) => item.level)
  const kept = items.filter((item) => !item.removed)
  for (const {sequence} of isolatingRunSequences(kept, matches)) {
    processSequence(sequence, items, embeddingLevels)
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
