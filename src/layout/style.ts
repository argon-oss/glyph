/**
 * Parsing and application of declarative layout styles.
 *
 * Invariants:
 * - Every parse function is total over its declared input type: it returns a
 *   validated length or throws a `RangeError` naming the property. No NaN or
 *   non-finite value ever reaches a `NodeStyle`.
 * - `applyStyle` validates all inputs before mutating, and returns whether any
 *   value actually changed, so callers propagate dirtiness precisely.
 * - Shorthands expand in a fixed order: all sides, then axes, then sides.
 */
import type {Edges} from './geometry.ts'
import type {
  FlexBasis,
  LayoutBasis,
  LayoutDimension,
  LayoutEdge,
  LayoutInset,
  LayoutStyle,
  Length,
  NodeStyle,
  PhysicalAxis,
} from './types.ts'

const PERCENT_PATTERN = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?%$/

function requireFinite(value: number, property: string): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${property}: expected a finite number, got ${value}`)
  }
  return value
}

function requireNonNegative(value: number, property: string): number {
  requireFinite(value, property)
  if (value < 0) {
    throw new RangeError(`${property}: expected a non-negative number, got ${value}`)
  }
  return value
}

function parsePercent(text: string, property: string): number {
  if (!PERCENT_PATTERN.test(text)) {
    throw new RangeError(`${property}: expected a percentage like "50%", got "${text}"`)
  }
  return requireFinite(Number(text.slice(0, -1)), property)
}

/** Parse a sizing or inset input into a symbolic length. */
export function parseLength(input: LayoutDimension | LayoutInset, property: string): Length {
  if (input === 'auto') return {kind: 'auto'}
  if (typeof input === 'number') {
    return {kind: 'points', value: requireFinite(input, property)}
  }
  return {kind: 'percent', value: parsePercent(input, property)}
}

/** Parse a `flex-basis` input. */
export function parseBasis(input: LayoutBasis, property: string): FlexBasis {
  if (input === 'content') return {kind: 'content'}
  return parseLength(input, property)
}

function sameLength(a: Length, b: Length): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'auto' || b.kind === 'auto') return true
  return a.value === b.value
}

function sameBasis(a: FlexBasis, b: FlexBasis): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'content' || b.kind === 'content') return true
  return sameLength(a, b)
}

type LengthKey =
  | 'width'
  | 'height'
  | 'minWidth'
  | 'minHeight'
  | 'maxWidth'
  | 'maxHeight'
  | 'top'
  | 'right'
  | 'bottom'
  | 'left'

/** The sides an edge selector addresses, in physical order. */
export function edgeSides(edge: LayoutEdge): readonly (keyof Edges)[] {
  switch (edge) {
    case 'all':
      return ['top', 'right', 'bottom', 'left']
    case 'horizontal':
      return ['right', 'left']
    case 'vertical':
      return ['top', 'bottom']
    case 'left':
    case 'start':
      return ['left']
    case 'right':
    case 'end':
      return ['right']
    case 'top':
      return ['top']
    case 'bottom':
      return ['bottom']
  }
}

/** Set one edge selector of an inset record to a non-negative amount. */
export function setEdge(
  target: Edges,
  edge: LayoutEdge,
  value: number,
  property: string,
): boolean {
  const amount = requireNonNegative(value, property)
  let changed = false
  for (const side of edgeSides(edge)) {
    if (target[side] !== amount) {
      target[side] = amount
      changed = true
    }
  }
  return changed
}

type EdgeInputs = {
  readonly all: number | undefined
  readonly horizontal: number | undefined
  readonly vertical: number | undefined
  readonly top: number | undefined
  readonly right: number | undefined
  readonly bottom: number | undefined
  readonly left: number | undefined
}

const EDGE_ORDER: readonly (readonly [keyof EdgeInputs, LayoutEdge, string])[] = [
  ['all', 'all', ''],
  ['horizontal', 'horizontal', 'X'],
  ['vertical', 'vertical', 'Y'],
  ['top', 'top', 'Top'],
  ['right', 'right', 'Right'],
  ['bottom', 'bottom', 'Bottom'],
  ['left', 'left', 'Left'],
]

function applyEdgeInputs(target: Edges, inputs: EdgeInputs, name: string): boolean {
  let changed = false
  for (const [key, edge, suffix] of EDGE_ORDER) {
    const value = inputs[key]
    if (value !== undefined) {
      changed = setEdge(target, edge, value, `${name}${suffix}`) || changed
    }
  }
  return changed
}

function edgeInputsOf(input: LayoutStyle, prefix: 'margin' | 'padding' | 'border'): EdgeInputs {
  if (prefix === 'margin') {
    return {
      all: input.margin,
      horizontal: input.marginX,
      vertical: input.marginY,
      top: input.marginTop,
      right: input.marginRight,
      bottom: input.marginBottom,
      left: input.marginLeft,
    }
  }
  if (prefix === 'padding') {
    return {
      all: input.padding,
      horizontal: input.paddingX,
      vertical: input.paddingY,
      top: input.paddingTop,
      right: input.paddingRight,
      bottom: input.paddingBottom,
      left: input.paddingLeft,
    }
  }
  return {
    all: input.border,
    horizontal: input.borderX,
    vertical: input.borderY,
    top: input.borderTop,
    right: input.borderRight,
    bottom: input.borderBottom,
    left: input.borderLeft,
  }
}

type ValidatedStyle = {
  readonly flexGrow: number | undefined
  readonly flexShrink: number | undefined
  readonly gap: number | undefined
  readonly rowGap: number | undefined
  readonly columnGap: number | undefined
  readonly basis: FlexBasis | undefined
  readonly lengths: ReadonlyMap<LengthKey, Length>
  readonly margin: EdgeInputs
  readonly padding: EdgeInputs
  readonly border: EdgeInputs
}

const LENGTH_KEYS: readonly LengthKey[] = [
  'width',
  'height',
  'minWidth',
  'minHeight',
  'maxWidth',
  'maxHeight',
  'top',
  'right',
  'bottom',
  'left',
]

const INSET_KEYS: ReadonlySet<LengthKey> = new Set<LengthKey>(['top', 'right', 'bottom', 'left'])

function validateStyle(input: LayoutStyle): ValidatedStyle {
  const optionalNonNegative = (
    value: number | undefined,
    property: string,
  ): number | undefined => (value === undefined ? undefined : requireNonNegative(value, property))
  const lengths = new Map<LengthKey, Length>()
  for (const key of LENGTH_KEYS) {
    const value = input[key]
    if (value === undefined) continue
    const parsed = parseLength(value, key)
    // Sizes cannot be negative; positioning insets may be.
    if (parsed.kind === 'points' && parsed.value < 0 && !INSET_KEYS.has(key)) {
      throw new RangeError(`${key}: expected a non-negative number, got ${parsed.value}`)
    }
    lengths.set(key, parsed)
  }
  const margin = edgeInputsOf(input, 'margin')
  const padding = edgeInputsOf(input, 'padding')
  const border = edgeInputsOf(input, 'border')
  for (const [name, inputs] of [
    ['margin', margin],
    ['padding', padding],
    ['border', border],
  ] as const) {
    for (const [key, , suffix] of EDGE_ORDER) {
      const value = inputs[key]
      if (value !== undefined) requireNonNegative(value, `${name}${suffix}`)
    }
  }
  return {
    flexGrow: optionalNonNegative(input.flexGrow, 'flexGrow'),
    flexShrink: optionalNonNegative(input.flexShrink, 'flexShrink'),
    gap: optionalNonNegative(input.gap, 'gap'),
    rowGap: optionalNonNegative(input.rowGap, 'rowGap'),
    columnGap: optionalNonNegative(input.columnGap, 'columnGap'),
    basis: input.flexBasis === undefined ? undefined : parseBasis(input.flexBasis, 'flexBasis'),
    lengths,
    margin,
    padding,
    border,
  }
}

/**
 * Apply a declarative style over the current one. Returns true when at least
 * one resolved value changed. Throws `RangeError` before mutating when an
 * input is invalid, so a rejected style leaves the node untouched.
 */
export function applyStyle(style: NodeStyle, input: LayoutStyle): boolean {
  const next = validateStyle(input)
  let changed = false

  const assign = <K extends keyof NodeStyle>(key: K, value: NodeStyle[K] | undefined): void => {
    if (value !== undefined && style[key] !== value) {
      style[key] = value
      changed = true
    }
  }

  assign('flexDirection', input.flexDirection)
  assign('flexWrap', input.flexWrap)
  assign('alignItems', input.alignItems)
  assign('alignSelf', input.alignSelf)
  assign('justifyContent', input.justifyContent)
  assign('flexGrow', next.flexGrow)
  assign('flexShrink', next.flexShrink)
  if (next.basis !== undefined && !sameBasis(style.flexBasis, next.basis)) {
    style.flexBasis = next.basis
    changed = true
  }
  for (const [key, length] of next.lengths) {
    if (!sameLength(style[key], length)) {
      style[key] = length
      changed = true
    }
  }
  changed = applyEdgeInputs(style.margin, next.margin, 'margin') || changed
  changed = applyEdgeInputs(style.padding, next.padding, 'padding') || changed
  changed = applyEdgeInputs(style.border, next.border, 'border') || changed

  // `gap` is the shorthand for both gutters; explicit gutters win.
  assign('rowGap', next.gap)
  assign('rowGap', next.rowGap)
  assign('columnGap', next.gap)
  assign('columnGap', next.columnGap)
  assign('positionType', input.position)
  assign('display', input.display)
  assign('overflow', input.overflow)
  return changed
}

/** Gap along a physical axis; `column` separates columns, i.e. the row axis. */
export function gapForAxis(style: NodeStyle, axis: PhysicalAxis): number {
  return axis === 'row' ? style.columnGap : style.rowGap
}
