/**
 * `useBoxMetrics`: the painted border-box metrics of a `Box` element.
 *
 * Invariant: the value comes from the session-painted rects through
 * `TerminalContext.getMetrics`, snapshots are cached by value so an
 * unchanged metrics object keeps its identity, and the consumer rerenders
 * only when the metrics actually change (zeros until the first paint).
 */
import {useCallback, useRef, useSyncExternalStore} from 'react'
import type {RefObject} from 'react'
import {useTerminalContext, type BoxMetrics} from '../components/index.ts'
import type {DOMElement} from '../dom/index.ts'

export type {BoxMetrics} from '../components/index.ts'

const ZERO_METRICS: BoxMetrics = {width: 0, height: 0, left: 0, top: 0}

function sameMetrics(a: BoxMetrics, b: BoxMetrics): boolean {
  return a.width === b.width && a.height === b.height && a.left === b.left && a.top === b.top
}

export function useBoxMetrics(ref: RefObject<DOMElement | null>): BoxMetrics {
  const terminal = useTerminalContext()
  const cache = useRef<BoxMetrics>(ZERO_METRICS)
  const getSnapshot = useCallback((): BoxMetrics => {
    const next = terminal.getMetrics(ref.current)
    const previous = cache.current
    if (sameMetrics(previous, next)) return previous
    const fresh: BoxMetrics = {width: next.width, height: next.height, left: next.left, top: next.top}
    cache.current = fresh
    return fresh
  }, [terminal, ref])
  const subscribe = useCallback(
    (listener: () => void) => terminal.subscribeMetrics(listener),
    [terminal],
  )
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
