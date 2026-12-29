/**
 * `useSearchHighlight`: set the active search highlight while mounted.
 *
 * Invariant: `setSearchHighlight(query)` is called when the query changes and
 * `setSearchHighlight(null)` clears it on unmount. Returns the current
 * highlight as computed by the session (`{query, matchCount}`) so a consumer
 * can render "3 matches" without recomputing it; `null` means no highlight.
 */
import {useEffect, useRef} from 'react'
import {useTerminalContext, type SearchHighlight} from '../components/index.ts'

export function useSearchHighlight(query: string | null): SearchHighlight | null {
  const terminal = useTerminalContext()
  const setSearchHighlight = useRef(terminal.setSearchHighlight)
  setSearchHighlight.current = terminal.setSearchHighlight
  useEffect(() => {
    setSearchHighlight.current(query)
  }, [query])
  useEffect(
    () => () => {
      setSearchHighlight.current(null)
    },
    [],
  )
  return terminal.searchHighlight
}
