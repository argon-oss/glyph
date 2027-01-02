/**
 * A mock coding-agent CLI in the style of Claude Code, built with glyph.
 *
 * Run it in a real terminal:
 *
 *   npm run demo:agent
 *
 * Type any question, press Enter, and the mock agent always answers with the
 * same canned edit-and-test turn. It is a layout and interaction demo only:
 * there is no model, no filesystem access and no command execution.
 *
 * Keys:
 *   Enter            send the prompt
 *   Esc              cancel the running turn, or clear the draft
 *   PgUp/PgDn, ↑/↓   scroll the transcript
 *   Ctrl+D           quit
 *
 * Layout invariant: every text that wraps or can be longer than the terminal
 * (prose rows, tool arguments, the prompt draft, header parts, the hint) sits
 * in a box that can shrink, and the input draft uses `truncate-start` so the
 * newest typed characters and the cursor stay visible at any width. The
 * transcript window and the input box have fixed heights, so a long draft or a
 * narrow terminal never pushes the layout apart.
 */
import {createElement, useEffect, useRef, useState} from 'react'
import type {ReactElement, ReactNode} from 'react'
import {
  AlternateScreen,
  Box,
  Text,
  render,
  useApp,
  useInput,
  useInterval,
  useTerminalTitle,
  useTerminalViewport,
  type BoxProps,
  type Color,
  type InputKey,
  type TextProps,
} from '../src/index.ts'

const ACCENT: Color = {type: 'rgb', r: 215, g: 119, b: 87}
const MUTED: Color = {type: 'rgb', r: 140, g: 140, b: 150}
const GREEN: Color = {type: 'rgb', r: 78, g: 186, b: 101}

const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'] as const
const TICK_MS = 80
const WORK_TICKS = 20

type Entry =
  | {readonly id: number; readonly kind: 'user'; readonly text: string}
  | {readonly id: number; readonly kind: 'assistant'}

function isPrintable(input: string, key: InputKey): boolean {
  if (input.length === 0 || key.ctrl || key.meta) return false
  for (const char of input) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return false
  }
  return true
}

function row(key: string, props: Omit<BoxProps, 'key'>, ...children: ReactNode[]): ReactElement {
  return createElement(Box, {key, flexDirection: 'row', ...props}, ...children)
}

function text(key: string, props: TextProps, content: ReactNode): ReactElement {
  return createElement(Text, {key, ...props}, content)
}

function blank(key: string): ReactElement {
  return createElement(Box, {key, height: 1})
}

function welcomeRows(): ReactElement[] {
  const line = (key: string, props: TextProps, content: string): ReactElement =>
    row(key, {paddingLeft: 2}, createElement(Box, {key: `${key}-box`, flexShrink: 1}, text(`${key}-text`, props, content)))
  return [
    row('w1', {}, text('w1t', {color: ACCENT, bold: true}, '✻ Welcome to glyph-code!')),
    line('w2', {color: MUTED}, '/help for help, /status for your current setup'),
    line('w3', {color: MUTED}, 'cwd: ~/tmp/glyph  ·  mock mode, every reply is identical'),
    blank('w4'),
    line('w5', {color: MUTED}, 'Ask anything below. The agent always answers with the same canned turn.'),
  ]
}

function userRow(entry: Extract<Entry, {kind: 'user'}>, index: number): ReactElement {
  return row(
    `user-${entry.id}-${index}`,
    {gap: 1},
    text(`user-${entry.id}-prompt`, {color: ACCENT, bold: true}, '>'),
    createElement(
      Box,
      {key: `user-${entry.id}-text`, flexShrink: 1},
      text(`user-${entry.id}-text-inner`, {bold: true}, entry.text),
    ),
  )
}

/** The single canned answer, rendered identically for every prompt. */
function assistantRows(entryId: number): ReactElement[] {
  const k = (suffix: string): string => `assistant-${entryId}-${suffix}`
  const bullet = (suffix: string, content: string): ReactElement =>
    row(
      k(suffix),
      {paddingLeft: 2, gap: 1},
      text(k(`${suffix}-mark`), {color: GREEN}, '•'),
      createElement(Box, {key: k(`${suffix}-text`), flexShrink: 1}, text(k(`${suffix}-text-inner`), {}, content)),
    )
  const tool = (suffix: string, name: string, arg: string): ReactElement =>
    row(
      k(suffix),
      {gap: 1},
      text(k(`${suffix}-dot`), {color: GREEN}, '●'),
      text(k(`${suffix}-name`), {bold: true}, name),
      createElement(Box, {key: k(`${suffix}-arg`), flexShrink: 1}, text(k(`${suffix}-arg-inner`), {dim: true, wrap: 'truncate-end'}, arg)),
    )
  const result = (suffix: string, content: string): ReactElement =>
    row(
      k(suffix),
      {paddingLeft: 2, gap: 1},
      text(k(`${suffix}-tree`), {color: MUTED}, '⎿'),
      createElement(Box, {key: k(`${suffix}-text`), flexShrink: 1}, text(k(`${suffix}-text-inner`), {dim: true}, content)),
    )

  return [
    row(
      k('intro'),
      {gap: 1},
      text(k('intro-dot'), {color: ACCENT}, '●'),
      createElement(
        Box,
        {key: k('intro-text'), flexShrink: 1},
        text(
          k('intro-text-inner'),
          {},
          'I will make the session test deterministic by awaiting dispose before asserting on listeners.',
        ),
      ),
    ),
    blank(k('sp1')),
    tool(k('read'), 'Read', 'test/session.test.ts'),
    result(k('read-res'), 'Read 184 lines'),
    blank(k('sp2')),
    tool(k('edit'), 'Edit', 'test/session.test.ts'),
    result(k('edit-res'), 'Updated test/session.test.ts with 6 additions and 2 removals'),
    blank(k('sp3')),
    tool(k('bash'), 'Bash', 'npm test -- test/session.test.ts'),
    result(k('bash-res'), '24 passing (412ms)'),
    blank(k('sp4')),
    row(
      k('outro'),
      {gap: 1},
      text(k('outro-dot'), {color: ACCENT}, '●'),
      createElement(
        Box,
        {key: k('outro-text'), flexShrink: 1},
        text(
          k('outro-text-inner'),
          {},
          'Done. The test raced the unmount cleanup; awaiting the pending dispose before asserting keeps the order deterministic.',
        ),
      ),
    ),
    bullet('b1', 'dispose removes the stdin and stdout listeners before waitUntilExit resolves'),
    bullet('b2', 'a failed stderr write still leaves the session disposed'),
    blank(k('sp5')),
    row(
      k('cost'),
      {},
      text(k('cost-text'), {color: MUTED}, '  ✻ 12s · 3 tool calls · mock reply (identical for any question)'),
    ),
  ]
}

function entryRows(entry: Entry, index: number): ReactElement[] {
  if (entry.kind === 'user') return [userRow(entry, index), blank(`ub-${entry.id}`)]
  return assistantRows(entry.id)
}

function AgentApp(): ReactElement {
  const {exit} = useApp()
  const viewport = useTerminalViewport()
  useTerminalTitle('glyph-code')

  const [entries, setEntries] = useState<readonly Entry[]>([])
  const [draft, setDraft] = useState('')
  const [working, setWorking] = useState(false)
  const [ticks, setTicks] = useState(0)
  const [fromBottom, setFromBottom] = useState(0)
  const nextId = useRef(1)

  const transcriptHeight = Math.max(4, viewport.height - 6)

  useInterval(
    () => {
      setTicks((value) => value + 1)
    },
    working ? TICK_MS : null,
  )

  useEffect(() => {
    if (!working || ticks < WORK_TICKS) return
    setWorking(false)
    setTicks(0)
    const id = nextId.current
    nextId.current += 1
    setEntries((list) => [...list, {id, kind: 'assistant'}])
    setFromBottom(0)
  }, [working, ticks])

  function submit(): void {
    const prompt = draft.trim()
    if (prompt.length === 0 || working) return
    const id = nextId.current
    nextId.current += 1
    setEntries((list) => [...list, {id, kind: 'user', text: prompt}])
    setDraft('')
    setWorking(true)
    setTicks(0)
    setFromBottom(0)
  }

  useInput((input, key) => {
    if (key.ctrl && input === 'd') {
      exit()
      return
    }
    if (key.escape) {
      if (working) {
        setWorking(false)
        setTicks(0)
      } else {
        setDraft('')
      }
      return
    }

    const lastRow = entries.flatMap(entryRows).length + (working ? 1 : 0)
    const maxOffset = Math.max(0, lastRow - transcriptHeight)
    const clamped = Math.max(0, Math.min(fromBottom, maxOffset))
    if (key.pageUp) {
      setFromBottom(Math.min(maxOffset, clamped + transcriptHeight))
      return
    }
    if (key.pageDown) {
      setFromBottom(Math.max(0, clamped - transcriptHeight))
      return
    }
    if (key.upArrow) {
      setFromBottom(Math.min(maxOffset, clamped + 1))
      return
    }
    if (key.downArrow) {
      setFromBottom(Math.max(0, clamped - 1))
      return
    }

    if (working) return
    if (key.return) submit()
    else if (key.backspace || key.delete) setDraft((value) => value.slice(0, -1))
    else if (isPrintable(input, key)) setDraft((value) => value + input)
  })

  const visibleRows = entries.flatMap(entryRows)
  const workingRow = working
    ? row(
        'working',
        {gap: 1},
        text('working-spinner', {color: ACCENT}, SPINNER[ticks % SPINNER.length] ?? '⠋'),
        text('working-label', {color: ACCENT}, 'Working…'),
        text('working-hint', {color: MUTED}, '(esc to interrupt)'),
      )
    : null
  const totalRows = workingRow === null ? visibleRows : [...visibleRows, workingRow]
  const maxOffset = Math.max(0, totalRows.length - transcriptHeight)
  const offset = Math.max(0, Math.min(fromBottom, maxOffset))
  const end = totalRows.length - offset
  const start = Math.max(0, end - transcriptHeight)
  const shown = totalRows.slice(start, end)

  const header = row(
    'header',
    {justifyContent: 'space-between', gap: 1},
    row(
      'header-left',
      {gap: 1, flexShrink: 1},
      text('header-brand', {color: ACCENT, bold: true, wrap: 'truncate-end'}, '✻ glyph-code'),
      createElement(Box, {key: 'header-model', flexShrink: 1}, text('header-model-inner', {color: MUTED, wrap: 'truncate-end'}, 'claude-mock')),
      createElement(Box, {key: 'header-cwd', flexShrink: 1}, text('header-cwd-inner', {dim: true, wrap: 'truncate-end'}, '~/tmp/glyph')),
    ),
    working
      ? text('header-status', {color: ACCENT, wrap: 'truncate-end'}, `${SPINNER[ticks % SPINNER.length] ?? '⠋'} working`)
      : text('header-status', {color: GREEN, wrap: 'truncate-end'}, '● ready'),
  )

  const transcript = createElement(
    Box,
    {
      key: 'transcript',
      flexDirection: 'column',
      height: transcriptHeight,
      overflow: 'hidden',
    },
    ...(entries.length === 0 ? welcomeRows() : shown),
  )

  const inputBox = createElement(
    Box,
    {
      key: 'input',
      borderStyle: 'round',
      borderColor: working ? MUTED : ACCENT,
      height: 3,
      paddingX: 1,
      flexDirection: 'row',
      gap: 1,
    },
    text('prompt', {color: working ? MUTED : ACCENT, bold: true}, '>'),
    createElement(
      Box,
      {key: 'draft', flexGrow: 1, flexShrink: 1},
      text(
        'draft-text',
        draft.length === 0 ? {color: MUTED, wrap: 'truncate-end'} : {wrap: 'truncate-start'},
        draft.length === 0 ? (working ? 'agent is working…' : 'Ask a question or describe a task…') : draft,
      ),
    ),
    draft.length > 0 && !working ? text('cursor', {color: ACCENT}, '▌') : null,
  )

  const hint = createElement(
    Box,
    {key: 'hint', flexDirection: 'row', justifyContent: 'space-between', gap: 1},
    createElement(
      Box,
      {key: 'hint-keys-box', flexShrink: 1},
      text('hint-keys', {color: MUTED, wrap: 'truncate-end'}, 'Enter send · Esc cancel · PgUp/PgDn scroll · Ctrl+D quit'),
    ),
    createElement(
      Box,
      {key: 'hint-mode-box', flexShrink: 1},
      text('hint-mode', {color: MUTED, wrap: 'truncate-end'}, working ? 'mock agent is working' : 'mock · fixed reply'),
    ),
  )

  return createElement(
    AlternateScreen,
    {},
    createElement(
      Box,
      {flexDirection: 'column', paddingX: 1},
      header,
      transcript,
      inputBox,
      hint,
    ),
  )
}

render(createElement(AgentApp))
