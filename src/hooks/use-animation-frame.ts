/**
 * `useAnimationFrame`: call `callback(timestampMs)` once per animation frame.
 *
 * Invariant: each frame is requested through the timing context after the
 * previous callback returns, so at most one frame callback is pending; the
 * pending frame is cancelled on unmount. The latest callback closure is used
 * without restarting the loop.
 */
import {useEffect, useRef} from 'react'
import {useTimingContext} from '../components/index.ts'

export type AnimationFrameCallback = (timestampMs: number) => void

export function useAnimationFrame(callback: AnimationFrameCallback): void {
  const timing = useTimingContext()
  const callbackRef = useRef(callback)
  callbackRef.current = callback
  const requestFrame = useRef(timing.requestAnimationFrame)
  requestFrame.current = timing.requestAnimationFrame
  const cancelFrame = useRef(timing.cancelAnimationFrame)
  cancelFrame.current = timing.cancelAnimationFrame

  useEffect(() => {
    let active = true
    let pending: number | null = null
    const step = (timestampMs: number): void => {
      pending = null
      callbackRef.current(timestampMs)
      if (active) pending = requestFrame.current(step)
    }
    pending = requestFrame.current(step)
    return () => {
      active = false
      if (pending !== null) cancelFrame.current(pending)
    }
  }, [])
}
