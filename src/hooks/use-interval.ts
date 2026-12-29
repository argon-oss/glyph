/**
 * `useInterval`: call `callback` every `delayMs` milliseconds.
 *
 * Invariant: the timer lives in the session's timing context (the hooks
 * layer may not call timers directly), one timer exists per active delay, a
 * `null` delay pauses it, and unmount or a delay change cancels the previous
 * timer. The callback is read through a ref so a new closure does not restart
 * the interval.
 */
import {useEffect, useRef} from 'react'
import {useTimingContext} from '../components/index.ts'

export function useInterval(callback: () => void, delayMs: number | null): void {
  const timing = useTimingContext()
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
