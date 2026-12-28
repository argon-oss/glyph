/**
 * Renderer-owned microtask queue (passed to React as `scheduleMicrotask`).
 *
 * React schedules its root-schedule microtask through the host config. In a
 * terminal renderer a transition must be admissible inside the same call
 * stack that produced it, so the renderer keeps the queued microtasks in an
 * explicit queue and `drain()` runs them on demand (the session does this at
 * the end of an event). If nobody drains, the queued `queueMicrotask` runs
 * them at the normal microtask checkpoint, so React's scheduling is unchanged.
 */
export type MicrotaskQueue = {
  readonly schedule: (fn: () => unknown) => void
  /** Run every queued microtask now; a no-op when nothing is queued. */
  readonly drain: () => void
}

export function createMicrotaskQueue(): MicrotaskQueue {
  const pending: (() => unknown)[] = []
  let scheduled = false

  const drain = (): void => {
    if (!scheduled) return
    scheduled = false
    while (pending.length > 0) {
      const next = pending.shift()
      if (next !== undefined) next()
    }
  }

  return {
    schedule(fn) {
      pending.push(fn)
      if (scheduled) return
      scheduled = true
      queueMicrotask(drain)
    },
    drain,
  }
}
