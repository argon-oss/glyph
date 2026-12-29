/**
 * `useTerminalTitle`: set the terminal window title while the component is
 * mounted.
 *
 * Invariant: `setTitle(title)` is called when the title changes and the title
 * that was set before this hook mounted is restored on unmount. `null` asks
 * the terminal for its default title. The component never writes escape
 * bytes; the terminal context owns the encoding.
 */
import {useEffect, useRef, useState} from 'react'
import {useTerminalContext} from '../components/index.ts'

export function useTerminalTitle(title: string | null): void {
  const terminal = useTerminalContext()
  // Captured once at mount so terminal state updates (including this hook's
  // own setTitle) never resubscribe or re-capture the restore value.
  const [previous] = useState(() => terminal.title)
  const setTitle = useRef(terminal.setTitle)
  setTitle.current = terminal.setTitle
  useEffect(() => {
    setTitle.current(title)
  }, [title])
  useEffect(
    () => () => {
      setTitle.current(previous)
    },
    [previous],
  )
}
