/**
 * `useTerminalFocus`: whether the terminal window currently has focus.
 *
 * Invariant: subscribes through `TerminalContext.subscribeFocus` and reads
 * the current value from the context; a focus change rerenders the consumer.
 * Throws `glyph: useTerminal must be used within a glyph app` without a
 * terminal provider.
 */
import {useSyncExternalStore} from 'react'
import {useTerminalContext, type TerminalFocus} from '../components/index.ts'

export function useTerminalFocus(): TerminalFocus {
  const terminal = useTerminalContext()
  return useSyncExternalStore(terminal.subscribeFocus, () => terminal.focus, () => terminal.focus)
}
