/**
 * Host props → DOM style and attributes.
 *
 * Invariant: every host prop is validated at the boundary before the DOM is
 * touched, so a rejected prop never leaves the element half-updated. The
 * effective style is a pure function of `style` and `textStyles`: `textStyles`
 * is merged over `style.text` key by key and wins on conflict.
 *
 * Nested values (`style`, `textStyles`) are validated in full: unknown keys,
 * enum membership, field types and color shapes are all rejected here with
 * the offending path named. Numeric ranges the layout layer owns (negative
 * flex factors, negative sizes) are left to `dom`/`layout`, whose errors
 * propagate; the one range repeated here is the color byte range, because
 * `termio` defines indexed/rgb channels as integers in 0..255 and rejects
 * outliers with `RangeError` — the same error kind used here.
 */
import {HANDLER_NAMES, setAttribute, setStyle} from '../dom/index.ts'
import type {DOMElement, DOMHandler, DOMHandlers, ElementName, ElementStyle, TextStyles} from '../dom/index.ts'
import type {HostProps} from './types.ts'

const COMMON_PROPS: ReadonlySet<string> = new Set([
  'style',
  'textStyles',
  'tabIndex',
  'autoFocus',
  'children',
  'ref',
  ...HANDLER_NAMES,
])
const LINK_PROPS: ReadonlySet<string> = new Set([...COMMON_PROPS, 'href'])

const BORDER_SIDES: readonly string[] = ['top', 'right', 'bottom', 'left']
const BORDER_STYLES: readonly string[] = [
  'single',
  'double',
  'round',
  'bold',
  'singleDouble',
  'doubleSingle',
  'classic',
  'arrow',
  'dashed',
]
const TEXT_WRAP_MODES: readonly string[] = ['wrap', 'truncate', 'truncate-start', 'truncate-middle', 'truncate-end']
const UNDERLINE_STYLES: readonly string[] = ['none', 'single', 'double', 'curly', 'dotted', 'dashed']
const NAMED_COLORS: readonly string[] = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
]
const COLOR_TYPES: readonly string[] = ['default', 'named', 'indexed', 'rgb']

const TEXT_STYLE_KEYS: ReadonlySet<string> = new Set([
  'color',
  'backgroundColor',
  'bold',
  'dim',
  'italic',
  'underline',
  'blink',
  'inverse',
  'hidden',
  'strikethrough',
  'overline',
])
const TEXT_STYLE_BOOLEAN_KEYS: ReadonlySet<string> = new Set([
  'bold',
  'dim',
  'italic',
  'blink',
  'inverse',
  'hidden',
  'strikethrough',
  'overline',
])

const STYLE_KEYS: ReadonlySet<string> = new Set([
  'layout',
  'textWrap',
  'border',
  'borderSides',
  'borderText',
  'borderColor',
  'borderColors',
  'borderDim',
  'text',
  'backgroundColor',
  'opaque',
  'noSelect',
  'contentOffsetY',
])

const LAYOUT_NUMBER_KEYS: ReadonlySet<string> = new Set([
  'flexGrow',
  'flexShrink',
  'aspectRatio',
  'margin',
  'marginX',
  'marginY',
  'marginTop',
  'marginRight',
  'marginBottom',
  'marginLeft',
  'padding',
  'paddingX',
  'paddingY',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'border',
  'borderX',
  'borderY',
  'borderTop',
  'borderRight',
  'borderBottom',
  'borderLeft',
  'gap',
  'rowGap',
  'columnGap',
])
const LAYOUT_DIMENSION_KEYS: ReadonlySet<string> = new Set([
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
])
const LAYOUT_ENUMS: ReadonlyMap<string, readonly string[]> = new Map([
  ['flexDirection', ['row', 'row-reverse', 'column', 'column-reverse']],
  ['flexWrap', ['nowrap', 'wrap', 'wrap-reverse']],
  ['alignItems', ['stretch', 'flex-start', 'center', 'flex-end']],
  ['alignSelf', ['auto', 'stretch', 'flex-start', 'center', 'flex-end']],
  ['justifyContent', ['flex-start', 'center', 'flex-end', 'space-between', 'space-around', 'space-evenly']],
  ['position', ['relative', 'absolute']],
  ['display', ['flex', 'none']],
  ['overflow', ['visible', 'hidden', 'scroll']],
])
const LAYOUT_KEYS: ReadonlySet<string> = new Set([
  ...LAYOUT_NUMBER_KEYS,
  ...LAYOUT_DIMENSION_KEYS,
  'flexBasis',
  ...LAYOUT_ENUMS.keys(),
])

const BORDER_TEXT_KEYS: ReadonlySet<string> = new Set(['text', 'position', 'align', 'offset', 'color', 'dim'])

/** Same spelling the layout layer accepts for a percentage length. */
const PERCENT_PATTERN = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?%$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isHandler(value: unknown): value is DOMHandler {
  return typeof value === 'function'
}

function describe(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value)
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

function requireRecord(path: string, value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new TypeError(`glyph: ${path} must be an object, got ${describe(value)}`)
  return value
}

function requireBoolean(path: string, value: unknown): void {
  if (typeof value !== 'boolean') throw new TypeError(`glyph: ${path} must be a boolean, got ${describe(value)}`)
}

function requireFiniteNumber(path: string, value: unknown): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`glyph: ${path} must be a finite number, got ${describe(value)}`)
  }
}

function requireInteger(path: string, value: unknown): void {
  requireFiniteNumber(path, value)
  if (!Number.isInteger(value)) {
    throw new TypeError(`glyph: ${path} must be an integer, got ${describe(value)}`)
  }
}

function requireEnum(path: string, value: unknown, allowed: readonly string[]): void {
  if (typeof value !== 'string' || !allowed.includes(value)) {
    const list = allowed.map((entry) => JSON.stringify(entry)).join(', ')
    throw new TypeError(`glyph: ${path} must be one of ${list}, got ${describe(value)}`)
  }
}

function requireByte(path: string, value: unknown): void {
  if (typeof value !== 'number') throw new TypeError(`glyph: ${path} must be a number, got ${describe(value)}`)
  if (!Number.isInteger(value) || value < 0 || value > 255) {
    throw new RangeError(`glyph: ${path} must be an integer in 0..255, got ${value}`)
  }
}

function validateColor(path: string, value: unknown): void {
  const color = requireRecord(path, value)
  const type = color['type']
  requireEnum(`${path}.type`, type, COLOR_TYPES)
  const allowed =
    type === 'named'
      ? new Set(['type', 'name'])
      : type === 'indexed'
        ? new Set(['type', 'index'])
        : type === 'rgb'
          ? new Set(['type', 'r', 'g', 'b'])
          : new Set(['type'])
  for (const key of Object.keys(color)) {
    if (!allowed.has(key)) throw new TypeError(`glyph: unknown color property "${key}" in ${path}`)
  }
  switch (type) {
    case 'named':
      requireEnum(`${path}.name`, color['name'], NAMED_COLORS)
      break
    case 'indexed':
      requireByte(`${path}.index`, color['index'])
      break
    case 'rgb':
      requireByte(`${path}.r`, color['r'])
      requireByte(`${path}.g`, color['g'])
      requireByte(`${path}.b`, color['b'])
      break
    default:
      break
  }
}

function validateTextStyles(path: string, value: unknown): void {
  const styles = requireRecord(path, value)
  for (const key of Object.keys(styles)) {
    if (!TEXT_STYLE_KEYS.has(key)) throw new TypeError(`glyph: unknown text style property "${key}"`)
  }
  for (const [key, entry] of Object.entries(styles)) {
    const entryPath = `${path}.${key}`
    if (key === 'color' || key === 'backgroundColor') validateColor(entryPath, entry)
    else if (key === 'underline') {
      if (typeof entry !== 'boolean') requireEnum(entryPath, entry, UNDERLINE_STYLES)
    } else if (TEXT_STYLE_BOOLEAN_KEYS.has(key)) requireBoolean(entryPath, entry)
  }
}

function validateDimension(path: string, value: unknown, allowContent: boolean): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError(`glyph: ${path} must be a finite number, got ${describe(value)}`)
    return
  }
  if (typeof value === 'string' && (value === 'auto' || (allowContent && value === 'content') || PERCENT_PATTERN.test(value))) {
    return
  }
  const spellings = allowContent ? '"auto", "content"' : '"auto"'
  throw new TypeError(
    `glyph: ${path} must be a number, ${spellings}, or a percentage like "50%", got ${describe(value)}`,
  )
}

function validateLayout(path: string, value: unknown): void {
  const layout = requireRecord(path, value)
  for (const [key, entry] of Object.entries(layout)) {
    const entryPath = `${path}.${key}`
    if (!LAYOUT_KEYS.has(key)) throw new TypeError(`glyph: unknown layout property "${key}" in ${path}`)
    const enumValues = LAYOUT_ENUMS.get(key)
    if (enumValues !== undefined) requireEnum(entryPath, entry, enumValues)
    else if (key === 'flexBasis') validateDimension(entryPath, entry, true)
    else if (LAYOUT_DIMENSION_KEYS.has(key)) validateDimension(entryPath, entry, false)
    else requireFiniteNumber(entryPath, entry)
  }
}

function validateBorderText(path: string, value: unknown): void {
  const borderText = requireRecord(path, value)
  for (const key of Object.keys(borderText)) {
    if (!BORDER_TEXT_KEYS.has(key)) throw new TypeError(`glyph: unknown border text property "${key}" in ${path}`)
  }
  if (typeof borderText['text'] !== 'string') {
    throw new TypeError(`glyph: ${path}.text must be a string, got ${describe(borderText['text'])}`)
  }
  if (borderText['position'] !== undefined) requireEnum(`${path}.position`, borderText['position'], ['top', 'bottom'])
  if (borderText['align'] !== undefined) {
    requireEnum(`${path}.align`, borderText['align'], ['start', 'center', 'end'])
  }
  if (borderText['offset'] !== undefined) requireInteger(`${path}.offset`, borderText['offset'])
  if (borderText['color'] !== undefined) validateColor(`${path}.color`, borderText['color'])
  if (borderText['dim'] !== undefined) requireBoolean(`${path}.dim`, borderText['dim'])
}

function validateBorderSides(path: string, value: unknown): void {
  const sides = requireRecord(path, value)
  for (const [key, entry] of Object.entries(sides)) {
    if (!BORDER_SIDES.includes(key)) throw new TypeError(`glyph: unknown border side "${key}" in ${path}`)
    requireBoolean(`${path}.${key}`, entry)
  }
}

function validateBorderColors(path: string, value: unknown): void {
  const colors = requireRecord(path, value)
  for (const [key, entry] of Object.entries(colors)) {
    if (!BORDER_SIDES.includes(key)) throw new TypeError(`glyph: unknown border side "${key}" in ${path}`)
    validateColor(`${path}.${key}`, entry)
  }
}

function validateStyle(value: unknown): void {
  const style = requireRecord('style', value)
  for (const key of Object.keys(style)) {
    if (!STYLE_KEYS.has(key)) throw new TypeError(`glyph: unknown style property "${key}"`)
  }
  for (const [key, entry] of Object.entries(style)) {
    const path = `style.${key}`
    switch (key) {
      case 'layout':
        validateLayout(path, entry)
        break
      case 'text':
        validateTextStyles(path, entry)
        break
      case 'borderText':
        validateBorderText(path, entry)
        break
      case 'borderSides':
        validateBorderSides(path, entry)
        break
      case 'borderColors':
        validateBorderColors(path, entry)
        break
      case 'border':
        requireEnum(path, entry, BORDER_STYLES)
        break
      case 'textWrap':
        requireEnum(path, entry, TEXT_WRAP_MODES)
        break
      case 'borderColor':
      case 'backgroundColor':
        validateColor(path, entry)
        break
      case 'borderDim':
      case 'opaque':
        requireBoolean(path, entry)
        break
      case 'contentOffsetY':
        requireFiniteNumber(path, entry)
        break
      case 'noSelect':
        if (typeof entry !== 'boolean') requireEnum(path, entry, ['from-left-edge'])
        break
    }
  }
}

function validateRef(type: ElementName, ref: unknown): void {
  if (ref === undefined || ref === null || typeof ref === 'function') return
  if (!isRecord(ref)) {
    throw new TypeError(
      `glyph: the "ref" prop on <${type}> must be a function or an object with a "current" property`,
    )
  }
  // React assigns `ref.current` on mount and on detach, so the object must
  // accept that assignment: an own writable data property, an own accessor
  // with a setter, or no own `current` on an extensible object (assignment
  // then creates the property). A frozen or sealed ref would throw through
  // React's commit and wedge the root, so it is rejected here instead.
  const descriptor = Object.getOwnPropertyDescriptor(ref, 'current')
  const mutable =
    descriptor === undefined
      ? Object.isExtensible(ref)
      : 'value' in descriptor
        ? descriptor.writable === true
        : typeof descriptor.set === 'function'
  if (!mutable) {
    throw new TypeError(
      `glyph: the "ref" prop on <${type}> must be a mutable object with a writable "current" property`,
    )
  }
}

function validateProps(type: ElementName, props: HostProps): void {
  const allowed = type === 'glyph-link' ? LINK_PROPS : COMMON_PROPS
  for (const key of Object.keys(props)) {
    if (!allowed.has(key)) throw new TypeError(`glyph: unknown prop "${key}" on <${type}>`)
  }
  const style = props['style']
  const textStyles = props['textStyles']
  const href = props['href']
  const tabIndex = props['tabIndex']
  const autoFocus = props['autoFocus']
  if (style !== undefined) {
    if (!isRecord(style)) throw new TypeError(`glyph: the "style" prop on <${type}> must be an object`)
    validateStyle(style)
  }
  if (textStyles !== undefined) {
    if (!isRecord(textStyles)) {
      throw new TypeError(`glyph: the "textStyles" prop on <${type}> must be an object`)
    }
    validateTextStyles('textStyles', textStyles)
  }
  validateRef(type, props['ref'])
  if (href !== undefined && typeof href !== 'string') {
    throw new TypeError(`glyph: the "href" prop on <${type}> must be a string, got ${typeof href}`)
  }
  if (tabIndex !== undefined) {
    if (typeof tabIndex !== 'number') {
      throw new TypeError(`glyph: the "tabIndex" prop on <${type}> must be a number, got ${typeof tabIndex}`)
    }
    if (!Number.isInteger(tabIndex)) {
      throw new TypeError(`glyph: the "tabIndex" prop on <${type}> must be an integer, got ${tabIndex}`)
    }
  }
  if (autoFocus !== undefined && typeof autoFocus !== 'boolean') {
    throw new TypeError(`glyph: the "autoFocus" prop on <${type}> must be a boolean, got ${typeof autoFocus}`)
  }
  for (const name of HANDLER_NAMES) {
    const value = props[name]
    if (value !== undefined && !isHandler(value)) {
      throw new TypeError(`glyph: the "${name}" prop on <${type}> must be a function, got ${describe(value)}`)
    }
  }
}

function handlerMap(props: HostProps): DOMHandlers | undefined {
  let handlers: DOMHandlers | undefined
  for (const name of HANDLER_NAMES) {
    const value = props[name]
    if (isHandler(value)) handlers = {...handlers, [name]: value}
  }
  return handlers
}

/** The DOM style resulting from `style` with `textStyles` merged over `style.text`. */
export function effectiveStyle(props: HostProps): ElementStyle {
  const rawStyle = props['style']
  const style: ElementStyle = rawStyle === undefined ? {} : (rawStyle as ElementStyle)
  const textStyles = props['textStyles'] as TextStyles | undefined
  if (textStyles === undefined) return style
  return {...style, text: {...style.text, ...textStyles}}
}

/** Validate every prop, then write the full style and all attribute props. */
export function applyProps(element: DOMElement, type: ElementName, props: HostProps): void {
  validateProps(type, props)
  setStyle(element, effectiveStyle(props))
  writeAttributes(element, props)
}

/**
 * Validate `next` props, then write only the buckets that changed by
 * `Object.is`. `style` and `textStyles` share one bucket because the effective
 * style depends on both; the DOM's own deep equality skips value-equal writes.
 * `ref` is validated but never bucketed: the reconciler attaches and detaches
 * refs itself (see `getPublicInstance`), so a ref-only change writes nothing.
 */
export function updateProps(
  element: DOMElement,
  type: ElementName,
  previous: HostProps,
  next: HostProps,
): void {
  validateProps(type, next)
  const keys = new Set([...Object.keys(previous), ...Object.keys(next)])
  let styleChanged = false
  let attributesChanged = false
  for (const key of keys) {
    if (key === 'children' || key === 'ref' || Object.is(previous[key], next[key])) continue
    if (key === 'style' || key === 'textStyles') styleChanged = true
    else attributesChanged = true
  }
  if (styleChanged) setStyle(element, effectiveStyle(next))
  if (attributesChanged) writeAttributes(element, next)
}

type AttributeValues = {
  readonly href: string | undefined
  readonly tabIndex: number | undefined
  /** `false` and absence mean the same thing: focus is consumed from the attribute by the input layer. */
  readonly autoFocus: true | undefined
  readonly handlers: DOMHandlers | undefined
}

function writeAttributes(element: DOMElement, props: HostProps): void {
  const values: AttributeValues = {
    href: props['href'] as string | undefined,
    tabIndex: props['tabIndex'] as number | undefined,
    autoFocus: props['autoFocus'] === true ? true : undefined,
    handlers: handlerMap(props),
  }
  setAttribute(element, 'href', values.href)
  setAttribute(element, 'tabIndex', values.tabIndex)
  setAttribute(element, 'autoFocus', values.autoFocus)
  setAttribute(element, 'handlers', values.handlers)
}
