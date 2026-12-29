/**
 * `<Button>`: a focusable, pressable box.
 *
 * Invariant: activates its `onPress` callback on a left click anywhere in
 * its painted box (the click bubbles from the hit child to the box), and on a
 * key press of Enter or Space while it holds focus. Key releases and
 * auto-repeats (kitty event types 3 and 2) are ignored, so one press is one
 * activation. Focus arrives through `tabIndex`
 * (default 0) and `autoFocus`; the host's `onClick`/`onKeyDown` handlers do
 * the work, so the component needs no hook and no session capability.
 *
 * There is no accessibility tree in glyph, so there is no separate label
 * prop: the children are the button's content and its label.
 */
import type {ReactElement, ReactNode} from 'react'
import type {ClickEvent, KeyboardEvent} from '../input/index.ts'
import type {LayoutStyle} from '../layout/index.ts'
import {host} from './host.ts'
import {keyIsPress} from './props.ts'
import {
  BORDER_PROP_NAMES,
  LAYOUT_PROP_NAMES,
  assertKnownProps,
  boxStyleOf,
  composeStyle,
  layoutOf,
  type BorderProps,
} from './props.ts'

export type ButtonProps = BorderProps &
  LayoutStyle & {
    children?: ReactNode
    /** Defaults to 0; pass -1 or another value to change focus order. */
    tabIndex?: number
    autoFocus?: boolean
    /** Called on click and on Enter/Space while focused. */
    onPress: () => void
  }

const BUTTON_PROP_NAMES: ReadonlySet<string> = new Set([
  'children',
  'tabIndex',
  'autoFocus',
  'onPress',
  ...LAYOUT_PROP_NAMES,
  ...BORDER_PROP_NAMES,
])

function isActivationKey(event: KeyboardEvent): boolean {
  return event.key === 'return' || event.key === ' ' || event.key === 'space'
}

export function Button(props: ButtonProps): ReactElement {
  assertKnownProps('Button', BUTTON_PROP_NAMES, props)
  if (typeof props.onPress !== 'function') {
    throw new TypeError('glyph: <Button> requires an "onPress" function')
  }
  const style = composeStyle(layoutOf(props), boxStyleOf(props))
  const onPress = props.onPress
  const hostProps: Record<string, unknown> = {
    ...(style === undefined ? {} : {style}),
    tabIndex: props.tabIndex ?? 0,
    ...(props.autoFocus === undefined ? {} : {autoFocus: props.autoFocus}),
    onClick: (_event: ClickEvent): void => {
      onPress()
    },
    onKeyDown: (event: KeyboardEvent): void => {
      if (keyIsPress(event) && isActivationKey(event)) {
        event.preventDefault()
        onPress()
      }
    },
  }
  return host('glyph-box', hostProps, props.children)
}
