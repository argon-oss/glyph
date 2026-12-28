/**
 * Serializing a frame and its patches to ANSI bytes.
 *
 * Invariants:
 * - Emission is minimal: absolute `CUP` (`ESC[row;colH`, 1-based) for each
 *   text patch, OSC 8 hyperlink open/close only on a hyperlink change, and
 *   `styleToSgr` transitions only on a style change (`prefix` of the new
 *   style when it is not default, `suffix` of the old style when it
 *   returns to default). Every prefix starts from the default style, so a
 *   transition never depends on what preceded it.
 * - A `clear` patch closes the hyperlink and resets the style, then emits
 *   `ESC[2J ESC[H` (erase display, home cursor).
 * - After the patches, the active style is returned to default and the
 *   hyperlink closed. Then the final cursor is emitted: `ESC[?25h` plus
 *   absolute `CUP` when visible, `ESC[?25l` without a move when hidden. The
 *   final cursor is the last `cursor` patch in `patches`, or `frame.cursor`
 *   when there is none.
 * - `frame.clear` is metadata for diagnostics; erase bytes are emitted only
 *   for a `clear` patch in the list. `planFrame` composes that patch list
 *   (clear decision, diff, cursor), so a planned frame's erase bytes and its
 *   `frame.clear` never diverge. No trailing newline.
 * - A frame's output starts and ends with default style and no hyperlink,
 *   so consecutive frames are independent and the bytes are deterministic
 *   for a given `(frame, patches)`.
 */

import {defaultStyle, stylesEqual} from '../termio/index.ts'
import type {TextStyle} from '../termio/index.ts'
import {styleToSgr} from '../text/index.ts'
import type {Patch} from '../screen/index.ts'
import type {Cursor, Frame} from './model.ts'

const ESC = '\u001B'
const ERASE_SCREEN = `${ESC}[2J`
const CURSOR_HOME = `${ESC}[H`
const CURSOR_SHOW = `${ESC}[?25h`
const CURSOR_HIDE = `${ESC}[?25l`
const LINK_CLOSE = `${ESC}]8;;${ESC}\\`

function linkOpen(uri: string): string {
  return `${ESC}]8;;${uri}${ESC}\\`
}

function moveTo(x: number, y: number): string {
  return `${ESC}[${y + 1};${x + 1}H`
}

/** Mutable emission state while walking the patch list. */
type Emission = {
  out: string
  style: TextStyle
  link: string | undefined
}

/** Return the active style and hyperlink to their defaults. */
function closeDecorations(state: Emission): void {
  state.out += styleToSgr(state.style).suffix
  if (state.link !== undefined) state.out += LINK_CLOSE
  state.style = defaultStyle()
  state.link = undefined
}

function emitText(state: Emission, patch: Extract<Patch, {type: 'text'}>): void {
  state.out += moveTo(patch.x, patch.y)
  if (patch.hyperlink !== state.link) {
    if (state.link !== undefined) state.out += LINK_CLOSE
    if (patch.hyperlink !== undefined) state.out += linkOpen(patch.hyperlink)
    state.link = patch.hyperlink
  }
  if (!stylesEqual(patch.style, state.style)) {
    state.out += styleToSgr(patch.style).prefix
    if (stylesEqual(patch.style, defaultStyle())) {
      // The prefix of the default style is empty; the old suffix resets.
      state.out += styleToSgr(state.style).suffix
    }
    state.style = patch.style
  }
  state.out += patch.text
}

function emitCursor(cursor: Cursor): string {
  return cursor.visible ? CURSOR_SHOW + moveTo(cursor.x, cursor.y) : CURSOR_HIDE
}

/** ANSI bytes for `frame` with `patches` applied in order. */
export function serializeFrame(frame: Frame, patches: readonly Patch[]): string {
  const state: Emission = {out: '', style: defaultStyle(), link: undefined}
  let cursor: Cursor = frame.cursor
  for (const patch of patches) {
    switch (patch.type) {
      case 'clear':
        closeDecorations(state)
        state.out += ERASE_SCREEN + CURSOR_HOME
        break
      case 'text':
        emitText(state, patch)
        break
      case 'cursor':
        cursor = patch
        break
    }
  }
  closeDecorations(state)
  state.out += emitCursor(cursor)
  return state.out
}
