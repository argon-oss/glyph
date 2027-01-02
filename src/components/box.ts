/**
 * `<Box>`: the layout container.
 *
 * Invariant: every Box prop maps to exactly one host prop bucket — layout
 * props to `style.layout`, border and background props to their DOM style
 * fields, focus props (`tabIndex`, `autoFocus`) to host attributes, the
 * input handlers to host handler props, and `ref` (React 19 ref-as-prop) to
 * the host element so it reaches the box's `DOMElement`. Any other prop is
 * rejected.
 */
import type {ReactElement, ReactNode, Ref} from 'react'
import type {DOMElement} from '../dom/index.ts'
import type {LayoutStyle} from '../layout/index.ts'
import {host} from './host.ts'
import {
  BORDER_PROP_NAMES,
  HANDLER_PROP_NAMES,
  LAYOUT_PROP_NAMES,
  assertKnownProps,
  boxStyleOf,
  composeStyle,
  handlerPropsOf,
  layoutOf,
  type BorderProps,
  type InputHandlers,
} from './props.ts'

export type BoxProps = BorderProps &
  LayoutStyle & {
    children?: ReactNode
    tabIndex?: number
    autoFocus?: boolean
    /** React 19 ref-as-prop: receives this box's `DOMElement` (the host instance). */
    ref?: Ref<DOMElement>
  } & InputHandlers

export const BOX_PROP_NAMES: ReadonlySet<string> = new Set([
  'children',
  'tabIndex',
  'autoFocus',
  'ref',
  ...LAYOUT_PROP_NAMES,
  ...BORDER_PROP_NAMES,
  ...HANDLER_PROP_NAMES,
])

function boxHostProps(props: BoxProps): Record<string, unknown> {
  const style = composeStyle(layoutOf(props), boxStyleOf(props))
  const handlers = handlerPropsOf(props)
  return {
    ...(style === undefined ? {} : {style}),
    ...(props.tabIndex === undefined ? {} : {tabIndex: props.tabIndex}),
    ...(props.autoFocus === undefined ? {} : {autoFocus: props.autoFocus}),
    ...(props.ref === undefined ? {} : {ref: props.ref}),
    ...handlers,
  }
}

export function Box(props: BoxProps): ReactElement {
  assertKnownProps('Box', BOX_PROP_NAMES, props)
  return host('glyph-box', boxHostProps(props), props.children)
}
