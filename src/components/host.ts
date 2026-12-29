/**
 * Typed bridge from component props to host elements.
 *
 * The renderer accepts only the host element names below and validates the
 * props object itself; this helper keeps the call sites free of JSX so the
 * source runs under Node's type stripping.
 */
import {createElement} from 'react'
import type {ReactElement, ReactNode} from 'react'

export type HostTag = 'glyph-box' | 'glyph-text' | 'glyph-link'
export type HostProps = Record<string, unknown>

export function host(tag: HostTag, props: HostProps, children?: ReactNode): ReactElement {
  return createElement(tag, props, children)
}
