import test from 'node:test'
import assert from 'node:assert/strict'
import {Component, Suspense, createElement as h, startTransition, use, useState} from 'react'
import type {ReactNode} from 'react'
import {elements, find, mount} from './helpers.ts'
import type {DOMElement} from '../../src/dom/index.ts'
import {LayoutDisplay} from '../../src/layout/index.ts'

/**
 * React 19.3 throttles a Suspense fallback that appears within 300ms of the
 * previous fallback: the retry is scheduled through the host's
 * `scheduleTimeout` (`FALLBACK_THROTTLE_MS`). These tests wait for `onCommit`
 * instead of guessing that delay; the D3 synchronous-admission tests in
 * `transitions.test.ts` cover the same-tick contract without timers.
 */
const FALLBACK_THROTTLE_WINDOW_MS = 320

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

type SuspenseControls = {
  readonly render: () => ReturnType<typeof h>
  readonly resolve: () => void
}

function suspendingChild(): SuspenseControls & {readonly pending: () => Promise<unknown>} {
  let resolve: () => void = () => undefined
  const promise = new Promise<void>((res) => {
    resolve = res
  })
  let done = false
  function Suspender(): ReturnType<typeof h> {
    if (!done) use(promise)
    return h('glyph-text', null, 'content')
  }
  return {
    render: () =>
      h('glyph-box', null, h(Suspense, {fallback: h('glyph-text', null, 'fallback')}, h(Suspender))),
    resolve: () => {
      done = true
      resolve()
    },
    pending: () => promise,
  }
}

test('a component that throws a promise renders the Suspense fallback', () => {
  const never = new Promise<void>(() => undefined)
  function Suspender(): never {
    throw never
  }
  const m = mount(h('glyph-box', null, h(Suspense, {fallback: h('glyph-text', null, 'fallback')}, h(Suspender))))
  assert.equal(m.shape(), 'box(text(#text("fallback")))')
  assert.equal(m.commits(), 1)
  assert.equal(m.uncaught.length, 0)
  assert.equal(m.caught.length, 0)
})

test('resolving the thrown promise replaces the fallback with the content', async () => {
  const control = suspendingChild()
  const m = mount(control.render())
  assert.equal(m.text(), 'fallback')
  control.resolve()
  await wait(FALLBACK_THROTTLE_WINDOW_MS)
  assert.equal(m.shape(), 'box(text(#text("content")))')
  assert.equal(m.commits(), 2)
  assert.equal(m.uncaught.length, 0)
})

test('flushSync after resolving does not leave the previous fallback visible', async () => {
  const control = suspendingChild()
  const m = mount(control.render())
  assert.equal(m.text(), 'fallback')
  control.resolve()
  await wait(FALLBACK_THROTTLE_WINDOW_MS)
  m.root.flushSync()
  assert.equal(m.text(), 'content')
  const commits = m.commits()
  m.root.flushSync()
  assert.equal(m.commits(), commits)
})

test('a component that does not suspend never shows the fallback in a committed tree', () => {
  const seen: string[] = []
  const commits: number[] = []
  function Probe(): ReturnType<typeof h> {
    return h('glyph-text', null, 'ready')
  }
  const root = mount(h(Suspense, {fallback: h('glyph-text', null, 'fallback')}, h(Probe)))
  seen.push(root.text())
  commits.push(root.commits())
  assert.deepEqual(seen, ['ready'])
  assert.deepEqual(commits, [1])
  root.rerender(h(Suspense, {fallback: h('glyph-text', null, 'fallback')}, h(Probe)))
  assert.equal(root.text(), 'ready')
})

test('the fallback is rendered only for the boundary whose component suspends', () => {
  const never = new Promise<void>(() => undefined)
  function Suspender(): never {
    throw never
  }
  const m = mount(
    h(
      'glyph-box',
      null,
      h('glyph-text', null, 'outside'),
      h(Suspense, {fallback: h('glyph-text', null, 'fallback')}, h(Suspender)),
    ),
  )
  assert.equal(m.shape(), 'box(text(#text("outside")), text(#text("fallback")))')
})

test('transition to suspending content hides the previous content and shows the fallback', () => {
  let resolve: () => void = () => undefined
  const promise = new Promise<void>((res) => {
    resolve = res
  })
  let done = false
  let setTab: (tab: number) => void = () => undefined
  function Slow({tab}: {tab: number}): ReturnType<typeof h> {
    if (tab === 1 && !done) use(promise)
    return h('glyph-text', null, `tab${tab}`)
  }
  function App(): ReturnType<typeof h> {
    const [tab, setTabState] = useState(0)
    setTab = setTabState
    return h('glyph-box', null, h(Suspense, {fallback: h('glyph-text', null, 'loading')}, h(Slow, {tab})))
  }
  const m = mount(h(App))
  assert.equal(m.text(), 'tab0')

  m.root.discreteUpdates(() => {
    startTransition(() => setTab(1))
  })
  assert.equal(m.text(), 'tab0loading')
  const texts = elements(find(m.root.element, 'glyph-box'), 'glyph-text')
  assert.equal(texts.length, 2)
  const previous = texts[0]
  assert.ok(previous !== undefined && previous.layout !== null)
  assert.equal(previous.layout.getDisplay(), LayoutDisplay.None)
  assert.equal(m.uncaught.length, 0)

  done = true
  resolve()
  // The throttled retry commits from React's timer; the renderer only needs
  // to observe the result.
  return wait(FALLBACK_THROTTLE_WINDOW_MS).then(() => {
    assert.equal(m.text(), 'tab1')
    const current = elements(find(m.root.element, 'glyph-box'), 'glyph-text')
    assert.equal(current.length, 1)
    assert.equal(current[0]?.layout?.getDisplay(), LayoutDisplay.Flex)
  })
})

test('a hidden previous screen is restored to its declared display when the transition resolves', async () => {
  let resolve: () => void = () => undefined
  const promise = new Promise<void>((res) => {
    resolve = res
  })
  let done = false
  let setTab: (tab: number) => void = () => undefined
  function Slow({tab}: {tab: number}): ReturnType<typeof h> {
    if (tab === 1 && !done) use(promise)
    return h('glyph-box', {style: {layout: {display: LayoutDisplay.Flex}}}, h('glyph-text', null, `tab${tab}`))
  }
  function App(): ReturnType<typeof h> {
    const [tab, setTabState] = useState(0)
    setTab = setTabState
    return h(Suspense, {fallback: h('glyph-text', null, 'loading')}, h(Slow, {tab}))
  }
  const m = mount(h(App))
  const before = find(m.root.element, 'glyph-box')
  m.root.discreteUpdates(() => {
    startTransition(() => setTab(1))
  })
  assert.equal(before.layout?.getDisplay(), LayoutDisplay.None)
  done = true
  resolve()
  await wait(FALLBACK_THROTTLE_WINDOW_MS)
  const after = find(m.root.element, 'glyph-box')
  // The resolved content reuses the hidden instance; unhiding restores the
  // display its style declares instead of leaving it at none.
  assert.equal(after, before)
  assert.equal(after.layout?.getDisplay(), LayoutDisplay.Flex)
  assert.equal(m.text(), 'tab1')
})

test('a transition to already-resolved content commits inside discreteUpdates without a fallback', () => {
  let setTab: (tab: number) => void = () => undefined
  function Tab({tab}: {tab: number}): ReturnType<typeof h> {
    return h('glyph-text', null, `tab${tab}`)
  }
  function App(): ReturnType<typeof h> {
    const [tab, setTabState] = useState(0)
    setTab = setTabState
    return h(Suspense, {fallback: h('glyph-text', null, 'loading')}, h(Tab, {tab}))
  }
  const m = mount(h(App))
  m.root.discreteUpdates(() => {
    startTransition(() => setTab(1))
  })
  assert.equal(m.text(), 'tab1')
  assert.equal(m.commits(), 2)
  assert.equal(elements(m.root.element, 'glyph-text').length, 1)
})

class Boundary extends Component<{readonly children?: ReactNode}, {readonly error: Error | null}> {
  override state: {readonly error: Error | null} = {error: null}
  static getDerivedStateFromError(error: Error): {readonly error: Error} {
    return {error}
  }
  override render(): ReactNode {
    return this.state.error === null ? (this.props.children ?? null) : h('glyph-text', null, `caught ${this.state.error.message}`)
  }
}

function explode(message: string): () => never {
  return () => {
    throw new Error(message)
  }
}

test('an error caught by a boundary reaches onCaughtError with a component stack and the fallback renders', () => {
  const Boom = explode('boom')
  const m = mount(h('glyph-box', null, h(Boundary, null, h(Boom))), {silentErrors: true})
  assert.equal(m.shape(), 'box(text(#text("caught boom")))')
  assert.equal(m.caught.length, 1)
  assert.equal(m.uncaught.length, 0)
  assert.equal((m.caught[0]?.error as Error).message, 'boom')
  assert.equal(typeof m.caught[0]?.componentStack, 'string')
  assert.ok((m.caught[0]?.componentStack ?? '').length > 0)
})

test('an error with no boundary reaches onUncaughtError with a component stack and clears the tree', () => {
  const Boom = explode('unhandled')
  const m = mount(h('glyph-box', null, h(Boom)), {silentErrors: true})
  assert.equal(m.top().length, 0)
  assert.equal(m.uncaught.length, 1)
  assert.equal(m.caught.length, 0)
  assert.equal((m.uncaught[0]?.error as Error).message, 'unhandled')
  assert.equal(typeof m.uncaught[0]?.componentStack, 'string')
  assert.ok((m.uncaught[0]?.componentStack ?? '').length > 0)
})

test('an error thrown on update is reported through the same callback', () => {
  let setFail: (fail: boolean) => void = () => undefined
  function Maybe(): ReturnType<typeof h> {
    const [fail, setFailState] = useState(false)
    setFail = setFailState
    if (fail) throw new Error('later')
    return h('glyph-text', null, 'ok')
  }
  const m = mount(h('glyph-box', null, h(Maybe)), {silentErrors: true})
  assert.equal(m.text(), 'ok')
  m.root.discreteUpdates(() => {
    setFail(true)
  })
  assert.equal(m.uncaught.length, 1)
  assert.equal((m.uncaught[0]?.error as Error).message, 'later')
  assert.equal(m.top().length, 0)
})

test('suspending with no Suspense boundary produces no commit until the promise resolves', () => {
  const never = new Promise<void>(() => undefined)
  function Suspender(): never {
    throw never
  }
  const m = mount(h(Suspender), {silentErrors: true})
  assert.equal(m.commits(), 0)
  assert.equal(m.shape(), '')
  assert.equal(m.uncaught.length, 0)
  assert.equal(m.caught.length, 0)
})

test('an empty string outside a text context is ignored by React', () => {
  const boxed = mount(h('glyph-box', null, ''), {silentErrors: true})
  assert.equal(boxed.uncaught.length, 0)
  assert.equal(boxed.shape(), 'box')
  const root = mount('', {silentErrors: true})
  assert.equal(root.uncaught.length, 0)
  assert.equal(root.text(), '')
})

test('a handled Suspense suspension is not reported as an error', () => {
  const never = new Promise<void>(() => undefined)
  function Suspender(): never {
    throw never
  }
  const m = mount(
    h('glyph-box', null, h(Suspense, {fallback: h('glyph-text', null, 'fallback')}, h(Suspender))),
    {silentErrors: true},
  )
  assert.equal(m.text(), 'fallback')
  assert.equal(m.uncaught.length, 0)
  assert.equal(m.caught.length, 0)
  assert.equal(m.recoverable.length, 0)
})
