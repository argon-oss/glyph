/**
 * `useTabStatus`: set the terminal tab status (OSC 21337) while mounted.
 *
 * Invariant: `setTabStatus(status)` is called when the value changes and
 * `setTabStatus(null)` clears it on unmount. Each field follows the termio
 * tristate: absent leaves the field unchanged, `null` clears it, a value sets
 * it. The terminal context owns the escape sequence.
 */
import {useEffect, useRef} from 'react'
import {useTerminalContext, type TabStatus} from '../components/index.ts'

export function useTabStatus(status: TabStatus | null): void {
  const terminal = useTerminalContext()
  const setTabStatus = useRef(terminal.setTabStatus)
  setTabStatus.current = terminal.setTabStatus
  const indicator = status?.indicator ?? null
  const text = status?.status ?? null
  const statusColor = status?.statusColor ?? null
  useEffect(() => {
    if (indicator === null && text === null && statusColor === null) {
      setTabStatus.current(null)
      return
    }
    setTabStatus.current({
      ...(indicator === null ? {} : {indicator}),
      ...(text === null ? {} : {status: text}),
      ...(statusColor === null ? {} : {statusColor}),
    })
  }, [indicator, text, statusColor])
  useEffect(
    () => () => {
      setTabStatus.current(null)
    },
    [],
  )
}
