/**
 * Host props → DOM style and attributes.
 *
 * Invariant: every host prop is validated at the boundary before the DOM is
 * touched, so a rejected prop never leaves the element half-updated. The
 * effective style is a pure function of `style` and `textStyles`: `textStyles`
 * is merged over `style.text` key by key and wins on conflict.
 */
import {setAttribute, setStyle} from '../dom/index.ts'
import type {DOMElement, ElementName, ElementStyle, TextStyles} from '../dom/index.ts'
import type {HostProps} from './types.ts'

const COMMON_PROPS: ReadonlySet<string> = new Set(['style', 'textStyles', 'tabIndex', 'autoFocus', 'children'])
const LINK_PROPS: ReadonlySet<string> = new Set([...COMMON_PROPS, 'href'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validateProps(type: ElementName, props: HostProps): void {
  const allowed = type === 'glyph-link' ? LINK_PROPS : COMMON_PROPS
  for (const key of Object.keys(props)) {
    if (!allowed.has(key)) throw new Error(`glyph: unknown prop "${key}" on <${type}>`)
  }
  const style = props['style']
  const textStyles = props['textStyles']
  const href = props['href']
  const tabIndex = props['tabIndex']
  const autoFocus = props['autoFocus']
  if (style !== undefined && !isRecord(style)) {
    throw new TypeError(`glyph: the "style" prop on <${type}> must be an object`)
  }
  if (textStyles !== undefined && !isRecord(textStyles)) {
    throw new TypeError(`glyph: the "textStyles" prop on <${type}> must be an object`)
  }
  if (href !== undefined && typeof href !== 'string') {
    throw new TypeError(`glyph: the "href" prop on <${type}> must be a string, got ${typeof href}`)
  }
  if (tabIndex !== undefined && typeof tabIndex !== 'number') {
    throw new TypeError(`glyph: the "tabIndex" prop on <${type}> must be a number, got ${typeof tabIndex}`)
  }
  if (autoFocus !== undefined && typeof autoFocus !== 'boolean') {
    throw new TypeError(`glyph: the "autoFocus" prop on <${type}> must be a boolean, got ${typeof autoFocus}`)
  }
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
    if (key === 'children' || Object.is(previous[key], next[key])) continue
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
}

function writeAttributes(element: DOMElement, props: HostProps): void {
  const values: AttributeValues = {
    href: props['href'] as string | undefined,
    tabIndex: props['tabIndex'] as number | undefined,
    autoFocus: props['autoFocus'] === true ? true : undefined,
  }
  setAttribute(element, 'href', values.href)
  setAttribute(element, 'tabIndex', values.tabIndex)
  setAttribute(element, 'autoFocus', values.autoFocus)
}
