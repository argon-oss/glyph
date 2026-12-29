/**
 * `useTerminalViewport`: the current terminal size in cells.
 *
 * Invariant: the value comes from the terminal context and rerenders the
 * consumer when the session reports a resize.
 */
import {useTerminalContext} from '../components/index.ts'
import type {Size} from '../layout/index.ts'

export function useTerminalViewport(): Size {
  return useTerminalContext().viewport
}
