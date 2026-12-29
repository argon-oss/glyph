/**
 * `useTabStatus`: set the terminal tab status (OSC 21337) while mounted.
 *
 * Invariant: holds a tab-status claim on the terminal context for the whole
 * mount: the status is set on mount, updated when it changes, and the claim
 * is released on unmount. Claims are stacked in mount order by the terminal
 * context, so unmounting one owner restores the status of the most recent
 * live owner, or `null` (cleared) when none remains. Each field follows the
 * termio tristate: absent leaves the field unchanged, `null` clears it, a
 * value sets it. The terminal context owns the escape sequence.
 */
import type {TabStatus} from '../components/index.ts'
import {useTerminalClaim} from '../components/index.ts'

function tabStatusKey(status: TabStatus | null): string {
  return JSON.stringify([status?.indicator ?? null, status?.status ?? null, status?.statusColor ?? null])
}

export function useTabStatus(status: TabStatus | null): void {
  useTerminalClaim((terminal, value) => terminal.claimTabStatus(value), status, tabStatusKey(status))
}
