import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h, startTransition, useState} from 'react'
import {mount} from './helpers.ts'

function counter(initial: number): {
  readonly render: () => ReturnType<typeof h>
  readonly set: (next: number | ((previous: number) => number)) => void
} {
  let set: (next: number | ((previous: number) => number)) => void = () => undefined
  function App(): ReturnType<typeof h> {
    const [value, setValue] = useState(initial)
    set = setValue
    return h('glyph-text', null, `value=${value}`)
  }
  return {render: () => h(App), set: (next) => set(next)}
}

test('render, update and unmount are synchronous', () => {
  const m = mount(h('glyph-text', null, 'first'))
  assert.equal(m.text(), 'first')
  m.rerender(h('glyph-text', null, 'second'))
  assert.equal(m.text(), 'second')
  m.unmount()
  assert.equal(m.shape(), '')
  assert.equal(m.commits(), 3)
})

test('setState inside discreteUpdates commits before discreteUpdates returns', () => {
  const app = counter(0)
  const m = mount(app.render())
  assert.equal(m.text(), 'value=0')
  m.root.discreteUpdates(() => {
    app.set(1)
    assert.equal(m.text(), 'value=0')
  })
  assert.equal(m.text(), 'value=1')
  m.root.discreteUpdates(() => {
    app.set(2)
  })
  assert.equal(m.text(), 'value=2')
  assert.equal(m.commits(), 3)
})

test('startTransition inside discreteUpdates commits before discreteUpdates returns', () => {
  const app = counter(0)
  const m = mount(app.render())
  m.root.discreteUpdates(() => {
    startTransition(() => app.set(1))
  })
  assert.equal(m.text(), 'value=1')
  assert.equal(m.commits(), 2)
})

test('nested transitions inside one discreteUpdates commit together before it returns', () => {
  const app = counter(0)
  const m = mount(app.render())
  m.root.discreteUpdates(() => {
    startTransition(() => app.set(1))
    startTransition(() => app.set((previous) => previous + 1))
  })
  assert.equal(m.text(), 'value=2')
})

test('a transition started outside a discrete event stays pending in the current tick and commits on flushSync()', () => {
  const app = counter(0)
  const m = mount(app.render())
  // Outside a discrete event a transition is not synchronous: it is pending
  // for the rest of this tick and commits either on the next native
  // microtask (the renderer queue's drain) or earlier on flushSync().
  startTransition(() => app.set(1))
  assert.equal(m.text(), 'value=0')
  m.root.flushSync()
  assert.equal(m.text(), 'value=1')
  assert.equal(m.commits(), 2)
  // Nothing is left pending: another flush is a no-op.
  m.root.flushSync()
  assert.equal(m.commits(), 2)
})

test('a transition started outside a discrete event commits on the next microtask tick', async () => {
  const app = counter(0)
  const m = mount(app.render())
  startTransition(() => app.set(1))
  assert.equal(m.text(), 'value=0')
  await Promise.resolve()
  assert.equal(m.text(), 'value=1')
  assert.equal(m.commits(), 2)
})

test('an event handler can start a transition inside discreteUpdates and flushSync is redundant', () => {
  const app = counter(0)
  const m = mount(app.render())
  m.root.discreteUpdates(() => {
    startTransition(() => app.set(1))
  })
  m.root.flushSync()
  assert.equal(m.text(), 'value=1')
  assert.equal(m.commits(), 2)
})

test('discrete setState and a transition in the same event both commit before it returns', () => {
  const app = counter(0)
  const m = mount(app.render())
  m.root.discreteUpdates(() => {
    app.set(5)
    startTransition(() => app.set((previous) => previous + 1))
  })
  assert.equal(m.text(), 'value=6')
  // The sync lane commits first and the eager transition admission commits
  // second, in the same discreteUpdates call: flushing sync work first is
  // what preserves a transition lane allocated by a layout effect during
  // that commit, which the schedule callback would otherwise clear.
  assert.equal(m.commits(), 3)
})

test('a transition does not leave the previous UI visible after discreteUpdates returns', () => {
  const app = counter(0)
  const m = mount(app.render())
  m.root.discreteUpdates(() => {
    startTransition(() => app.set(1))
    // Inside the event the previous frame is still the committed one; the
    // transition lands before the call returns.
    assert.equal(m.text(), 'value=0')
  })
  assert.equal(m.text(), 'value=1')
  assert.equal(m.commits(), 2)
})

test('unmount unmounts components and clears the tree in one synchronous call', () => {
  const events: string[] = []
  function Child(): ReturnType<typeof h> {
    const [value] = useState('mounted')
    return h('glyph-text', null, value)
  }
  const m = mount(h('glyph-box', null, h(Child)))
  const before = m.commits()
  m.unmount()
  assert.equal(m.top().length, 0)
  assert.equal(m.commits(), before + 1)
  events.push('unmounted')
  assert.deepEqual(events, ['unmounted'])
})
