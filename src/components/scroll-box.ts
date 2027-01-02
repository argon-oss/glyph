/**
 * `<ScrollBox>`: a window over a vertical list of rows.
 *
 * Invariant: the box owns one integer scroll offset, clamped to
 * `[0, max(0, rowCount - height)]` on every render and on every scroll
 * request. Only the visible rows are rendered as children, so the window is
 * exact without any clip offset: the engine has no scroll offset, and the
 * box's own layout node clips its children to its content box (`overflow:
 * hidden`), so a row taller than the window (wrapped text) is cut at the
 * box's bottom edge instead of painting over following siblings. Up/Down
 * move one row and PageUp/PageDown move `height` rows on a fresh key press
 * (releases and auto-repeats are ignored) while the box or one of its
 * descendants holds focus. The user's input handlers are forwarded to the
 * host box; `onKeyDown` runs before the scroll logic and can cancel it with
 * `preventDefault()`.
 */
import {Children, useState} from 'react'
import type {ReactElement, ReactNode, Ref} from 'react'
import type {DOMElement} from '../dom/index.ts'
import type {KeyboardEvent} from '../input/index.ts'
import type {LayoutStyle} from '../layout/index.ts'
import {BOX_PROP_NAMES} from './box.ts'
import {host} from './host.ts'
import {
  assertKnownProps,
  boxStyleOf,
  composeStyle,
  handlerPropsOf,
  keyIsPress,
  layoutOf,
  type BorderProps,
  type InputHandlers,
} from './props.ts'

export type ScrollBoxProps = Omit<BorderProps & LayoutStyle, 'height'> & {
  /** Height of the visible window in rows; a positive integer. */
  height: number
  children?: ReactNode
  /** Defaults to 0; pass -1 or another value to change focus order. */
  tabIndex?: number
  autoFocus?: boolean
  /** React 19 ref-as-prop: receives this box's `DOMElement` (the host instance). */
  ref?: Ref<DOMElement>
} & InputHandlers

const SCROLLBOX_PROP_NAMES: ReadonlySet<string> = new Set([
  'children',
  'height',
  'tabIndex',
  'autoFocus',
  ...BOX_PROP_NAMES,
])

type ScrollAction = 'up' | 'down' | 'page-up' | 'page-down'

function actionOf(key: string): ScrollAction | null {
  switch (key) {
    case 'up':
      return 'up'
    case 'down':
      return 'down'
    case 'pageup':
      return 'page-up'
    case 'pagedown':
      return 'page-down'
    default:
      return null
  }
}

function nextOffset(offset: number, action: ScrollAction, height: number, maxOffset: number): number {
  const delta = action === 'up' ? -1 : action === 'down' ? 1 : action === 'page-up' ? -height : height
  return Math.max(0, Math.min(maxOffset, offset + delta))
}

export function ScrollBox(props: ScrollBoxProps): ReactElement {
  assertKnownProps('ScrollBox', SCROLLBOX_PROP_NAMES, props)
  if (!Number.isInteger(props.height) || props.height < 1) {
    throw new RangeError(`glyph: <ScrollBox> "height" must be a positive integer, got ${String(props.height)}`)
  }
  const height = props.height
  const rows = Children.toArray(props.children)
  const maxOffset = Math.max(0, rows.length - height)
  const [rawOffset, setOffset] = useState(0)
  const offset = Math.max(0, Math.min(maxOffset, rawOffset))
  const userOnKeyDown = props.onKeyDown

  const onKeyDown = (event: KeyboardEvent): void => {
    userOnKeyDown?.(event)
    if (event.defaultPrevented || !keyIsPress(event)) return
    const action = actionOf(event.key)
    if (action === null) return
    event.preventDefault()
    setOffset((current) => nextOffset(Math.max(0, Math.min(maxOffset, current)), action, height, maxOffset))
  }

  const style = composeStyle({...layoutOf(props), height, overflow: 'hidden'}, boxStyleOf(props))
  return host(
    'glyph-box',
    {
      ...(style === undefined ? {} : {style}),
      tabIndex: props.tabIndex ?? 0,
      ...(props.autoFocus === undefined ? {} : {autoFocus: props.autoFocus}),
      ...(props.ref === undefined ? {} : {ref: props.ref}),
      ...handlerPropsOf(props),
      onKeyDown,
    },
    rows.slice(offset, offset + height),
  )
}
