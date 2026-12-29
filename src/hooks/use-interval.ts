/**
 * `useInterval`: call `callback` every `delayMs` milliseconds.
 *
 * Invariant: the timer lives in the session's timing context (the hooks
 * layer may not call timers directly), one timer exists per active delay, a
 * `null` delay pauses it, and unmount or a delay change cancels the previous
 * timer. The callback is read through a ref so a new closure does not restart
 * the interval. An active delay must be a finite non-negative number (`0` is
 * the earliest possible interval; the timing context defines its granularity);
 * any other value throws RangeError at the hook boundary before a timer is
 * requested, because a negative, NaN or infinite delay has no interval
 * meaning.
 */
import {useEffect, useRef} from 'react'
import {useTimingContext} from '../components/index.ts'

export function useInterval(callback: () => void, delayMs: number | null): void {
  const timing = useTimingContext()
  if (delayMs !== null && (!Number.isFinite(delayMs) || delayMs < 0)) {
    throw new RangeError(`glyph: useInterval delay must be a finite non-negative number or null, got ${String(delayMs)}`)
  }
  const callbackRef = useRef(callback)
  callbackRef.current = callback
  const scheduleInterval = useRef(timing.scheduleInterval)
  scheduleInterval.current = timing.scheduleInterval
  const cancelInterval = useRef(timing.cancelInterval)
  cancelInterval.current = timing.cancelInterval

  useEffect(() => {
    if (delayMs === null) return undefined
    const handle = scheduleInterval.current(() => {
      callbackRef.current()
    }, delayMs)
    return () => {
      cancelInterval.current(handle)
    }
  }, [delayMs])
}
