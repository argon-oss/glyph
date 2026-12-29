/**
 * `<Spacer>`: a flexible blank box that pushes its siblings apart.
 *
 * Invariant: renders a `glyph-box` with `flexGrow: 1`, so a row or column
 * distributes the remaining space to it. User layout overrides are not
 * accepted: a Spacer has no props other than an optional style-independent
 * `flexGrow`.
 */
import type {ReactElement} from 'react'
import {host} from './host.ts'

export type SpacerProps = {
  /** How much of the free space this spacer takes relative to siblings; defaults to 1. */
  flexGrow?: number
}

const SPACER_PROP_NAMES: ReadonlySet<string> = new Set(['flexGrow'])

export function Spacer(props: SpacerProps = {}): ReactElement {
  for (const key of Object.keys(props)) {
    if (!SPACER_PROP_NAMES.has(key)) throw new TypeError(`glyph: unknown prop "${key}" on <Spacer>`)
  }
  const flexGrow = props.flexGrow ?? 1
  return host('glyph-box', {style: {layout: {flexGrow}}})
}
