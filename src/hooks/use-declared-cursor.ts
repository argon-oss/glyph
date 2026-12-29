/**
 * `useDeclaredCursor`: declare the cursor position/visibility for the frame.
 *
 * Invariant: calls `setCursor(cursor)` when the declaration changes and
 * clears it to `null` on unmount. `null` means no cursor is declared (the
 * session hides it). The component itself never has to know the frame.
 */
import {useEffect, useRef} from 'react'
import {useTerminalContext} from '../components/index.ts'
import type {Cursor} from '../frame/index.ts'

export function useDeclaredCursor(cursor: Cursor | null): void {
  const terminal = useTerminalContext()
  const setCursor = useRef(terminal.setCursor)
  setCursor.current = terminal.setCursor
  const x = cursor?.x ?? null
  const y = cursor?.y ?? null
  const visible = cursor?.visible ?? null
  useEffect(() => {
    setCursor.current(x === null || y === null || visible === null ? null : {x, y, visible})
  }, [x, y, visible])
  useEffect(
    () => () => {
      setCursor.current(null)
    },
    [],
  )
}
