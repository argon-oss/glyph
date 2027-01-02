/**
 * Prop mapping shared by the components layer.
 *
 * Invariants:
 * - Component props map onto host props explicitly: every host prop is built
 *   from named component props, never spread from an unchecked object.
 * - Unknown component props are rejected before any host element is created,
 *   so a typo is an error instead of a silently ignored property.
 * - Colors are resolved to concrete `Color` values here; lower layers never
 *   see a named-color string.
 */
import type {ClickEvent, InputHandlers, KeyboardEvent} from '../input/index.ts'
import type {LayoutStyle} from '../layout/index.ts'
import type {NamedColor, Color} from '../termio/index.ts'
import type {TextWrapMode} from '../text/index.ts'
import type {BorderSide, BorderStyle, BorderText, ElementStyle, TextStyles} from '../dom/index.ts'
import {HANDLER_NAMES} from '../dom/index.ts'

export type {ClickEvent, InputHandlers, KeyboardEvent}

export const HANDLER_PROP_NAMES: readonly string[] = [...HANDLER_NAMES]

/**
 * Host handler props from the component's handler props. Only functions that
 * are actually supplied are forwarded, so an absent handler stays absent on
 * the DOM element and the dispatcher's lookup sees no key for it.
 */
export function handlerPropsOf(handlers: InputHandlers): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const name of HANDLER_NAMES) {
    const fn: unknown = handlers[name]
    if (fn !== undefined) out[name] = fn
  }
  return out
}

/** A color accepted by component props: a named ANSI color or a concrete `Color`. */
export type ColorValue = NamedColor | Color

const NAMED_COLORS: readonly NamedColor[] = [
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

function isNamedColor(value: string): value is NamedColor {
  return (NAMED_COLORS as readonly string[]).includes(value)
}

/**
 * True for a fresh key press (kitty event type 1). Releases (type 3) and
 * auto-repeats (type 2) are not presses, so focusable components that act on
 * keys fire at most once per press. `useInput` ignores releases only and
 * still delivers repeats as key events with their `eventType`.
 */
export function keyIsPress(event: {readonly eventType: 1 | 2 | 3}): boolean {
  return event.eventType === 1
}

/** Resolve a color prop to a concrete `Color`; rejects unknown color names. */
export function resolveColor(path: string, value: ColorValue): Color {
  if (typeof value !== 'string') return value
  if (!isNamedColor(value)) {
    throw new TypeError(`glyph: ${path} must be a named ANSI color, got ${JSON.stringify(value)}`)
  }
  return {type: 'named', name: value}
}

export function assertKnownProps(component: string, allowed: ReadonlySet<string>, props: object): void {
  for (const key of Object.keys(props)) {
    if (!allowed.has(key)) throw new TypeError(`glyph: unknown prop "${key}" on <${component}>`)
  }
}

/** The layout property names accepted by `LayoutStyle`, as a runtime set. */
export const LAYOUT_PROP_NAMES: readonly string[] = [
  'flexDirection',
  'flexWrap',
  'alignItems',
  'alignSelf',
  'justifyContent',
  'flexGrow',
  'flexShrink',
  'flexBasis',
  'width',
  'height',
  'aspectRatio',
  'minWidth',
  'minHeight',
  'maxWidth',
  'maxHeight',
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
  'position',
  'top',
  'right',
  'bottom',
  'left',
  'display',
  'overflow',
]

/** Collect the declared layout props into a `LayoutStyle`, or `undefined` when none are set. */
export function layoutOf(p: LayoutStyle): LayoutStyle | undefined {
  const layout: LayoutStyle = {
    ...(p.flexDirection === undefined ? {} : {flexDirection: p.flexDirection}),
    ...(p.flexWrap === undefined ? {} : {flexWrap: p.flexWrap}),
    ...(p.alignItems === undefined ? {} : {alignItems: p.alignItems}),
    ...(p.alignSelf === undefined ? {} : {alignSelf: p.alignSelf}),
    ...(p.justifyContent === undefined ? {} : {justifyContent: p.justifyContent}),
    ...(p.flexGrow === undefined ? {} : {flexGrow: p.flexGrow}),
    ...(p.flexShrink === undefined ? {} : {flexShrink: p.flexShrink}),
    ...(p.flexBasis === undefined ? {} : {flexBasis: p.flexBasis}),
    ...(p.width === undefined ? {} : {width: p.width}),
    ...(p.height === undefined ? {} : {height: p.height}),
    ...(p.aspectRatio === undefined ? {} : {aspectRatio: p.aspectRatio}),
    ...(p.minWidth === undefined ? {} : {minWidth: p.minWidth}),
    ...(p.minHeight === undefined ? {} : {minHeight: p.minHeight}),
    ...(p.maxWidth === undefined ? {} : {maxWidth: p.maxWidth}),
    ...(p.maxHeight === undefined ? {} : {maxHeight: p.maxHeight}),
    ...(p.margin === undefined ? {} : {margin: p.margin}),
    ...(p.marginX === undefined ? {} : {marginX: p.marginX}),
    ...(p.marginY === undefined ? {} : {marginY: p.marginY}),
    ...(p.marginTop === undefined ? {} : {marginTop: p.marginTop}),
    ...(p.marginRight === undefined ? {} : {marginRight: p.marginRight}),
    ...(p.marginBottom === undefined ? {} : {marginBottom: p.marginBottom}),
    ...(p.marginLeft === undefined ? {} : {marginLeft: p.marginLeft}),
    ...(p.padding === undefined ? {} : {padding: p.padding}),
    ...(p.paddingX === undefined ? {} : {paddingX: p.paddingX}),
    ...(p.paddingY === undefined ? {} : {paddingY: p.paddingY}),
    ...(p.paddingTop === undefined ? {} : {paddingTop: p.paddingTop}),
    ...(p.paddingRight === undefined ? {} : {paddingRight: p.paddingRight}),
    ...(p.paddingBottom === undefined ? {} : {paddingBottom: p.paddingBottom}),
    ...(p.paddingLeft === undefined ? {} : {paddingLeft: p.paddingLeft}),
    ...(p.border === undefined ? {} : {border: p.border}),
    ...(p.borderX === undefined ? {} : {borderX: p.borderX}),
    ...(p.borderY === undefined ? {} : {borderY: p.borderY}),
    ...(p.borderTop === undefined ? {} : {borderTop: p.borderTop}),
    ...(p.borderRight === undefined ? {} : {borderRight: p.borderRight}),
    ...(p.borderBottom === undefined ? {} : {borderBottom: p.borderBottom}),
    ...(p.borderLeft === undefined ? {} : {borderLeft: p.borderLeft}),
    ...(p.gap === undefined ? {} : {gap: p.gap}),
    ...(p.rowGap === undefined ? {} : {rowGap: p.rowGap}),
    ...(p.columnGap === undefined ? {} : {columnGap: p.columnGap}),
    ...(p.position === undefined ? {} : {position: p.position}),
    ...(p.top === undefined ? {} : {top: p.top}),
    ...(p.right === undefined ? {} : {right: p.right}),
    ...(p.bottom === undefined ? {} : {bottom: p.bottom}),
    ...(p.left === undefined ? {} : {left: p.left}),
    ...(p.display === undefined ? {} : {display: p.display}),
    ...(p.overflow === undefined ? {} : {overflow: p.overflow}),
  }
  return Object.keys(layout).length === 0 ? undefined : layout
}

/** Text style props shared by `Text` and `Link`. */
export type TextStyleProps = {
  color?: ColorValue
  backgroundColor?: ColorValue
  bold?: boolean
  dim?: boolean
  italic?: boolean
  underline?: boolean | 'single' | 'double' | 'curly' | 'dotted' | 'dashed'
  blink?: boolean
  inverse?: boolean
  hidden?: boolean
  strikethrough?: boolean
  overline?: boolean
}

export const TEXT_STYLE_PROP_NAMES: readonly string[] = [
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
]

/** Map text style props into the DOM's `TextStyles`, resolving colors. */
export function textStylesOf(p: TextStyleProps): TextStyles | undefined {
  const styles: TextStyles = {
    ...(p.color === undefined ? {} : {color: resolveColor('color', p.color)}),
    ...(p.backgroundColor === undefined ? {} : {backgroundColor: resolveColor('backgroundColor', p.backgroundColor)}),
    ...(p.bold === undefined ? {} : {bold: p.bold}),
    ...(p.dim === undefined ? {} : {dim: p.dim}),
    ...(p.italic === undefined ? {} : {italic: p.italic}),
    ...(p.underline === undefined ? {} : {underline: p.underline}),
    ...(p.blink === undefined ? {} : {blink: p.blink}),
    ...(p.inverse === undefined ? {} : {inverse: p.inverse}),
    ...(p.hidden === undefined ? {} : {hidden: p.hidden}),
    ...(p.strikethrough === undefined ? {} : {strikethrough: p.strikethrough}),
    ...(p.overline === undefined ? {} : {overline: p.overline}),
  }
  return Object.keys(styles).length === 0 ? undefined : styles
}

const BORDER_SIDES: ReadonlySet<string> = new Set(['top', 'right', 'bottom', 'left'])

/** Border props shared by `Box` and the components that render a box. */
export type BorderProps = {
  borderStyle?: BorderStyle
  borderSides?: Partial<Record<BorderSide, boolean>>
  borderText?: BorderText
  borderColor?: ColorValue
  borderColors?: Partial<Record<BorderSide, ColorValue>>
  borderDim?: boolean
  backgroundColor?: ColorValue
  opaque?: boolean
  noSelect?: boolean | 'from-left-edge'
  textWrap?: TextWrapMode
  /** Paint-only vertical shift of children in rows; positive moves them up. Layout is unaffected. */
  contentOffsetY?: number
}

export const BORDER_PROP_NAMES: readonly string[] = [
  'borderStyle',
  'borderSides',
  'borderText',
  'borderColor',
  'borderColors',
  'borderDim',
  'backgroundColor',
  'opaque',
  'noSelect',
  'textWrap',
  'contentOffsetY',
]

export type BoxStyle = Omit<ElementStyle, 'layout' | 'text'>

/**
 * Map the non-layout box style props onto the DOM `ElementStyle` fields
 * (everything except `layout` and `text`).
 */
export function boxStyleOf(p: BorderProps): BoxStyle {
  const borderText = resolveBorderText(p.borderText)
  const style: BoxStyle = {
    ...(p.borderStyle === undefined ? {} : {border: p.borderStyle}),
    ...(p.borderSides === undefined ? {} : {borderSides: p.borderSides}),
    ...(borderText === undefined ? {} : {borderText}),
    ...(p.borderColor === undefined ? {} : {borderColor: resolveColor('borderColor', p.borderColor)}),
    ...(p.borderColors === undefined ? {} : {borderColors: resolveBorderColors(p.borderColors)}),
    ...(p.borderDim === undefined ? {} : {borderDim: p.borderDim}),
    ...(p.backgroundColor === undefined ? {} : {backgroundColor: resolveColor('backgroundColor', p.backgroundColor)}),
    ...(p.opaque === undefined ? {} : {opaque: p.opaque}),
    ...(p.noSelect === undefined ? {} : {noSelect: p.noSelect}),
    ...(p.textWrap === undefined ? {} : {textWrap: p.textWrap}),
    ...(p.contentOffsetY === undefined ? {} : {contentOffsetY: p.contentOffsetY}),
  }
  return style
}

function resolveBorderText(text: BorderText | undefined): BorderText | undefined {
  if (text === undefined || text.color === undefined) return text
  return {...text, color: resolveColor('borderText.color', text.color)}
}

function resolveBorderColors(
  colors: Partial<Record<BorderSide, ColorValue>>,
): Partial<Record<BorderSide, Color>> {
  for (const key of Object.keys(colors)) {
    if (!BORDER_SIDES.has(key)) throw new TypeError(`glyph: unknown border side "${key}" in borderColors`)
  }
  return {
    ...(colors.top === undefined ? {} : {top: resolveColor('borderColors.top', colors.top)}),
    ...(colors.right === undefined ? {} : {right: resolveColor('borderColors.right', colors.right)}),
    ...(colors.bottom === undefined ? {} : {bottom: resolveColor('borderColors.bottom', colors.bottom)}),
    ...(colors.left === undefined ? {} : {left: resolveColor('borderColors.left', colors.left)}),
  }
}

/** Compose a DOM `ElementStyle` from optional parts, dropping absent ones. */
export function composeStyle(
  layout: LayoutStyle | undefined,
  style: Omit<ElementStyle, 'layout'>,
): ElementStyle | undefined {
  const result: ElementStyle = {
    ...(layout === undefined ? {} : {layout}),
    ...style,
  }
  return Object.keys(result).length === 0 ? undefined : result
}
