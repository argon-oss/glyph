/**
 * `useInput`: subscribe to normalized keyboard input from the session.
 *
 * Invariant: while `isActive` (default true) the hook is subscribed to the
 * stdin context's input subscription and, when the terminal supports it,
 * holds raw mode on. Every acquired resource is released on unmount and when
 * the hook becomes inactive, on every path: if subscribing throws, raw mode
 * is released before the error propagates; if unsubscribing throws, raw mode
 * is released in a `finally` before the error propagates. A throw from
 * `setRawMode(true)` itself means raw mode was not acquired: the error
 * propagates and the hook makes no compensating `setRawMode(false)` call.
 * The handler always sees the latest closure through a ref, so changing the
 * callback never resubscribes. Key releases are ignored; only presses and
 * repeats reach the handler.
 */
import {useEffect, useRef} from 'react'
import type {KeyEvent, KeyName, KeyModifiers} from '../input/index.ts'
import {useStdinContext} from '../components/index.ts'

/** The README-compatible key flags passed as the second handler argument. */
export type InputKey = {
  readonly upArrow: boolean
  readonly downArrow: boolean
  readonly leftArrow: boolean
  readonly rightArrow: boolean
  readonly return: boolean
  readonly escape: boolean
  readonly tab: boolean
  readonly backspace: boolean
  readonly delete: boolean
  readonly pageUp: boolean
  readonly pageDown: boolean
  readonly home: boolean
  readonly end: boolean
  readonly insert: boolean
  readonly space: boolean
  readonly ctrl: boolean
  readonly shift: boolean
  readonly meta: boolean
  readonly super: boolean
  readonly name: KeyName | null
  readonly eventType: 1 | 2 | 3
}

export type InputHandler = (input: string, key: InputKey) => void

export type UseInputOptions = {
  /** When false, the hook is unsubscribed and holds no raw mode. Defaults to true. */
  isActive?: boolean
}

export function toInputKey(event: KeyEvent): InputKey {
  const modifiers: KeyModifiers = event.modifiers
  const name = event.name
  return {
    upArrow: name === 'up',
    downArrow: name === 'down',
    leftArrow: name === 'left',
    rightArrow: name === 'right',
    return: name === 'return',
    escape: name === 'escape',
    tab: name === 'tab',
    backspace: name === 'backspace',
    delete: name === 'delete',
    pageUp: name === 'pageup',
    pageDown: name === 'pagedown',
    home: name === 'home',
    end: name === 'end',
    insert: name === 'insert',
    space: name === 'space' || event.text === ' ',
    ctrl: modifiers.ctrl,
    shift: modifiers.shift,
    meta: modifiers.meta,
    super: modifiers.super,
    name,
    eventType: event.eventType,
  }
}

export function useInput(handler: InputHandler, options?: UseInputOptions): void {
  const stdin = useStdinContext()
  const active = options?.isActive ?? true
  const handlerRef = useRef(handler)
  handlerRef.current = handler
  const rawModeSupported = stdin.isRawModeSupported
  // The context value may be rebuilt when terminal state changes; the effect
  // keys on capability and activity only and reads the latest callbacks.
  const setRawMode = useRef(stdin.setRawMode)
  setRawMode.current = stdin.setRawMode
  const subscribe = useRef(stdin.subscribe)
  subscribe.current = stdin.subscribe

  useEffect(() => {
    if (!active) return undefined
    if (rawModeSupported) setRawMode.current(true)
    let unsubscribe: () => void
    try {
      unsubscribe = subscribe.current((event) => {
        if (event.type !== 'key') return
        if (event.eventType === 3) return
        handlerRef.current(event.text ?? '', toInputKey(event))
      })
    } catch (error) {
      if (rawModeSupported) setRawMode.current(false)
      throw error
    }
    return () => {
      try {
        unsubscribe()
      } finally {
        if (rawModeSupported) setRawMode.current(false)
      }
    }
  }, [active, rawModeSupported])
}
