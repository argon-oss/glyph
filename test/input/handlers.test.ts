import assert from 'node:assert/strict'
import test from 'node:test'
import {createElement as h} from 'react'
import {createRenderer} from '../../src/renderer/index.ts'
import {setAttribute, type DOMElement, type DOMHandler, type DOMHandlers} from '../../src/dom/index.ts'
import {
  createDispatcher,
  defaultHandlerLookup,
  type ClickEvent,
  type FocusEvent,
  type InputHandlers,
  type InputPasteEvent,
  type KeyboardEvent,
  type KeyEvent,
  type KeyModifiers,
  type MouseEvent,
  type PasteEvent,
} from '../../src/input/index.ts'
import {box, rect, rects, root, tabbable} from './fixtures.ts'

const NONE: KeyModifiers = {ctrl: false, shift: false, meta: false, super: false}

function key(text: string | null, name: KeyEvent['name'], modifiers: Partial<KeyModifiers> = {}): KeyEvent {
  return {type: 'key', text, name, modifiers: {...NONE, ...modifiers}, eventType: 1, sequence: text ?? name ?? ''}
}

function mouse(kind: MouseEvent['kind'], button: MouseEvent['button'], x: number, y: number): MouseEvent {
  return {type: 'mouse', kind, button, wheel: null, x, y, modifiers: NONE}
}

function paste(text: string): PasteEvent {
  return {type: 'paste', text}
}

/**
 * Test-only bridge: the DOM stores handlers opaquely as `(...args: unknown[]) => void`.
 * Fixtures declare typed `InputHandlers` and narrow them to the stored shape here.
 */
function toStored(fn: (...args: never[]) => void): DOMHandler {
  return fn as DOMHandler
}

function withHandlers(element: DOMElement, handlers: InputHandlers): DOMElement {
  const entries: Record<string, DOMHandler> = {}
  for (const [name, fn] of Object.entries(handlers)) {
    if (fn !== undefined) entries[name] = toStored(fn)
  }
  setAttribute(element, 'handlers', entries as DOMHandlers)
  return element
}

test('defaultHandlerLookup returns the stored handlers of an element and undefined without them', () => {
  const onClick = (_event: ClickEvent): void => undefined
  const element = withHandlers(box(), {onClick})
  const handlers = defaultHandlerLookup(element)
  assert.ok(handlers !== undefined)
  assert.equal(handlers.onClick, onClick)
  assert.equal(handlers.onKeyDown, undefined)
  assert.equal(defaultHandlerLookup(box()), undefined)
})

test('dispatcher default lookup fires DOM-stored click handlers with bubbling order', () => {
  const leaf = tabbable(box(), 0)
  const middle = box(leaf)
  const app = root(middle)
  const log: string[] = []
  withHandlers(leaf, {onClick: (event: ClickEvent) => log.push(`leaf:${event.col},${event.row}`)})
  withHandlers(middle, {onClick: () => log.push('middle')})
  withHandlers(app, {onClick: () => log.push('root')})
  const dispatcher = createDispatcher(app, {
    rects: rects([app, rect(0, 0, 20, 10)], [middle, rect(0, 0, 8, 4)], [leaf, rect(0, 0, 5, 2)]),
  })
  dispatcher.handle(mouse('press', 'left', 1, 1))
  const result = dispatcher.handle(mouse('release', 'left', 1, 1))
  assert.deepEqual(result, {status: 'dispatched', handled: true, defaultPrevented: false})
  assert.deepEqual(log, ['leaf:1,1', 'middle', 'root'])
})

test('dispatcher default lookup fires DOM-stored keydown, focus, blur and paste handlers', () => {
  const child = tabbable(box(), 0)
  const app = root(child)
  const log: string[] = []
  withHandlers(app, {
    onKeyDownCapture: (event: KeyboardEvent) => log.push(`root:capture:${event.key}`),
    onKeyDown: (event: KeyboardEvent) => log.push(`root:down:${event.key}`),
    onFocusCapture: (event: FocusEvent) => log.push(`root:focusCapture:${event.type}`),
    onBlur: (event: FocusEvent) => log.push(`root:blur:${event.type}`),
    onPasteCapture: (event: InputPasteEvent) => log.push(`root:pasteCapture:${event.text}`),
    onPaste: () => log.push('root:paste'),
  })
  withHandlers(child, {
    onKeyDown: (event: KeyboardEvent) => log.push(`child:down:${event.key}`),
    onFocus: () => log.push('child:focus'),
    onBlur: () => log.push('child:blur'),
    onPaste: () => log.push('child:paste'),
  })
  const dispatcher = createDispatcher(app)
  dispatcher.focus.focus(child)
  dispatcher.handle(key('a', null))
  dispatcher.focus.blur()
  dispatcher.focus.focus(child)
  dispatcher.handle(paste('hi'))
  assert.deepEqual(log, [
    'root:focusCapture:focus',
    'child:focus',
    'root:capture:a',
    'child:down:a',
    'root:down:a',
    'child:blur',
    'root:blur:blur',
    'root:focusCapture:focus',
    'child:focus',
    'root:pasteCapture:hi',
    'child:paste',
    'root:paste',
  ])
})

test('dispatcher default lookup fires DOM-stored mouse enter and leave handlers outermost first, deepest leave first', () => {
  const inner = box()
  const outer = box(inner)
  const other = box()
  const app = root(outer, other)
  const log: string[] = []
  withHandlers(outer, {onMouseEnter: () => log.push('outer:enter'), onMouseLeave: () => log.push('outer:leave')})
  withHandlers(inner, {onMouseEnter: () => log.push('inner:enter'), onMouseLeave: () => log.push('inner:leave')})
  withHandlers(other, {onMouseEnter: () => log.push('other:enter'), onMouseLeave: () => log.push('other:leave')})
  const map = rects([app, rect(0, 0, 30, 10)], [outer, rect(0, 0, 10, 5)], [inner, rect(1, 1, 3, 2)], [other, rect(12, 0, 3, 3)])
  const dispatcher = createDispatcher(app, {rects: map})
  dispatcher.handle(mouse('move', 'none', 2, 2))
  assert.deepEqual(log, ['outer:enter', 'inner:enter'])
  log.length = 0
  dispatcher.handle(mouse('move', 'none', 13, 1))
  assert.deepEqual(log, ['inner:leave', 'outer:leave', 'other:enter'])
  log.length = 0
  dispatcher.handle(mouse('move', 'none', 20, 10))
  assert.deepEqual(log, ['other:leave'])
})

test('an explicit handler lookup overrides handlers stored on the DOM', () => {
  const app = root(tabbable(box(), 0))
  const log: string[] = []
  withHandlers(app, {onKeyDown: () => log.push('dom')})
  const explicit: InputHandlers = {onKeyDown: () => log.push('explicit')}
  const dispatcher = createDispatcher(app, {handlers: () => explicit})
  dispatcher.handle(key('x', null))
  assert.deepEqual(log, ['explicit'])
})

test('handlers passed as React props reach the DOM and fire through the dispatcher default lookup', () => {
  const log: string[] = []
  const rootRenderer = createRenderer({onCommit: () => undefined})
  rootRenderer.render(
    h(
      'glyph-box',
      {
        tabIndex: 0,
        style: {layout: {width: 10, height: 4}},
        onClick: (event: ClickEvent) => log.push(`click:${event.col},${event.row}`),
        onKeyDown: (event: KeyboardEvent) => log.push(`key:${event.key}`),
        onFocus: () => log.push('focus'),
        onBlur: () => log.push('blur'),
        onPasteCapture: (event: InputPasteEvent) => log.push(`pasteCapture:${event.text}`),
        onMouseEnter: () => log.push('enter'),
        onMouseLeave: () => log.push('leave'),
      },
      h('glyph-text', null, 'click me'),
    ),
  )
  const app = rootRenderer.element
  const button = app.children[0]
  assert.ok(button !== undefined && button.nodeName === 'glyph-box')
  const dispatcher = createDispatcher(app, {rects: rects([app, rect(0, 0, 20, 10)], [button, rect(0, 0, 10, 4)])})
  dispatcher.focus.focus(button)
  dispatcher.handle(key('a', null))
  dispatcher.handle(mouse('move', 'none', 1, 1))
  dispatcher.handle(mouse('press', 'left', 2, 1))
  dispatcher.handle(mouse('release', 'left', 2, 1))
  dispatcher.handle(paste('hi'))
  dispatcher.focus.blur()
  dispatcher.handle(mouse('move', 'none', 15, 8))
  assert.deepEqual(log, [
    'focus',
    'key:a',
    'enter',
    'click:2,1',
    'pasteCapture:hi',
    'blur',
    'leave',
  ])
  rootRenderer.unmount()
})

test('onWheel passed as a React prop reaches the DOM and fires through the default lookup', () => {
  const log: string[] = []
  const rootRenderer = createRenderer({onCommit: () => undefined})
  rootRenderer.render(
    h('glyph-box', {onWheel: (event: {wheel: string; delta: number}) => log.push(`wheel:${event.wheel}:${event.delta}`), style: {layout: {width: 6, height: 3}}}, h('glyph-text', null, 'x')),
  )
  const app = rootRenderer.element
  const node = app.children[0]
  assert.ok(node !== undefined && node.nodeName === 'glyph-box')
  const dispatcher = createDispatcher(app, {rects: rects([app, rect(0, 0, 10, 5)], [node, rect(0, 0, 6, 3)])})
  const result = dispatcher.handle({type: 'mouse', kind: 'wheel', button: 'none', wheel: 'down', x: 1, y: 1, modifiers: NONE})
  assert.deepEqual(result, {status: 'dispatched', handled: true, defaultPrevented: false})
  assert.deepEqual(log, ['wheel:down:3'])
  rootRenderer.unmount()
})

test('removing handlers from the DOM stops dispatch through the default lookup', () => {
  const button = tabbable(box(), 0)
  const app = root(button)
  let clicks = 0
  withHandlers(button, {onClick: () => clicks++})
  const dispatcher = createDispatcher(app, {rects: rects([app, rect(0, 0, 20, 10)], [button, rect(0, 0, 4, 2)])})
  dispatcher.handle(mouse('press', 'left', 1, 1))
  dispatcher.handle(mouse('release', 'left', 1, 1))
  assert.equal(clicks, 1)
  setAttribute(button, 'handlers', undefined)
  dispatcher.handle(mouse('press', 'left', 1, 1))
  const result = dispatcher.handle(mouse('release', 'left', 1, 1))
  assert.equal(clicks, 1)
  assert.equal(result.handled, false)
})
