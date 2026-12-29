/**
 * `<Text>`: styled text inside the text flow.
 *
 * Invariant: `Text` renders a `glyph-text` host (which the renderer turns
 * into `glyph-virtual-text` when nested inside another text) and maps every
 * style prop to `textStyles`, resolved to concrete colors. Children may be
 * strings, numbers, nested `Text`, `Link` and `Newline`; any other element
 * is rejected by the renderer's text-context rules.
 */
import type {ReactElement, ReactNode} from 'react'
import type {TextWrapMode} from '../text/index.ts'
import {host} from './host.ts'
import {
  TEXT_STYLE_PROP_NAMES,
  assertKnownProps,
  textStylesOf,
  type TextStyleProps,
} from './props.ts'

export type TextProps = TextStyleProps & {
  children?: ReactNode
  wrap?: TextWrapMode
}

const TEXT_PROP_NAMES: ReadonlySet<string> = new Set([
  'children',
  'wrap',
  ...TEXT_STYLE_PROP_NAMES,
])

export function Text(props: TextProps): ReactElement {
  assertKnownProps('Text', TEXT_PROP_NAMES, props)
  const textStyles = textStylesOf(props)
  const style = props.wrap === undefined ? undefined : {textWrap: props.wrap}
  const hostProps: Record<string, unknown> = {
    ...(style === undefined ? {} : {style}),
    ...(textStyles === undefined ? {} : {textStyles}),
  }
  return host('glyph-text', hostProps, props.children)
}
