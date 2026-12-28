/**
 * Renderer-owned microtask queue (passed to React as `scheduleMicrotask`).
 *
 * React schedules its root-schedule microtask through the host config. In a
 * terminal renderer a transition must be admissible inside the same call
 * stack that produced it, so the renderer keeps the queued microtasks in an
 * explicit queue and `drain()` runs them on demand (the session does this at
 * the end of an event). If nobody drains, the queued `queueMicrotask` runs
 * them at the normal microtask checkpoint, so React's scheduling is unchanged.
 *
 * Invariant: a throwing callback never strands the rest of the queue. The
 * throwing callback is consumed, the remainder is rescheduled on a native
 * microtask, and the error propagates to the drainer. When nobody drains
 * manually, that propagation happens inside the native microtask drain and
 * escapes as an uncaught exception.
 */
export type MicrotaskQueue = {
  readonly schedule: (fn: () => unknown) => void
  /** Run every queued microtask now; reports whether anything ran. */
  readonly drain: () => boolean
  /** How many callbacks are still queued. */
  readonly size: () => number
}

export function createMicrotaskQueue(): MicrotaskQueue {
  const pending: (() => unknown)[] = []
  let scheduled = false

  const drain = (): boolean => {
    if (!scheduled) return false
    scheduled = false
    let ran = false
    try {
      while (pending.length > 0) {
        const next = pending.shift()
        if (next !== undefined) {
          ran = true
          next()
        }
      }
    } catch (error) {
      if (pending.length > 0 && !scheduled) {
        scheduled = true
        queueMicrotask(drain)
      }
      throw error
    }
    return ran
  }

  return {
    schedule(fn) {
      pending.push(fn)
      if (scheduled) return
      scheduled = true
      queueMicrotask(drain)
    },
    drain,
    size: () => pending.length,
  }
}
