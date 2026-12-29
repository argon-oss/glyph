/**
 * Stacked terminal-state slots behind `TerminalContext`.
 *
 * Invariant: a slot has a base value (the pre-mount state) and an ordered
 * stack of claims. The visible value is the top claim's value, or the base
 * when the stack is empty. `claim(value)` pushes a claim; `update(value)`
 * changes only that claim's value and publishes it only while the claim is on
 * top; `release()` removes only that claim and publishes the newly visible
 * value only when the released claim was on top. Releasing twice is a no-op.
 * Non-top updates are not published early: when the claim becomes top on a
 * later release, `publish` sends its latest value then, so a session never
 * sees a hidden claim overwrite the current owner.
 */
import type {TerminalClaim} from './contexts.ts'

export type TerminalSlot<T> = {
  /** The value currently visible to consumers. */
  get(): T
  /** Push a claim owned by the caller; the caller must `release()` it on unmount. */
  claim(value: T): TerminalClaim<T>
}

type Entry<T> = {
  value: T
  readonly claim: TerminalClaim<T>
}

export function createTerminalSlot<T>(base: T, publish: (value: T) => void): TerminalSlot<T> {
  const entries: Entry<T>[] = []
  let published: T = base
  const visible = (): T => {
    const top = entries[entries.length - 1]
    return top === undefined ? base : top.value
  }
  const publishValue = (next: T): void => {
    if (Object.is(published, next)) return
    published = next
    publish(next)
  }
  const isTop = (entry: Entry<T>): boolean => entries[entries.length - 1] === entry
  return {
    get: visible,
    claim(value) {
      const entry: Entry<T> = {
        value,
        claim: {
          update(next) {
            if (Object.is(entry.value, next)) return
            entry.value = next
            if (isTop(entry)) publishValue(next)
          },
          release() {
            const index = entries.indexOf(entry)
            if (index === -1) return
            entries.splice(index, 1)
            if (index === entries.length) publishValue(visible())
          },
        },
      }
      entries.push(entry)
      publishValue(entry.value)
      return entry.claim
    },
  }
}
