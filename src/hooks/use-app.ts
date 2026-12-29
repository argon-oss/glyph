/**
 * `useApp`: the application lifecycle context (`exit`).
 *
 * Invariant: throws `glyph: useApp must be used within a glyph app` when no
 * app provider is mounted.
 */
import {useAppContext} from '../components/index.ts'
import type {AppContextValue} from '../components/index.ts'

export function useApp(): AppContextValue {
  return useAppContext()
}
