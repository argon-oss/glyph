/**
 * Composing one frame's patch list: the single place where a clear
 * decision, a diff and a cursor change become the patches a frame is
 * serialized from.
 *
 * Invariants:
 * - The clear decision and the patches never diverge: `frame.clear` is the
 *   `shouldClearScreen` result and, when it is not `null`, the first patch
 *   is the matching `clear` patch. Diagnostics derive the reason from that
 *   patch, so `fullRepaint` always describes the bytes actually emitted.
 * - After a clear the diff runs against an undefined base (the terminal
 *   was just erased); otherwise it runs against the previous screen.
 * - Every text patch is clipped to `next.viewport`: serialization must
 *   never address a cell outside the terminal. Patches on rows outside the
 *   viewport, or starting at or past its right edge, are skipped whole;
 *   a patch crossing the right edge is cut at a grapheme-cluster boundary
 *   (a wide cluster that does not fit is dropped whole, never split) and
 *   dropped entirely when nothing remains.
 * - The cursor is normalized to the viewport here, and the normalized
 *   value is what lands in both `frame.cursor` and any `cursor` patch, so
 *   serialization never emits a position outside the terminal: with a
 *   non-positive viewport dimension the cursor is hidden at the origin,
 *   otherwise x/y are clamped into the viewport and visibility is kept.
 * - A `cursor` patch is emitted only when there is no previous frame or
 *   the normalized cursor differs from `prev.cursor` as given (x, y or
 *   visible).
 */

import {diff} from '../screen/index.ts'
import type {Patch} from '../screen/index.ts'
import {stringWidth} from '../text/index.ts'
import type {ClearReason, Cursor, Frame} from './model.ts'
import {shouldClearScreen} from './model.ts'

const SEGMENTER = new Intl.Segmenter('en', {granularity: 'grapheme'})

export type FramePlan = {
  readonly frame: Frame
  readonly patches: readonly Patch[]
}

/**
 * Cut `text` to at most `columns` display columns by grapheme cluster:
 * a cluster that does not fit whole (including a wide cluster at the
 * edge) is dropped together with everything after it.
 */
function cutToColumns(text: string, columns: number): string {
  let used = 0
  let cut = ''
  for (const {segment} of SEGMENTER.segment(text)) {
    const width = stringWidth(segment)
    if (used + width > columns) break
    cut += segment
    used += width
  }
  return cut
}

/** Normalize a cursor into the viewport; a non-positive viewport hides it. */
function normalizeCursor(cursor: Cursor, viewport: Frame['viewport']): Cursor {
  if (viewport.width <= 0 || viewport.height <= 0) return {x: 0, y: 0, visible: false}
  return {
    x: Math.min(Math.max(0, cursor.x), viewport.width - 1),
    y: Math.min(Math.max(0, cursor.y), viewport.height - 1),
    visible: cursor.visible,
  }
}

/** Clip one text patch to the viewport; `null` when nothing remains inside. */
function clipTextPatch(
  patch: Extract<Patch, {type: 'text'}>,
  viewport: Frame['viewport'],
): Extract<Patch, {type: 'text'}> | null {
  // `x < 0` never comes out of today's diff; skipped defensively so a
  // patch can never address a cell left of the terminal.
  if (patch.x < 0 || patch.y < 0 || patch.y >= viewport.height || patch.x >= viewport.width) return null
  if (patch.x + stringWidth(patch.text) <= viewport.width) return patch
  const text = cutToColumns(patch.text, viewport.width - patch.x)
  if (text === '') return null
  return {...patch, text}
}

/** Decide the clear, diff against the previous frame, and place the clear and cursor patches. */
export function planFrame(prev: Frame | undefined, next: Omit<Frame, 'clear'>): FramePlan {
  const clearReason: ClearReason | null = shouldClearScreen(prev, next)
  const cursor = normalizeCursor(next.cursor, next.viewport)
  const frame: Frame = {...next, cursor, clear: clearReason}
  const patches: Patch[] = []
  if (clearReason !== null) patches.push({type: 'clear', reason: clearReason})
  const base = clearReason !== null || prev === undefined ? undefined : prev.screen
  for (const patch of diff(base, next.screen)) {
    if (patch.type !== 'text') {
      patches.push(patch)
      continue
    }
    const clipped = clipTextPatch(patch, next.viewport)
    if (clipped !== null) patches.push(clipped)
  }
  if (
    prev === undefined ||
    prev.cursor.x !== cursor.x ||
    prev.cursor.y !== cursor.y ||
    prev.cursor.visible !== cursor.visible
  ) {
    patches.push({type: 'cursor', x: cursor.x, y: cursor.y, visible: cursor.visible})
  }
  return {frame, patches}
}
