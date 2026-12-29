/**
 * `<AlternateScreen>`: renders its children on the terminal's alternate
 * screen while mounted.
 *
 * Invariant: the component never writes escape bytes. It holds an
 * alternate-screen claim on the terminal context for the whole mount: on
 * mount the claim switches the screen on, and on unmount the claim is
 * released, which restores the previous live claim or the pre-mount state.
 * Claims are ordered by tree position in the terminal context (a descendant
 * overrides its ancestor, a later sibling overrides an earlier one), so two
 * mounted `AlternateScreen` components do not turn the screen off for each
 * other.
 * The children are rendered through a React Fragment so the component adds
 * no layout box of its own.
 */
import {Fragment, createElement, useEffect, useRef} from 'react'
import type {ReactElement, ReactNode} from 'react'
import {assertKnownProps} from './props.ts'
import {useTerminalContext} from './require-context.ts'

export type AlternateScreenProps = {
  children?: ReactNode
}

const ALTERNATE_SCREEN_PROP_NAMES: ReadonlySet<string> = new Set(['children'])

export function AlternateScreen(props: AlternateScreenProps): ReactElement {
  assertKnownProps('AlternateScreen', ALTERNATE_SCREEN_PROP_NAMES, props)
  const terminal = useTerminalContext()
  const setter = useRef(terminal.claimAlternateScreen)
  setter.current = terminal.claimAlternateScreen
  // The rank is taken during render so the first-render order is kept for the
  // whole mount; an ancestor renders before its descendants.
  const orderRef = useRef<number | null>(null)
  if (orderRef.current === null) orderRef.current = terminal.nextOrder()
  const order = orderRef.current
  useEffect(() => {
    const claim = setter.current(true, order)
    return () => {
      claim.release()
    }
  }, [])
  return createElement(Fragment, null, props.children)
}
