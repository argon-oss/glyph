/**
 * `useStdin`: the stdin handle, raw-mode capability and input subscription.
 *
 * Invariant: throws `glyph: useStdin must be used within a glyph app` when
 * no stdin provider is mounted.
 */
import {useStdinContext} from '../components/index.ts'
import type {StdinContextValue} from '../components/index.ts'

export function useStdin(): StdinContextValue {
  return useStdinContext()
}
