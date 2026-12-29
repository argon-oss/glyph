/**
 * `<Link>`: a hyperlink inside a text flow.
 *
 * Invariant: renders a `glyph-link` host with `href` (an empty href closes
 * no link and is rejected by the DOM text layer as no hyperlink) and the
 * text style props mapped to `textStyles`. The renderer requires a link to
 * be inside text. The host also forwards input handlers so a click handler
 * can be attached; painted rects for links are not produced by paint yet, so
 * pointer hit testing does not reach a link until paint emits link rects.
 */
import type {ReactElement, ReactNode} from 'react'
import {host} from './host.ts'
import {
  HANDLER_PROP_NAMES,
  TEXT_STYLE_PROP_NAMES,
  assertKnownProps,
  handlerPropsOf,
  textStylesOf,
  type InputHandlers,
  type TextStyleProps,
} from './props.ts'

export type LinkProps = TextStyleProps & {
  href: string
  children?: ReactNode
} & InputHandlers

const LINK_PROP_NAMES: ReadonlySet<string> = new Set([
  'href',
  'children',
  ...TEXT_STYLE_PROP_NAMES,
  ...HANDLER_PROP_NAMES,
])

export function Link(props: LinkProps): ReactElement {
  assertKnownProps('Link', LINK_PROP_NAMES, props)
  if (typeof props.href !== 'string' || props.href === '') {
    throw new TypeError('glyph: <Link> requires a non-empty string "href"')
  }
  const textStyles = textStylesOf(props)
  const hostProps: Record<string, unknown> = {
    href: props.href,
    ...(textStyles === undefined ? {} : {textStyles}),
    ...handlerPropsOf(props),
  }
  return host('glyph-link', hostProps, props.children)
}
