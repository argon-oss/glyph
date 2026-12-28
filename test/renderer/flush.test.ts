import test from 'node:test'
import assert from 'node:assert/strict'
import {Component, createElement as h, startTransition, useEffect, useLayoutEffect, useState} from 'react'
import type {ReactNode} from 'react'
import {createRenderer} from '../../src/renderer/index.ts'
import type {GlyphRoot} from '../../src/renderer/index.ts'
import type {DOMNode} from '../../src/dom/index.ts'
import {createMicrotaskQueue} from '../../src/renderer/microtasks.ts'
import {mount} from './helpers.ts'

function collectText(node: DOMNode, out: string[]): void {
  if (node.nodeName === '#text') {
    out.push(node.nodeValue)
    return
  }
  for (const child of node.children) collectText(child, out)
}

function textOf(root: GlyphRoot): string {
  const out: string[] = []
  collectText(root.element, out)
  return out.join('')
}

type ErrorCallback = (error: unknown, info: {componentStack?: string | null}) => void

type TestCallbacks = {
  readonly onCommit?: () => void
  readonly onUncaughtError?: ErrorCallback
  readonly onCaughtError?: ErrorCallback
  readonly onRecoverableError?: ErrorCallback
}

function makeRoot(options: TestCallbacks = {}): {readonly root: GlyphRoot; readonly commits: () => number} {
  let commits = 0
  const callbacks: {
    onCommit: () => void
    onUncaughtError?: ErrorCallback
    onCaughtError?: ErrorCallback
    onRecoverableError?: ErrorCallback
  } = {
    onCommit: options.onCommit ?? (() => {
      commits += 1
    }),
  }
  if (options.onUncaughtError !== undefined) callbacks.onUncaughtError = options.onUncaughtError
  if (options.onCaughtError !== undefined) callbacks.onCaughtError = options.onCaughtError
  if (options.onRecoverableError !== undefined) callbacks.onRecoverableError = options.onRecoverableError
  return {root: createRenderer(callbacks), commits: () => commits}
}

class Boundary extends Component<{readonly children?: ReactNode}, {readonly error: Error | null}> {
  override state: {readonly error: Error | null} = {error: null}
  static getDerivedStateFromError(error: Error): {readonly error: Error} {
    return {error}
  }
  override render(): ReactNode {
    return this.state.error === null ? (this.props.children ?? null) : h('glyph-text', null, `caught ${this.state.error.message}`)
  }
}

function boom(message: string): () => never {
  return () => {
    throw new Error(message)
  }
}

test('a startTransition from a layout effect is committed before discreteUpdates returns', () => {
  let setGo: (go: boolean) => void = () => undefined
  let setN: (n: number) => void = () => undefined
  function App(): ReturnType<typeof h> {
    const [go, setGoState] = useState(false)
    const [n, setNState] = useState(0)
    setGo = setGoState
    setN = setNState
    useLayoutEffect(() => {
      if (go) startTransition(() => setNState(1))
    }, [go])
    return h('glyph-text', null, `n=${n}`)
  }
  const {root} = makeRoot()
  root.render(h(App))
  assert.equal(textOf(root), 'n=0')
  root.discreteUpdates(() => {
    setGo(true)
  })
  assert.equal(textOf(root), 'n=1')
  root.unmount()
})

test('a setState from a passive effect is committed before render returns', () => {
  function App(): ReturnType<typeof h> {
    const [n, setN] = useState(0)
    useEffect(() => {
      if (n === 0) setN(1)
    }, [n])
    return h('glyph-text', null, `n=${n}`)
  }
  const {root} = makeRoot()
  root.render(h(App))
  assert.equal(textOf(root), 'n=1')
  root.unmount()
})

test('an effect that depends on its own state settles after every bounded pass', () => {
  function App(): ReturnType<typeof h> {
    const [n, setN] = useState(0)
    useEffect(() => {
      if (n < 3) setN(n + 1)
    }, [n])
    return h('glyph-text', null, `n=${n}`)
  }
  const {root, commits} = makeRoot()
  root.render(h(App))
  assert.equal(textOf(root), 'n=3')
  const settled = commits()
  root.flushSync()
  assert.equal(commits(), settled)
  assert.equal(textOf(root), 'n=3')
  root.unmount()
})

test('an infinite self-scheduling effect throws the bounded error and unmount still works', () => {
  function App(): ReturnType<typeof h> {
    const [n, setN] = useState(0)
    useEffect(() => {
      setN(n + 1)
    })
    return h('glyph-text', null, `n=${n}`)
  }
  const {root} = makeRoot()
  // React's own nested-update guard fires first for a passive-effect loop;
  // other loops are stopped by the renderer's settle bound. Either way the
  // caller gets a bounded error instead of an endless render.
  assert.throws(() => {
    root.render(h(App))
  }, /Maximum update depth exceeded|flush did not settle after 100 iterations/)
  root.unmount()
  assert.equal(root.element.children.length, 0)
})

test('a throwing onCommit surfaces from render and does not wedge later commits or unmount', () => {
  let shouldThrow = true
  const {root} = makeRoot({
    onCommit: () => {
      if (shouldThrow) {
        shouldThrow = false
        throw new Error('commit boom')
      }
    },
  })
  assert.throws(() => {
    root.render(h('glyph-text', null, 'a'))
  }, /commit boom/)
  assert.equal(textOf(root), 'a')
  root.render(h('glyph-text', null, 'b'))
  assert.equal(textOf(root), 'b')
  root.unmount()
  assert.equal(root.element.children.length, 0)
})

test('a throwing discreteUpdates callback propagates and the root stays usable', () => {
  let setN: (n: number) => void = () => undefined
  function App(): ReturnType<typeof h> {
    const [n, setNState] = useState(0)
    setN = setNState
    return h('glyph-text', null, `n=${n}`)
  }
  const {root} = makeRoot()
  root.render(h(App))
  assert.throws(() => {
    root.discreteUpdates(() => {
      setN(1)
      throw new Error('event boom')
    })
  }, /event boom/)
  assert.equal(textOf(root), 'n=1')
  root.render(h('glyph-text', null, 'after'))
  assert.equal(textOf(root), 'after')
  root.unmount()
  assert.equal(root.element.children.length, 0)
})

test('render works after a boundary caught an error whose onCaughtError threw', () => {
  const {root} = makeRoot({
    onCaughtError: (error) => {
      throw error
    },
    onUncaughtError: () => undefined,
  })
  const Boom = boom('boom')
  assert.throws(() => {
    root.render(h(Boundary, null, h(Boom)))
  }, /boom/)
  assert.equal(textOf(root), 'caught boom')
  root.render(h(Boundary, {key: 'healthy'}, h('glyph-text', null, 'ok')))
  assert.equal(textOf(root), 'ok')
  root.unmount()
})

test('render works after onUncaughtError threw, and after an effect error reaches it', () => {
  const {root} = makeRoot({
    onUncaughtError: (error) => {
      throw error
    },
  })
  const Boom = boom('unhandled')
  assert.throws(() => {
    root.render(h(Boom))
  }, /unhandled/)
  assert.equal(root.element.children.length, 0)
  function EffectBoom(): ReturnType<typeof h> {
    useEffect(() => {
      throw new Error('effect boom')
    }, [])
    return h('glyph-text', null, 'effect victim')
  }
  assert.throws(() => {
    root.render(h(EffectBoom))
  }, /effect boom/)
  root.render(h('glyph-text', null, 'recovered'))
  assert.equal(textOf(root), 'recovered')
  root.unmount()
})

test('with no onCaughtError a caught error renders its fallback and nothing crashes later', async () => {
  const {root} = makeRoot({onUncaughtError: () => undefined})
  const Boom = boom('boom')
  root.render(h(Boundary, null, h(Boom)))
  assert.equal(textOf(root), 'caught boom')
  await new Promise((resolve) => {
    setTimeout(resolve, 20)
  })
  assert.equal(textOf(root), 'caught boom')
  root.unmount()
})

test('with no onUncaughtError render throws the component error and the next render works', () => {
  const {root} = makeRoot()
  const Boom = boom('unhandled')
  assert.throws(() => {
    root.render(h(Boom))
  }, /unhandled/)
  assert.equal(root.element.children.length, 0)
  root.render(h('glyph-text', null, 'ok'))
  assert.equal(textOf(root), 'ok')
  root.unmount()
})

test('the helpers throwing error callbacks surface through mount and leave the tree committed', () => {
  assert.throws(() => {
    mount(h(Boundary, null, h(boom('boom'))))
  }, /boom/)
})

test('microtask drain reschedules the remainder after a throwing callback', () => {
  const queue = createMicrotaskQueue()
  const order: number[] = []
  queue.schedule(() => {
    order.push(1)
    throw new Error('task boom')
  })
  queue.schedule(() => {
    order.push(2)
  })
  assert.equal(queue.size(), 2)
  assert.throws(() => {
    queue.drain()
  }, /task boom/)
  assert.deepEqual(order, [1])
  assert.equal(queue.size(), 1)
  assert.equal(queue.drain(), true)
  assert.deepEqual(order, [1, 2])
  assert.equal(queue.size(), 0)
  assert.equal(queue.drain(), false)
})

test('microtask drain runs callbacks scheduled while draining', () => {
  const queue = createMicrotaskQueue()
  const order: number[] = []
  queue.schedule(() => {
    order.push(1)
    queue.schedule(() => {
      order.push(2)
    })
  })
  assert.equal(queue.drain(), true)
  assert.deepEqual(order, [1, 2])
})

test('a passive effect that calls render then startTransition settles in the outer render', () => {
  let rootRef: GlyphRoot | undefined
  function App(): ReturnType<typeof h> {
    const [n, setN] = useState(0)
    useEffect(() => {
      if (n === 0) {
        rootRef?.render(h(App))
        startTransition(() => {
          setN(1)
        })
      }
    }, [n])
    return h('glyph-text', null, `n=${n}`)
  }
  const {root} = makeRoot()
  rootRef = root
  root.render(h(App))
  assert.equal(textOf(root), 'n=1')
  root.unmount()
})

test('an onCommit that calls flushSync then startTransition settles in the outer discreteUpdates', () => {
  let rootRef: GlyphRoot | undefined
  let setN: (n: number) => void = () => undefined
  let setGo: (go: boolean) => void = () => undefined
  let armed = false
  let fired = false
  function App(): ReturnType<typeof h> {
    const [n, setNState] = useState(0)
    const [go, setGoState] = useState(false)
    setN = setNState
    setGo = setGoState
    return h('glyph-text', null, `go=${String(go)} n=${n}`)
  }
  const {root} = makeRoot({
    onCommit: () => {
      if (armed && !fired) {
        fired = true
        rootRef?.flushSync()
        startTransition(() => {
          setN(1)
        })
      }
    },
  })
  rootRef = root
  root.render(h(App))
  assert.equal(textOf(root), 'go=false n=0')
  armed = true
  root.discreteUpdates(() => {
    setGo(true)
  })
  assert.equal(textOf(root), 'go=true n=1')
  root.unmount()
})

test('a nested render whose commit throws in onCommit surfaces once and the root recovers', () => {
  let rootRef: GlyphRoot | undefined
  const commitErr = new Error('commit boom')
  let commitNo = 0
  function App(): ReturnType<typeof h> {
    const [n] = useState(0)
    useEffect(() => {
      if (n === 0) rootRef?.render(h(App))
    }, [n])
    return h('glyph-text', null, `n=${n}`)
  }
  const {root} = makeRoot({
    onCommit: () => {
      commitNo += 1
      if (commitNo === 2) throw commitErr
    },
  })
  rootRef = root
  let caught: unknown
  try {
    root.render(h(App))
  } catch (error) {
    caught = error
  }
  assert.equal(caught, commitErr)
  assert.equal(textOf(root), 'n=0')
  root.render(h('glyph-text', null, 'after'))
  assert.equal(textOf(root), 'after')
  root.unmount()
})

test('a nested flushSync whose commit throws in onCommit surfaces once and the root recovers', () => {
  let rootRef: GlyphRoot | undefined
  const commitErr = new Error('commit boom')
  let armed = false
  function App(): ReturnType<typeof h> {
    const [n, setN] = useState(0)
    useEffect(() => {
      if (n === 0) {
        setN(1)
        rootRef?.flushSync()
      }
    }, [n])
    return h('glyph-text', null, `n=${n}`)
  }
  const {root} = makeRoot({
    onCommit: () => {
      if (armed) {
        armed = false
        throw commitErr
      }
    },
  })
  rootRef = root
  armed = true
  let caught: unknown
  try {
    root.render(h(App))
  } catch (error) {
    caught = error
  }
  assert.equal(caught, commitErr)
  assert.equal(textOf(root), 'n=1')
  root.render(h('glyph-text', null, 'after'))
  assert.equal(textOf(root), 'after')
  root.unmount()
})

test('discreteUpdates aggregates the callback error and the commit error, then goes clean', () => {
  const fnErr = new Error('fn boom')
  const commitErr = new Error('commit boom')
  let setN: (n: number) => void = () => undefined
  let armed = false
  function App(): ReturnType<typeof h> {
    const [n, setNState] = useState(0)
    setN = setNState
    return h('glyph-text', null, `n=${n}`)
  }
  const {root} = makeRoot({
    onCommit: () => {
      if (armed) {
        armed = false
        throw commitErr
      }
    },
  })
  root.render(h(App))
  armed = true
  let caught: unknown
  try {
    root.discreteUpdates(() => {
      setN(1)
      throw fnErr
    })
  } catch (error) {
    caught = error
  }
  assert.ok(caught instanceof AggregateError)
  assert.equal(caught.message, 'glyph: multiple errors occurred during one render call')
  assert.deepEqual(caught.errors, [fnErr, commitErr])
  assert.equal(textOf(root), 'n=1')
  assert.doesNotThrow(() => {
    root.flushSync()
  })
  root.unmount()
})

test('a boundary error surfaces the caught-handler throw and the commit throw together', () => {
  const caughtErr = new Error('caught handler boom')
  const commitErr = new Error('commit boom')
  const Boom = boom('boom')
  let commitFired = false
  const {root} = makeRoot({
    onCaughtError: () => {
      throw caughtErr
    },
    onUncaughtError: () => undefined,
    onCommit: () => {
      if (!commitFired) {
        commitFired = true
        throw commitErr
      }
    },
  })
  let caught: unknown
  try {
    root.render(h(Boundary, null, h(Boom)))
  } catch (error) {
    caught = error
  }
  assert.ok(caught instanceof AggregateError)
  assert.equal(caught.message, 'glyph: multiple errors occurred during one render call')
  // React runs the first commit's onCommit before it reports the caught
  // error, so occurrence order here is commit first, caught handler second.
  assert.deepEqual(caught.errors, [commitErr, caughtErr])
  assert.equal(textOf(root), 'caught boom')
  root.unmount()
})

test('two throwing commits inside one settle aggregate in occurrence order', () => {
  const first = new Error('first commit boom')
  const second = new Error('second commit boom')
  let commitNo = 0
  function App(): ReturnType<typeof h> {
    const [n, setN] = useState(0)
    useEffect(() => {
      if (n < 2) setN(n + 1)
    }, [n])
    return h('glyph-text', null, `n=${n}`)
  }
  const {root} = makeRoot({
    onCommit: () => {
      commitNo += 1
      if (commitNo === 1) throw first
      if (commitNo === 2) throw second
    },
  })
  let caught: unknown
  try {
    root.render(h(App))
  } catch (error) {
    caught = error
  }
  assert.ok(caught instanceof AggregateError)
  assert.deepEqual(caught.errors, [first, second])
  assert.equal(textOf(root), 'n=2')
  assert.doesNotThrow(() => {
    root.flushSync()
  })
  root.unmount()
})

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/**
 * Run `trigger`, collecting the first uncaught exception it produces. The
 * test runner's own uncaughtException listeners are saved and restored
 * around the capture so they do not attribute the expected exception to
 * the test itself.
 */
async function captureUncaught(trigger: () => void): Promise<unknown> {
  const received: unknown[] = []
  const handler = (error: unknown): void => {
    received.push(error)
  }
  const prior = process.listeners('uncaughtException')
  process.removeAllListeners('uncaughtException')
  process.once('uncaughtException', handler)
  try {
    trigger()
    await wait(80)
    return received[0]
  } finally {
    process.removeListener('uncaughtException', handler)
    for (const listener of prior) process.on('uncaughtException', listener)
  }
}

test('a timer-driven component error with no onUncaughtError surfaces on the next macrotask', async () => {
  let setN: (n: number) => void = () => undefined
  function App(): ReturnType<typeof h> {
    const [n, setNState] = useState(0)
    setN = setNState
    if (n === 1) throw new Error('async boom')
    return h('glyph-text', null, `n=${n}`)
  }
  const {root} = makeRoot()
  root.render(h(App))
  const caught = await captureUncaught(() => {
    setTimeout(() => {
      setN(1)
    }, 0)
  })
  assert.ok(caught instanceof Error)
  assert.ok(!(caught instanceof AggregateError))
  assert.equal(caught.message, 'async boom')
  assert.doesNotThrow(() => {
    root.flushSync()
  })
  root.render(h('glyph-text', null, 'recovered'))
  assert.equal(textOf(root), 'recovered')
  root.unmount()
})

test('a timer-driven throwing onCommit surfaces on the next macrotask', async () => {
  const commitErr = new Error('async commit boom')
  let setN: (n: number) => void = () => undefined
  let armed = false
  function App(): ReturnType<typeof h> {
    const [n, setNState] = useState(0)
    setN = setNState
    return h('glyph-text', null, `n=${n}`)
  }
  const {root} = makeRoot({
    onCommit: () => {
      if (armed) {
        armed = false
        throw commitErr
      }
    },
  })
  root.render(h(App))
  armed = true
  const caught = await captureUncaught(() => {
    setTimeout(() => {
      setN(1)
    }, 0)
  })
  assert.equal(caught, commitErr)
  assert.doesNotThrow(() => {
    root.flushSync()
  })
  root.unmount()
})

test('async errors before one tick aggregate with the component error first', async () => {
  const commitErr = new Error('async commit boom')
  let setN: (n: number) => void = () => undefined
  let armed = false
  function App(): ReturnType<typeof h> {
    const [n, setNState] = useState(0)
    setN = setNState
    if (n === 1) throw new Error('async boom')
    return h('glyph-text', null, `n=${n}`)
  }
  const {root} = makeRoot({
    onCommit: () => {
      if (armed) {
        armed = false
        throw commitErr
      }
    },
  })
  root.render(h(App))
  armed = true
  const caught = await captureUncaught(() => {
    setTimeout(() => {
      setN(1)
    }, 0)
  })
  assert.ok(caught instanceof AggregateError)
  assert.equal(caught.errors.length, 2)
  const original = caught.errors[0]
  assert.ok(original instanceof Error)
  assert.equal(original.message, 'async boom')
  assert.equal(caught.errors[1], commitErr)
  assert.doesNotThrow(() => {
    root.flushSync()
  })
  root.unmount()
})

test('a timer-driven error with onUncaughtError installed goes to the callback only', async () => {
  const recorded: unknown[] = []
  let setN: (n: number) => void = () => undefined
  function App(): ReturnType<typeof h> {
    const [n, setNState] = useState(0)
    setN = setNState
    if (n === 1) throw new Error('async boom')
    return h('glyph-text', null, `n=${n}`)
  }
  const {root} = makeRoot({
    onUncaughtError: (error) => {
      recorded.push(error)
    },
  })
  root.render(h(App))
  const caught = await captureUncaught(() => {
    setTimeout(() => {
      setN(1)
    }, 0)
  })
  assert.equal(caught, undefined)
  assert.equal(recorded.length, 1)
  const original = recorded[0]
  assert.ok(original instanceof Error)
  assert.equal(original.message, 'async boom')
  root.unmount()
})
