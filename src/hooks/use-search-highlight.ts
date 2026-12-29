/**
 * `useSearchHighlight`: set the active search highlight while mounted.
 *
 * Invariant: holds a search-highlight claim on the terminal context for the
 * whole mount: the query is set on mount, updated when it changes, and the
 * claim is released on unmount. Claims are stacked in mount order by the
 * terminal context, so unmounting one owner restores the query of the most
 * recent live owner, or clears the highlight when none remains. Returns the
 * current highlight as computed by the session (`{query, matchCount}`) so a
 * consumer can render "3 matches" without recomputing it; `null` means no
 * highlight.
 */
import {useTerminalClaim, useTerminalContext, type SearchHighlight} from '../components/index.ts'

export function useSearchHighlight(query: string | null): SearchHighlight | null {
  useTerminalClaim((terminal, value, order) => terminal.claimSearchHighlight(value, order), query, JSON.stringify(query))
  return useTerminalContext().searchHighlight
}
