/**
 * `useHasSelection`: whether the terminal currently has a text selection.
 *
 * Invariant: a boolean view of the selection context; a provider that
 * changes the selection rerenders the consumer.
 */
import {useSelectionContext} from '../components/index.ts'

export function useHasSelection(): boolean {
  return useSelectionContext().hasSelection
}
