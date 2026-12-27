/**
 * ESC (two-character and intermediate) sequence interpreter:
 * `ESC [intermediates] final` -> Action.
 *
 * Invariants:
 * - Every ESC sequence not introduced by `[`, `]`, `P`, `_`, `^`, `X` or `O`
 *   reaches this module as `ESC` + intermediates + final, and yields exactly
 *   one Action: RIS (`ESC c`) -> reset; DECSC/DECRC (7/8) and IND/RI/NEL
 *   (D/M/E) -> cursor actions; anything else -> `unknown` with the full raw
 *   sequence. HTS and charset selection are surfaced as unknown too: the
 *   parser does not interpret them but must not drop them.
 */

import {ESC} from './ansi.ts'
import type {Action} from './types.ts'

/** Interpret an ESC sequence; `chars` is the text after ESC (no introducer). */
export function parseEsc(chars: string): Action {
  if (chars === 'c') return {type: 'reset'}
  if (chars === '7') return {type: 'cursorSave'}
  if (chars === '8') return {type: 'cursorRestore'}
  if (chars === 'D') return {type: 'cursor', direction: 'down', count: 1}
  if (chars === 'M') return {type: 'cursor', direction: 'up', count: 1}
  if (chars === 'E') return {type: 'cursor', direction: 'nextLine', count: 1}
  return {type: 'unknown', sequence: `${ESC}${chars}`}
}
