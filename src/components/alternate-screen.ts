/**
 * `<AlternateScreen>`: renders its children on the terminal's alternate
 * screen while mounted.
 *
 * Invariant: the component never writes escape bytes. It asks the terminal
 * context to switch (`setAlternateScreen(true)`) on mount and restores the
 * state that was active before it mounted on unmount. The children are
 * rendered through a React Fragment so the component adds no layout box of
 * its own.
 */
import {Fragment, createElement, useEffect, useRef, useState} from 'react'
import type {ReactElement, ReactNode} from 'react'
import {useTerminalContext} from './require-context.ts'

export type AlternateScreenProps = {
  children?: ReactNode
}

export function AlternateScreen(props: AlternateScreenProps): ReactElement {
  const terminal = useTerminalContext()
  // Captured once at mount: the terminal context value is rebuilt when any
  // terminal state changes, so the effect must not restart on those updates.
  const [restore] = useState(() => terminal.alternateScreen)
  const setter = useRef(terminal.setAlternateScreen)
  setter.current = terminal.setAlternateScreen
  useEffect(() => {
    setter.current(true)
    return () => {
      setter.current(restore)
    }
  }, [restore])
  return createElement(Fragment, null, props.children)
}
