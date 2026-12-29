/**
 * `useDeclaredCursor`: declare the cursor position/visibility for the frame.
 *
 * Invariant: holds a cursor claim on the terminal context for the whole
 * mount: the cursor is set on mount, updated when it changes, and the claim
 * is released on unmount. Claims are ordered by tree position in the terminal
 * context (a descendant overrides its ancestor, a later sibling overrides an
 * earlier one), so unmounting one declarer restores the cursor of the highest
 * remaining live declarer, or `null` (no cursor declared; the session hides
 * it) when none remains. The component itself never has to know the frame.
 */
import type {Cursor} from '../frame/index.ts'
import {useTerminalClaim} from '../components/index.ts'

function cursorKey(cursor: Cursor | null): string {
  return cursor === null ? 'null' : `${cursor.x},${cursor.y},${cursor.visible ? 1 : 0}`
}

export function useDeclaredCursor(cursor: Cursor | null): void {
  useTerminalClaim((terminal, value, order) => terminal.claimCursor(value, order), cursor, cursorKey(cursor))
}
