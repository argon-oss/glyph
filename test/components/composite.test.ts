import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import {
  AlternateScreen,
  Box,
  ErrorOverview,
  GlyphError,
  ScrollBox,
  Text,
} from '../../src/components/index.ts'
import type {KeyEvent} from '../../src/input/index.ts'
import {createFakeApp} from '../helpers/fake-app.ts'
import {invalid, mount} from '../helpers/components.ts'

/** Mount inside fake providers; the renderer in `mount` still uses the plain root. */
function withApp(app: ReturnType<typeof createFakeApp>, node: ReturnType<typeof createElement>, options: {silentErrors?: boolean} = {}) {
  return mount(app.wrap(node), options)
}

function rows(prefix: string, count: number): ReturnType<typeof createElement>[] {
  return Array.from({length: count}, (_, index) => createElement(Text, {key: `${prefix}${index}`}, `${prefix}${index}`))
}

const NONE = {ctrl: false, shift: false, meta: false, super: false}

function key(name: KeyEvent['name']): KeyEvent {
  return {type: 'key', text: null, name, modifiers: NONE, eventType: 1, sequence: name ?? ''}
}

test('AlternateScreen switches the terminal context on mount and restores on unmount', () => {
  const app = createFakeApp()
  const m = withApp(app, createElement(AlternateScreen, null, createElement(Text, null, 'alt')))
  assert.deepEqual(app.alternateScreenCalls, [true])
  assert.equal(m.text(), 'alt')
  m.unmount()
  assert.deepEqual(app.alternateScreenCalls, [true, false])
})

test('AlternateScreen renders children without adding a layout box', () => {
  const app = createFakeApp()
  const m = withApp(app, createElement(AlternateScreen, null, createElement(Text, null, 'a'), createElement(Text, null, 'b')))
  assert.equal(m.shape(), 'text("a"), text("b")')
  assert.equal(m.text(), 'ab')
})

test('AlternateScreen restores the state that was active before it mounted', () => {
  const app = createFakeApp()
  const m = withApp(app, createElement(Box, null, createElement(AlternateScreen, null, createElement(Text, null, 'outer'))))
  assert.deepEqual(app.alternateScreenCalls, [true])
  m.rerender(app.wrap(createElement(Box, null, createElement(Text, null, 'plain'))))
  assert.deepEqual(app.alternateScreenCalls, [true, false])
})

test('AlternateScreen requires a TerminalContext provider', () => {
  const m = mount(createElement(AlternateScreen, null, createElement(Text, null, 'x')), {silentErrors: true})
  assert.equal(m.uncaught.length, 1)
  assert.equal((m.uncaught[0] as Error).message, 'glyph: useTerminal must be used within a glyph app')
})

test('ScrollBox renders only the visible rows and validates its props', () => {
  const app = createFakeApp()
  const m = withApp(app, createElement(ScrollBox, {height: 3}, ...rows('r', 5)))
  assert.equal(m.text(), 'r0r1r2')
  assert.equal(m.find('glyph-box').style.layout?.height, 3)
  m.rerender(app.wrap(createElement(ScrollBox, {height: 3}, ...rows('r', 2))))
  assert.equal(m.text(), 'r0r1')
  assert.throws(() => mount(invalid(ScrollBox, {height: 0})), /positive integer/)
  assert.throws(() => mount(invalid(ScrollBox, {height: 2, bogus: 1})), /unknown prop "bogus" on <ScrollBox>/)
})

test('ScrollBox scrolls with arrow and page keys while focused and not otherwise', () => {
  const app = createFakeApp()
  const m = withApp(app, createElement(ScrollBox, {height: 3}, ...rows('r', 8)))
  const box = m.find('glyph-box')
  const dispatcher = m.dispatcher()
  const press = (name: KeyEvent['name']): void => {
    m.root.discreteUpdates(() => {
      dispatcher.handle(key(name))
    })
  }
  press('down')
  assert.equal(m.text(), 'r0r1r2')
  dispatcher.focus.focus(box)
  press('down')
  assert.equal(m.text(), 'r1r2r3')
  press('pagedown')
  assert.equal(m.text(), 'r4r5r6')
  press('pagedown')
  assert.equal(m.text(), 'r5r6r7')
  press('up')
  assert.equal(m.text(), 'r4r5r6')
  press('pageup')
  assert.equal(m.text(), 'r1r2r3')
  press('pageup')
  assert.equal(m.text(), 'r0r1r2')
  press('escape')
  assert.equal(m.text(), 'r0r1r2')
})

test('ScrollBox takes its height from the layout engine as well', () => {
  const app = createFakeApp()
  const m = withApp(app, createElement(ScrollBox, {height: 2, width: 10}, ...rows('r', 4)))
  const painted = m.paint({width: 20, height: 5})
  const box = m.find('glyph-box')
  assert.equal(painted.rects.get(box)?.height, 2)
})

test('ScrollBox keeps its offset when rows grow and clamps when rows shrink', () => {
  const app = createFakeApp()
  const m = withApp(app, createElement(ScrollBox, {height: 2}, ...rows('r', 4)))
  const dispatcher = m.dispatcher()
  dispatcher.focus.focus(m.find('glyph-box'))
  m.root.discreteUpdates(() => {
    dispatcher.handle(key('down'))
  })
  assert.equal(m.text(), 'r1r2')
  m.rerender(app.wrap(createElement(ScrollBox, {height: 2}, ...rows('r', 2))))
  assert.equal(m.text(), 'r0r1')
})

const SOURCE = ['const a = 1', 'const b = 2', 'throw new GlyphError({code, message})', 'const c = 3', 'const d = 4', 'const e = 5'].join('\n')

test('ErrorOverview renders the error title, code, cause, component stack and excerpts', () => {
  const error = new GlyphError({
    code: 'GLYPH_RENDER',
    message: 'render failed',
    cause: new RangeError('bad width'),
    componentStack: '\n    at App\n    at Box',
  })
  error.stack = [
    'GlyphError: render failed',
    '    at renderThing (/repo/src/app.tsx:3:10)',
    '    at Object.children (/repo/src/renderer/host-config.ts:12:3)',
  ].join('\n')
  const m = mount(
    createElement(ErrorOverview, {error, readSource: (file) => (file === '/repo/src/app.tsx' ? SOURCE : undefined)}),
  )
  const text = m.text()
  assert.match(text, /GlyphError: render failed/)
  assert.match(text, /code GLYPH_RENDER/)
  assert.match(text, /caused by RangeError: bad width/)
  assert.match(text, /at renderThing \(\/repo\/src\/app\.tsx\):3:10/)
  assert.match(text, /1 │ const a = 1/)
  assert.match(text, /3 │ throw new GlyphError/)
  assert.match(text, /5 │ const d = 4/)
  assert.doesNotMatch(text, /0 │/)
  assert.doesNotMatch(text, /6 │/)
  assert.match(text, /component stack/)
  assert.match(text, /at App/)
  assert.match(text, /at Box/)
  // The second frame has no source behind the reader, so it renders no excerpt.
  assert.equal((text.match(/│/g) ?? []).length, 5)
})

test('ErrorOverview renders no excerpts without a reader and honors maxFrames', () => {
  const error = new GlyphError({code: 'GLYPH_X', message: 'boom'})
  error.stack = [
    'Error: boom',
    '    at a (/repo/a.ts:1:1)',
    '    at b (/repo/b.ts:2:2)',
    '    at c (/repo/c.ts:3:3)',
  ].join('\n')
  const without = mount(createElement(ErrorOverview, {error}))
  assert.match(without.text(), /at a \(\/repo\/a\.ts\):1:1/)
  assert.doesNotMatch(without.text(), /│/)
  const limited = mount(
    createElement(ErrorOverview, {
      error,
      maxFrames: 1,
      readSource: (file) => (file === '/repo/a.ts' ? 'line one\nline two' : undefined),
    }),
  )
  assert.match(limited.text(), /at a/)
  assert.doesNotMatch(limited.text(), /at b/)
  assert.match(limited.text(), /1 │ line one/)
})

test('ErrorOverview handles a non-Error cause and an empty component stack', () => {
  const error = new GlyphError({code: 'GLYPH_X', message: 'boom', cause: 'plain string'})
  error.stack = 'Error: boom'
  const view = mount(createElement(ErrorOverview, {error}))
  assert.match(view.text(), /caused by plain string/)
  assert.doesNotMatch(view.text(), /component stack/)
})
