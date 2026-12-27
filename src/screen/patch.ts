/**
 * The patch vocabulary produced by diffing two screens.
 *
 * A patch is a value, not a string: serialization lives in `frame/`.
 */

import type {TextStyle} from '../termio/index.ts'

export type TextPatch = {
  readonly type: 'text'
  readonly x: number
  readonly y: number
  readonly text: string
  readonly style: TextStyle
  readonly hyperlink: string | undefined
}

export type CursorPatch = {
  readonly type: 'cursor'
  readonly x: number
  readonly y: number
  readonly visible: boolean
}

export type ClearPatch = {
  readonly type: 'clear'
  readonly reason: 'resize' | 'offscreen' | 'clear' | 'first-frame'
}

export type Patch = TextPatch | CursorPatch | ClearPatch
