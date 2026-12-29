/**
 * Stacked terminal-state slots behind `TerminalContext`.
 *
 * Invariant: a slot has a base value (the pre-mount state) and a stack of
 * claims ordered by `order` (a tree-position rank allocated by
 * `nextOrder()`). The visible value is the claim with the highest order, or
 * the base when the stack is empty. `nextOrder()` returns strictly increasing
 * ranks, so a claim created later in tree position overrides earlier ones; an
 * ancestor's effect runs after its descendants' effects, but the ancestor's
 * rank is lower because it was allocated first during render, so a mounted
 * descendant still overrides its ancestor and a later sibling overrides an
 * earlier one. `claim(value, order)` inserts a claim; `update(value)` changes
 * only that claim's value and publishes it only while the claim is on top;
 * `release()` removes only that claim and publishes the newly visible value
 * only when the released claim was on top. Releasing twice is a no-op.
 * Non-top updates are not published early: when the claim becomes top on a
 * later release, `publish` sends its latest value then, so a session never
 * sees a hidden claim overwrite the current owner.
 */
import type {TerminalClaim} from './contexts.ts'

export type TerminalSlot<T> = {
  /** The value currently visible to consumers. */
  get(): T
  /** Allocate the next tree-position rank; strictly increasing. */
  nextOrder(): number
  /**
   * Insert a claim owned by the caller at `order`; the caller must
   * `release()` it on unmount.
   */
  claim(value: T, order: number): TerminalClaim<T>
}

type Entry<T> = {
  value: T
  readonly order: number
  readonly claim: TerminalClaim<T>
}

export function createTerminalSlot<T>(base: T, publish: (value: T) => void): TerminalSlot<T> {
  const entries: Entry<T>[] = []
  let next = 0
  let published: T = base
  const topEntry = (): Entry<T> | undefined => {
    let top: Entry<T> | undefined
    for (const entry of entries) {
      if (top === undefined || entry.order > top.order) top = entry
    }
    return top
  }
  const visible = (): T => {
    const top = topEntry()
    return top === undefined ? base : top.value
  }
  const publishValue = (next: T): void => {
    if (Object.is(published, next)) return
    published = next
    publish(next)
  }
  const isTop = (entry: Entry<T>): boolean => topEntry() === entry
  return {
    get: visible,
    nextOrder() {
      const order = next
      next += 1
      return order
    },
    claim(value, order) {
      if (entries.some((entry) => entry.order === order)) {
        throw new Error(`terminal slot: order ${order} is already claimed`)
      }
      const entry: Entry<T> = {
        value,
        order,
        claim: {
          update(nextValue) {
            if (Object.is(entry.value, nextValue)) return
            entry.value = nextValue
            if (isTop(entry)) publishValue(nextValue)
          },
          release() {
            const index = entries.indexOf(entry)
            if (index === -1) return
            const wasTop = isTop(entry)
            entries.splice(index, 1)
            if (wasTop) publishValue(visible())
          },
        },
      }
      entries.push(entry)
      if (isTop(entry)) publishValue(entry.value)
      return entry.claim
    },
  }
}
