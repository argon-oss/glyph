/**
 * `<Newline>`: a line break inside a text flow.
 *
 * Invariant: renders a `glyph-virtual-text` carrier (a `glyph-text` whose
 * host context is inside text) containing the two-character `\n` text run.
 * The DOM text layer splits on `\n` in `layoutText`, so the break reaches
 * paint as a line break. It is only valid inside `<Text>`/`<Link>`.
 */
import type {ReactElement} from 'react'
import {host} from './host.ts'

export function Newline(): ReactElement {
  return host('glyph-text', {}, '\n')
}
