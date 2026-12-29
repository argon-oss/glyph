/**
 * `useSelection`: the current text selection.
 *
 * Invariant: returns the selection context value; a provider that changes
 * the selection rerenders the consumer. Throws `glyph: useSelection must be
 * used within a glyph app` when no selection provider is mounted.
 */
import {useSelectionContext} from '../components/index.ts'
import type {SelectionContextValue} from '../components/index.ts'

export function useSelection(): SelectionContextValue {
  return useSelectionContext()
}
