/**
 * `useTerminalClaim`: own one terminal-state slot while mounted.
 *
 * Invariant: the hook claims the slot once at mount with its current value,
 * updates only its own claim when the value changes (value equality is
 * decided by the caller-supplied `key`; an unchanged key never resends), and
 * releases the claim on unmount. The terminal context orders claims by the
 * tree-position rank allocated here during render: a mounted descendant's
 * claim overrides its ancestor's (React runs the descendant's effect first,
 * but the ancestor rendered first and so has the lower rank), a later sibling
 * overrides an earlier one, and releasing a claim restores the highest
 * remaining live claim's latest value, or the pre-mount value when no claim
 * remains. Two components using the same terminal feature therefore never
 * clear each other's state.
 */
import {useEffect, useRef} from 'react'
import type {TerminalClaim, TerminalContextValue} from './contexts.ts'
import {useTerminalContext} from './require-context.ts'

export function useTerminalClaim<T>(
  claim: (terminal: TerminalContextValue, value: T, order: number) => TerminalClaim<T>,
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
  // The rank is allocated during the render that mounts the owner: effects
  // run child-first, so only render order puts a descendant above its
  // ancestor. The ref keeps the first render's rank for the whole mount.
  const orderRef = useRef<number | null>(null)
  if (orderRef.current === null) orderRef.current = terminal.nextOrder()
  const order = orderRef.current

  // The claim lives for the whole mount; value changes go through the effect
  // below, so this effect deliberately has no dependencies.
  useEffect(() => {
    const created = claimRef.current(terminalRef.current, valueRef.current, order)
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
