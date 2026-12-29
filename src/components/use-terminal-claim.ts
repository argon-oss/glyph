/**
 * `useTerminalClaim`: own one terminal-state slot while mounted.
 *
 * Invariant: the hook claims the slot once at mount with its current value,
 * updates only its own claim when the value changes (value equality is
 * decided by the caller-supplied `key`; an unchanged key never resends), and
 * releases the claim on unmount. The terminal context stacks claims in mount
 * order: the most recent live claim owns the slot, and releasing a claim
 * restores the previous live claim's latest value, or the pre-mount value
 * when no claim remains. Two components using the same terminal feature
 * therefore never clear each other's state.
 */
import {useEffect, useRef} from 'react'
import type {TerminalClaim, TerminalContextValue} from './contexts.ts'
import {useTerminalContext} from './require-context.ts'

export function useTerminalClaim<T>(
  claim: (terminal: TerminalContextValue, value: T) => TerminalClaim<T>,
  value: T,
  key: string,
): void {
  const terminal = useTerminalContext()
  const claimRef = useRef(claim)
  claimRef.current = claim
  const terminalRef = useRef(terminal)
  terminalRef.current = terminal
  const valueRef = useRef(value)
  valueRef.current = value
  const keyRef = useRef(key)
  const held = useRef<TerminalClaim<T> | null>(null)

  // The claim lives for the whole mount; value changes go through the effect
  // below, so this effect deliberately has no dependencies.
  useEffect(() => {
    const created = claimRef.current(terminalRef.current, valueRef.current)
    held.current = created
    return () => {
      held.current = null
      created.release()
    }
  }, [])

  useEffect(() => {
    if (Object.is(keyRef.current, key)) return
    keyRef.current = key
    held.current?.update(valueRef.current)
  }, [key])
}
