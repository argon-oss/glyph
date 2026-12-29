/**
 * Context consumption with a required provider.
 *
 * Invariant: every context in `contexts.ts` defaults to `null`; this helper
 * is the single place that converts an absent provider into a clear error, so
 * components and hooks fail loud and name the missing context.
 */
import {useContext} from 'react'
import type {Context} from 'react'
import {
  AppContext,
  SelectionContext,
  StdinContext,
  StdoutContext,
  TerminalContext,
  TimingContext,
  type AppContextValue,
  type SelectionContextValue,
  type StdinContextValue,
  type StdoutContextValue,
  type TerminalContextValue,
  type TimingContextValue,
} from './contexts.ts'

function required<T>(value: T | null, name: string): T {
  if (value === null) throw new Error(`glyph: ${name} must be used within a glyph app`)
  return value
}

export function useRequired<T>(context: Context<T | null>, name: string): T {
  return required(useContext(context), name)
}

export function useAppContext(): AppContextValue {
  return useRequired(AppContext, 'useApp')
}

export function useStdinContext(): StdinContextValue {
  return useRequired(StdinContext, 'useStdin')
}

export function useStdoutContext(): StdoutContextValue {
  return useRequired(StdoutContext, 'useStdout')
}

export function useSelectionContext(): SelectionContextValue {
  return useRequired(SelectionContext, 'useSelection')
}

export function useTerminalContext(): TerminalContextValue {
  return useRequired(TerminalContext, 'useTerminal')
}

export function useTimingContext(): TimingContextValue {
  return useRequired(TimingContext, 'useTiming')
}
