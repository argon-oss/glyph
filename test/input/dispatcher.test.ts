import assert from 'node:assert/strict'
import test from 'node:test'
import {removeChild, type DOMElement} from '../../src/dom/index.ts'
import {
  createDispatcher,
  createFocusManager,
  keyOf,
  type ClickEvent,
  type FocusEvent,
  type InputHandlers,
  type InputPasteEvent,
  type KeyboardEvent,
  type KeyEvent,
  type KeyModifiers,
  type MouseEvent,
  type PasteEvent,
  type WheelDirection,
  type WheelEvent,
} from '../../src/input/index.ts'
import {box, rect, rects, root, tabbable} from './fixtures.ts'

const NONE: KeyModifiers = {ctrl: false, shift: false, meta: false, super: false}

function key(text: string | null, name: KeyEvent['name'], modifiers: Partial<KeyModifiers> = {}): KeyEvent {
  return {
    type: 'key',
    text,
    name,
    modifiers: {...NONE, ...modifiers},
    eventType: 1,
    sequence: text ?? name ?? '',
  }
}

function mouse(kind: MouseEvent['kind'], button: MouseEvent['button'], x: number, y: number): MouseEvent {
  return {type: 'mouse', kind, button, wheel: null, x, y, modifiers: NONE}
}

function wheel(x: number, y: number, direction: WheelDirection = 'up'): MouseEvent {
  return {type: 'mouse', kind: 'wheel', button: 'none', wheel: direction, x, y, modifiers: NONE}
}

function paste(text: string): PasteEvent {
  return {type: 'paste', text}
}

function handlersOf(map: Map<DOMElement, InputHandlers>) {
  return (element: DOMElement): InputHandlers | undefined => map.get(element)
}

test('dispatcher: keydown targets the active element, bubbles to ancestors, and root gets it when nothing is focused', () => {
  const child = tabbable(box(), 0)
  const app = root(child)
  const log: string[] = []
  const map = new Map<DOMElement, InputHandlers>([
    [child, {onKeyDown: (event) => log.push(`child:${event.key}:${event.ctrl}`)}],
    [app, {onKeyDown: (event) => log.push(`root:${event.key}:${event.ctrl}`)}],
  ])
  const dispatcher = createDispatcher(app, {handlers: handlersOf(map)})
  const first = dispatcher.handle(key('c', null, {ctrl: true}))
  assert.deepEqual(first, {status: 'dispatched', handled: true, defaultPrevented: false})
  assert.deepEqual(log, ['root:c:true'])

  log.length = 0
  dispatcher.focus.focus(child)
  dispatcher.handle(key(null, 'up'))
  assert.deepEqual(log, ['child:up:false', 'root:up:false'])
  assert.equal(dispatcher.focus.activeElement(), child)
})

test('dispatcher: key mapping — named keys, printable text, control letters', () => {
  assert.equal(keyOf(key(null, 'up')), 'up')
  assert.equal(keyOf(key(null, 'return')), 'return')
  assert.equal(keyOf(key(null, 'escape')), 'escape')
  assert.equal(keyOf(key(null, 'tab')), 'tab')
  assert.equal(keyOf(key(null, 'f1')), 'f1')
  assert.equal(keyOf(key(null, 'space', {ctrl: true})), 'space')
  assert.equal(keyOf(key('a', null)), 'a')
  assert.equal(keyOf(key('\u0003', null, {ctrl: true})), 'c')
  assert.equal(keyOf(key('\u0001', null, {ctrl: true})), 'a')
  assert.equal(keyOf(key('\x1a', null, {ctrl: true})), 'z')
})

test('dispatcher: keyboard event carries modifiers and eventType', () => {
  const app = root()
  const seen: KeyboardEvent[] = []
  const dispatcher = createDispatcher(app, {
    handlers: () => ({
      onKeyDown: (event) => {
        seen.push(event)
      },
    }),
  })
  dispatcher.handle({...key('x', null, {shift: true, meta: true}), eventType: 2})
  assert.equal(seen.length, 1)
  const event = seen[0]
  assert.ok(event !== undefined)
  assert.equal(event.type, 'keydown')
  assert.equal(event.key, 'x')
  assert.equal(event.ctrl, false)
  assert.equal(event.shift, true)
  assert.equal(event.meta, true)
  assert.equal(event.super, false)
  assert.equal(event.eventType, 2)
  assert.equal(event.target, app)
  assert.equal(event.currentTarget, app)
})

test('dispatcher: capture runs root -> target then bubble target -> root', () => {
  const leaf = tabbable(box(), 0)
  const middle = box(leaf)
  const app = root(middle)
  const log: string[] = []
  const map = new Map<DOMElement, InputHandlers>([
    [app, {onKeyDownCapture: () => log.push('root:capture'), onKeyDown: () => log.push('root:bubble')}],
    [middle, {onKeyDownCapture: () => log.push('middle:capture'), onKeyDown: () => log.push('middle:bubble')}],
    [leaf, {onKeyDownCapture: () => log.push('leaf:capture'), onKeyDown: () => log.push('leaf:bubble')}],
  ])
  const dispatcher = createDispatcher(app, {handlers: handlersOf(map)})
  dispatcher.focus.focus(leaf)
  dispatcher.handle(key('a', null))
  assert.deepEqual(log, [
    'root:capture',
    'middle:capture',
    'leaf:capture',
    'leaf:bubble',
    'middle:bubble',
    'root:bubble',
  ])
})

test('dispatcher: stopPropagation stops at the next node boundary; stopImmediatePropagation stops at once', () => {
  const leaf = tabbable(box(), 0)
  const middle = box(leaf)
  const app = root(middle)
  const log: string[] = []
  const map = new Map<DOMElement, InputHandlers>([
    [app, {onKeyDownCapture: () => log.push('root:capture'), onKeyDown: () => log.push('root:bubble')}],
    [
      middle,
      {
        onKeyDownCapture: (event) => {
          log.push('middle:capture')
          event.stopPropagation()
        },
        onKeyDown: () => log.push('middle:bubble'),
      },
    ],
    [
      leaf,
      {
        onKeyDownCapture: (event) => {
          log.push('leaf:capture')
          event.stopImmediatePropagation()
        },
        onKeyDown: () => log.push('leaf:bubble'),
      },
    ],
  ])
  const dispatcher = createDispatcher(app, {handlers: handlersOf(map)})
  dispatcher.focus.focus(leaf)
  dispatcher.handle(key('a', null))
  // Capture root runs, middle capture stops propagation, so leaf is never reached.
  assert.deepEqual(log, ['root:capture', 'middle:capture'])

  // On the target, stopImmediatePropagation skips the bubble handler of the same node.
  const targetLog: string[] = []
  const leaf2 = tabbable(box(), 0)
  const app2 = root(leaf2)
  const map2 = new Map<DOMElement, InputHandlers>([
    [app2, {onKeyDown: () => targetLog.push('root:bubble')}],
    [
      leaf2,
      {
        onKeyDownCapture: (event) => {
          targetLog.push('leaf:capture')
          event.stopImmediatePropagation()
        },
        onKeyDown: () => targetLog.push('leaf:bubble'),
      },
    ],
  ])
  const d2 = createDispatcher(app2, {handlers: handlersOf(map2)})
  d2.focus.focus(leaf2)
  d2.handle(key('a', null))
  assert.deepEqual(targetLog, ['leaf:capture'])
})

test('dispatcher: stopPropagation in bubble phase lets the remaining handler on the same node run, then stops', () => {
  const leaf = tabbable(box(), 0)
  const app = root(leaf)
  const log: string[] = []
  const map = new Map<DOMElement, InputHandlers>([
    [app, {onKeyDown: () => log.push('root:bubble')}],
    [leaf, {onKeyDown: (event) => { log.push('leaf:bubble'); event.stopPropagation() }}],
  ])
  const dispatcher = createDispatcher(app, {handlers: handlersOf(map)})
  dispatcher.focus.focus(leaf)
  dispatcher.handle(key('a', null))
  assert.deepEqual(log, ['leaf:bubble'])
})

test('dispatcher: preventDefault is reflected in the result, exceptions propagate', () => {
  const app = root()
  const dispatcher = createDispatcher(app, {
    handlers: () => ({
      onKeyDown: (event) => event.preventDefault(),
    }),
  })
  assert.deepEqual(dispatcher.handle(key('a', null)), {status: 'dispatched', handled: true, defaultPrevented: true})

  const throwing = createDispatcher(root(), {
    handlers: () => ({
      onKeyDown: () => {
        throw new Error('handler failed')
      },
    }),
  })
  assert.throws(() => throwing.handle(key('a', null)), /handler failed/)
})

test('dispatcher: Tab and Shift+Tab move focus only when the keydown was not prevented', () => {
  const a = tabbable(box(), 0)
  const b = tabbable(box(), 1)
  const app = root(a, b)
  const dispatcher = createDispatcher(app)
  dispatcher.handle(key(null, 'tab'))
  assert.equal(dispatcher.focus.activeElement(), a)
  dispatcher.handle(key(null, 'tab'))
  assert.equal(dispatcher.focus.activeElement(), b)
  dispatcher.handle(key(null, 'tab', {shift: true}))
  assert.equal(dispatcher.focus.activeElement(), a)

  // Ctrl+Tab and Meta+Tab do not move focus.
  dispatcher.handle(key(null, 'tab', {ctrl: true}))
  dispatcher.handle(key(null, 'tab', {meta: true}))
  assert.equal(dispatcher.focus.activeElement(), a)

  const prevented = createDispatcher(root(tabbable(box(), 0)), {
    handlers: () => ({onKeyDown: (event) => event.preventDefault()}),
  })
  const result = prevented.handle(key(null, 'tab'))
  assert.equal(result.defaultPrevented, true)
  assert.equal(prevented.focus.activeElement(), null)
})

test('dispatcher: Tab moves focus only on a press, never on repeat or release', () => {
  const a = tabbable(box(), 0)
  const b = tabbable(box(), 1)
  const app = root(a, b)
  const dispatcher = createDispatcher(app)
  dispatcher.handle(key(null, 'tab'))
  assert.equal(dispatcher.focus.activeElement(), a)
  // A kitty release and a repeat are still dispatched, but neither cycles focus.
  dispatcher.handle({...key(null, 'tab'), eventType: 3})
  assert.equal(dispatcher.focus.activeElement(), a)
  dispatcher.handle({...key(null, 'tab'), eventType: 2})
  assert.equal(dispatcher.focus.activeElement(), a)
  dispatcher.handle(key(null, 'tab'))
  assert.equal(dispatcher.focus.activeElement(), b)
  dispatcher.handle({...key(null, 'tab', {shift: true}), eventType: 3})
  assert.equal(dispatcher.focus.activeElement(), b)
})

test('dispatcher: a throwing handler leaves the event reset to its target with phase none', () => {
  const leaf = tabbable(box(), 0)
  const app = root(leaf)
  const seen: KeyboardEvent[] = []
  const dispatcher = createDispatcher(app, {
    handlers: (element) => element === app
      ? {
          onKeyDown: (event) => {
            seen.push(event)
            throw new Error('handler failed')
          },
        }
      : undefined,
  })
  dispatcher.focus.focus(leaf)
  assert.throws(() => dispatcher.handle(key('a', null)), /handler failed/)
  const event = seen[0]
  assert.ok(event !== undefined)
  assert.equal(event.currentTarget, leaf)
  assert.equal(event.currentTarget, event.target)
  assert.equal(event.eventPhase, 'none')
})

test('dispatcher: non-Tab keys such as Escape dispatch without moving focus', () => {
  const a = tabbable(box(), 0)
  const b = tabbable(box(), 1)
  const app = root(a, b)
  const seen: string[] = []
  const dispatcher = createDispatcher(app, {
    handlers: () => ({onKeyDown: (event) => seen.push(event.key)}),
  })
  dispatcher.focus.focus(a)
  dispatcher.handle(key(null, 'escape'))
  // onKeyDown is installed on every node, so bubbling reaches `a` then `root`.
  assert.deepEqual(seen, ['escape', 'escape'])
  assert.equal(dispatcher.focus.activeElement(), a)
})

test('dispatcher: keydown target is the active element even when it is detached from the root', () => {
  const a = tabbable(box(), 0)
  const b = tabbable(box(), 1)
  const app = root(a, b)
  const log: string[] = []
  const map = new Map<DOMElement, InputHandlers>([
    [a, {onKeyDown: () => log.push('a')}],
    [app, {onKeyDown: () => log.push('root')}],
  ])
  const dispatcher = createDispatcher(app, {handlers: handlersOf(map)})
  dispatcher.focus.focus(a)
  removeChild(app, a)
  dispatcher.handle(key('x', null))
  assert.deepEqual(log, ['a'])
})

test('dispatcher: focus and blur handlers bubble with relatedTarget, capture root first', () => {
  const a = tabbable(box(), 0)
  const b = tabbable(box(), 1)
  const app = root(a, b)
  const log: string[] = []
  const map = new Map<DOMElement, InputHandlers>([
    [
      app,
      {
        onFocusCapture: (event) => log.push(`root:focusCapture:${event.relatedTarget === null ? 'null' : (event.relatedTarget.attributes.tabIndex ?? '?')}`),
        onBlur: (event) => log.push(`root:blur:${event.relatedTarget === null ? 'null' : event.relatedTarget.attributes.tabIndex}`),
      },
    ],
    [
      a,
      {
        onFocus: (event) => log.push(`a:focus:${event.relatedTarget === null ? 'null' : event.relatedTarget.attributes.tabIndex}`),
        onBlur: () => log.push('a:blur'),
      },
    ],
    [b, {onFocus: () => log.push('b:focus')}],
  ])
  const dispatcher = createDispatcher(app, {handlers: handlersOf(map)})
  dispatcher.focus.focus(a)
  assert.deepEqual(log, ['root:focusCapture:null', 'a:focus:null'])
  log.length = 0
  dispatcher.focus.focus(b)
  // Blur bubbles from the target up; focus capture runs root -> target.
  assert.deepEqual(log, ['a:blur', 'root:blur:1', 'root:focusCapture:0', 'b:focus'])
  log.length = 0
  dispatcher.focus.blur()
  // b has no blur handler; blur bubbles from b up to root.
  assert.deepEqual(log, ['root:blur:null'])
})

test('dispatcher: a focus handler that prevents default does not cancel the focus change', () => {
  const a = tabbable(box(), 0)
  const app = root(a)
  const dispatcher = createDispatcher(app, {
    handlers: () => ({onFocus: (event: FocusEvent) => event.preventDefault()}),
  })
  dispatcher.focus.focus(a)
  assert.equal(dispatcher.focus.activeElement(), a)
})

test('dispatcher: click requires press and release on the same hit target and bubbles with per-node local coords', () => {
  const button = tabbable(box(), 0)
  const app = root(button)
  const map = new Map<DOMElement, InputHandlers>([
    [button, {onClick: (event: ClickEvent) => log.push(`button:${event.col},${event.row}:${event.localCol},${event.localRow}`)}],
    [app, {onClick: (event: ClickEvent) => log.push(`root:${event.col},${event.row}:${event.localCol},${event.localRow}`)}],
  ])
  const log: string[] = []
  const dispatcher = createDispatcher(app, {
    rects: rects([app, rect(0, 0, 20, 10)], [button, rect(5, 2, 4, 2)]),
    handlers: handlersOf(map),
    cellIsBlank: (col, row) => col === 6 && row === 2,
  })

  // Release without press does nothing.
  assert.deepEqual(dispatcher.handle(mouse('release', 'left', 6, 2)), {status: 'ignored', handled: false, defaultPrevented: false})
  assert.deepEqual(log, [])

  dispatcher.handle(mouse('press', 'left', 6, 2))
  // Press alone does not focus or click: those happen on release.
  assert.equal(dispatcher.focus.activeElement(), null)
  const released = dispatcher.handle(mouse('release', 'left', 7, 3))
  assert.deepEqual(released, {status: 'dispatched', handled: true, defaultPrevented: false})
  assert.equal(dispatcher.focus.activeElement(), button)
  assert.deepEqual(log, ['button:7,3:2,1', 'root:7,3:7,3'])

  // Press on one target, release on another: no click.
  log.length = 0
  dispatcher.handle(mouse('press', 'left', 6, 2))
  dispatcher.handle(mouse('release', 'left', 1, 1))
  assert.deepEqual(log, [])

  // A press followed by a drag and release on the same target still clicks once.
  dispatcher.handle(mouse('press', 'left', 6, 2))
  dispatcher.handle(mouse('drag', 'left', 7, 2))
  dispatcher.handle(mouse('release', 'left', 7, 2))
  assert.deepEqual(log, ['button:7,2:2,0', 'root:7,2:7,2'])
})

test('dispatcher: click records cellIsBlank and per-event fields', () => {
  const app = root()
  const seen: ClickEvent[] = []
  const dispatcher = createDispatcher(app, {
    rects: rects([app, rect(0, 0, 10, 5)]),
    handlers: () => ({
      onClick: (event) => {
        seen.push(event)
      },
    }),
    cellIsBlank: () => true,
  })
  dispatcher.handle(mouse('press', 'left', 3, 1))
  dispatcher.handle(mouse('release', 'left', 3, 1))
  const click = seen[0]
  assert.ok(click !== undefined)
  assert.equal(click.type, 'click')
  assert.equal(click.col, 3)
  assert.equal(click.row, 1)
  assert.equal(click.cellIsBlank, true)
  assert.equal(click.target, app)
  assert.equal(click.currentTarget, app)
  assert.equal(click.defaultPrevented, false)
})

test('dispatcher: click focuses the nearest ancestor with a numeric tabIndex, not negative or none', () => {
  const inner = box()
  const negative = tabbable(box(inner), -1)
  const plain = box(negative)
  const focusable = tabbable(box(plain), 0)
  const app = root(focusable)
  const dispatcher = createDispatcher(app, {
    rects: rects(
      [app, rect(0, 0, 30, 10)],
      [focusable, rect(0, 0, 20, 10)],
      [plain, rect(0, 0, 15, 10)],
      [negative, rect(0, 0, 10, 10)],
      [inner, rect(2, 2, 3, 3)],
    ),
  })
  // `negative` is the nearest numeric tabIndex ancestor, so it gets focus.
  dispatcher.handle(mouse('press', 'left', 3, 3))
  dispatcher.handle(mouse('release', 'left', 3, 3))
  assert.equal(dispatcher.focus.activeElement(), negative)

  // No numeric tabIndex anywhere above the hit: focus is unchanged.
  const bare = root(box(box()))
  const d2 = createDispatcher(bare, {rects: rects([bare, rect(0, 0, 10, 10)])})
  d2.handle(mouse('press', 'left', 1, 1))
  d2.handle(mouse('release', 'left', 1, 1))
  assert.equal(d2.focus.activeElement(), null)
})

test('dispatcher: a click on a focusable target fires click even when a handler prevents default', () => {
  const app = root()
  let prevented = false
  const dispatcher = createDispatcher(app, {
    rects: rects([app, rect(0, 0, 10, 5)]),
    handlers: () => ({onClick: (event) => { event.preventDefault(); prevented = event.defaultPrevented }}),
  })
  dispatcher.handle(mouse('press', 'left', 1, 1))
  const result = dispatcher.handle(mouse('release', 'left', 1, 1))
  assert.equal(prevented, true)
  assert.equal(result.defaultPrevented, true)
})

test('dispatcher: left press starts a selection, drag updates its focus, release finishes it', () => {
  const app = root()
  const dispatcher = createDispatcher(app, {rects: rects([app, rect(0, 0, 20, 10)])})
  dispatcher.handle(mouse('press', 'left', 2, 1))
  assert.equal(dispatcher.selection.isDragging, true)
  assert.deepEqual(dispatcher.selection.anchor, {col: 2, row: 1})
  assert.equal(dispatcher.selection.focus, null)
  dispatcher.handle(mouse('drag', 'left', 5, 2))
  assert.deepEqual(dispatcher.selection.focus, {col: 5, row: 2})
  dispatcher.handle(mouse('drag', 'left', 7, 3))
  assert.deepEqual(dispatcher.selection.focus, {col: 7, row: 3})
  dispatcher.handle(mouse('release', 'left', 7, 3))
  assert.equal(dispatcher.selection.isDragging, false)
  assert.deepEqual(dispatcher.selection.focus, {col: 7, row: 3})
})

test('dispatcher: a press outside every painted rect clears an existing selection', () => {
  const app = root()
  const dispatcher = createDispatcher(app, {rects: rects([app, rect(0, 0, 10, 5)])})
  dispatcher.handle(mouse('press', 'left', 2, 1))
  dispatcher.handle(mouse('drag', 'left', 4, 1))
  dispatcher.handle(mouse('release', 'left', 4, 1))
  assert.notEqual(dispatcher.selection.anchor, null)
  dispatcher.handle(mouse('press', 'left', 50, 50))
  assert.equal(dispatcher.selection.anchor, null)
  assert.equal(dispatcher.selection.focus, null)
  assert.equal(dispatcher.selection.isDragging, false)
})

test('dispatcher: mouse press/release with other buttons are ignored', () => {
  const app = tabbable(box(), 0)
  const tree = root(app)
  let clicks = 0
  const dispatcher = createDispatcher(tree, {
    rects: rects([tree, rect(0, 0, 10, 5)], [app, rect(0, 0, 10, 5)]),
    handlers: () => ({onClick: () => { clicks++ }}),
  })
  for (const button of ['middle', 'right', 'none'] as const) {
    assert.equal(dispatcher.handle(mouse('press', button, 1, 1)).status, 'ignored')
    assert.equal(dispatcher.handle(mouse('release', button, 1, 1)).status, 'ignored')
  }
  // A wheel over a hit element with no onWheel handler is dispatched, unhandled.
  assert.deepEqual(dispatcher.handle(wheel(1, 1)), {status: 'dispatched', handled: false, defaultPrevented: false})
  // A right press does not arm a click for the following left release.
  dispatcher.handle(mouse('press', 'right', 1, 1))
  dispatcher.handle(mouse('release', 'left', 1, 1))
  assert.equal(clicks, 0)
  assert.equal(dispatcher.selection.anchor, null)
  assert.equal(dispatcher.focus.activeElement(), null)
  // Non-left press/release do not arm selections either.
  dispatcher.handle(mouse('press', 'right', 1, 1))
  assert.equal(dispatcher.selection.isDragging, false)
})

test('dispatcher: wheel bubbles from the hit element with per-node local coords and changes neither focus nor selection', () => {
  const child = tabbable(box(), 0)
  const app = root(child)
  const log: string[] = []
  const seen: WheelEvent[] = []
  const map = new Map<DOMElement, InputHandlers>([
    [child, {onWheel: (event: WheelEvent) => { seen.push(event); log.push(`child:${event.wheel}:${event.col},${event.row}:${event.localCol},${event.localRow}:${event.delta}`) }}],
    [app, {onWheel: (event: WheelEvent) => log.push(`root:${event.localCol},${event.localRow}`)}],
  ])
  const dispatcher = createDispatcher(app, {
    rects: rects([app, rect(0, 0, 30, 10)], [child, rect(5, 2, 8, 4)]),
    handlers: handlersOf(map),
  })
  const result = dispatcher.handle(wheel(7, 3, 'down'))
  assert.deepEqual(result, {status: 'dispatched', handled: true, defaultPrevented: false})
  assert.deepEqual(log, ['child:down:7,3:2,1:3', 'root:7,3'])
  const event = seen[0]
  assert.ok(event !== undefined)
  assert.equal(event.type, 'wheel')
  assert.equal(event.target, child)
  assert.equal(event.currentTarget, child)
  assert.equal(event.eventPhase, 'none')
  assert.equal(dispatcher.focus.activeElement(), null)
  assert.equal(dispatcher.selection.anchor, null)
  assert.equal(dispatcher.selection.isDragging, false)
})

test('dispatcher: wheel deltas are the conventional row counts and preventDefault is reflected', () => {
  const app = root(box())
  const child = app.children[0]
  assert.ok(child !== undefined && child.nodeName !== '#text')
  const deltas: number[] = []
  const dispatcher = createDispatcher(app, {
    rects: rects([app, rect(0, 0, 20, 10)], [child, rect(0, 0, 10, 5)]),
    handlers: (element) => element === child ? {onWheel: (event: WheelEvent) => { deltas.push(event.delta); event.preventDefault() }} : undefined,
  })
  for (const direction of ['up', 'down', 'left', 'right'] as const) {
    assert.deepEqual(dispatcher.handle(wheel(1, 1, direction)), {status: 'dispatched', handled: true, defaultPrevented: true})
  }
  assert.deepEqual(deltas, [-3, 3, -3, 3])
})

test('dispatcher: wheel outside every painted rect, or with no direction, is ignored', () => {
  const app = root(box())
  let calls = 0
  const dispatcher = createDispatcher(app, {
    rects: rects([app, rect(0, 0, 10, 5)]),
    handlers: () => ({onWheel: () => { calls++ }}),
  })
  assert.deepEqual(dispatcher.handle(wheel(50, 50)), {status: 'ignored', handled: false, defaultPrevented: false})
  assert.deepEqual(
    dispatcher.handle({type: 'mouse', kind: 'wheel', button: 'none', wheel: null, x: 1, y: 1, modifiers: NONE}),
    {status: 'ignored', handled: false, defaultPrevented: false},
  )
  assert.equal(calls, 0)
})

test('dispatcher: hover move diffs enter/leave over the ancestors with handlers, no bubbling', () => {
  const inner = box()
  const outer = box(inner)
  const other = box()
  const app = root(outer, other)
  const log: string[] = []
  const map = new Map<DOMElement, InputHandlers>([
    [outer, {onMouseEnter: () => log.push('outer:enter'), onMouseLeave: () => log.push('outer:leave')}],
    [inner, {onMouseEnter: () => log.push('inner:enter'), onMouseLeave: () => log.push('inner:leave')}],
    [other, {onMouseEnter: () => log.push('other:enter'), onMouseLeave: () => log.push('other:leave')}],
  ])
  const dispatcher = createDispatcher(app, {
    rects: rects(
      [app, rect(0, 0, 30, 10)],
      [outer, rect(0, 0, 10, 5)],
      [inner, rect(2, 1, 4, 3)],
      [other, rect(15, 0, 10, 5)],
    ),
    handlers: handlersOf(map),
  })
  dispatcher.handle(mouse('move', 'none', 0, 4))
  assert.deepEqual(log, ['outer:enter'])
  log.length = 0
  // Moving into the child stays inside outer: no leave/enter for outer.
  dispatcher.handle(mouse('move', 'none', 3, 2))
  assert.deepEqual(log, ['inner:enter'])
  log.length = 0
  // Moving to the other sibling leaves inner and outer, enters other.
  dispatcher.handle(mouse('move', 'none', 16, 1))
  assert.deepEqual(log, ['inner:leave', 'outer:leave', 'other:enter'])
  log.length = 0
  // Moving to a gap clears hover and fires leave.
  dispatcher.handle(mouse('move', 'none', 12, 8))
  assert.deepEqual(log, ['other:leave'])
  log.length = 0
  dispatcher.handle(mouse('move', 'none', 16, 1))
  log.length = 0
  // A hovered node removed from the tree does not receive a leave.
  const saved = map.get(other)
  assert.ok(saved !== undefined)
  log.length = 0
  removeChild(app, other)
  dispatcher.handle(mouse('move', 'none', 12, 8))
  // The detached node gets no leave callback.
  assert.deepEqual(log, [])
})

test('dispatcher: jumping from outside into a nested child enters outermost-first and leaves deepest-first', () => {
  const inner = box()
  const outer = box(inner)
  const app = root(outer)
  const log: string[] = []
  const map = new Map<DOMElement, InputHandlers>([
    [outer, {onMouseEnter: () => log.push('outer:enter'), onMouseLeave: () => log.push('outer:leave')}],
    [inner, {onMouseEnter: () => log.push('inner:enter'), onMouseLeave: () => log.push('inner:leave')}],
  ])
  const dispatcher = createDispatcher(app, {
    rects: rects(
      [app, rect(0, 0, 30, 10)],
      [outer, rect(0, 0, 10, 5)],
      [inner, rect(2, 1, 4, 3)],
    ),
    handlers: handlersOf(map),
  })
  // One move from outside straight into the inner child.
  dispatcher.handle(mouse('move', 'none', 3, 2))
  assert.deepEqual(log, ['outer:enter', 'inner:enter'])
  log.length = 0
  dispatcher.handle(mouse('move', 'none', 12, 8))
  assert.deepEqual(log, ['inner:leave', 'outer:leave'])
})

test('dispatcher: a throwing hover handler keeps the previous hover state so a later move retries', () => {
  const inner = box()
  const app = root(inner)
  let fail = true
  let enters = 0
  let leaves = 0
  const map = new Map<DOMElement, InputHandlers>([
    [
      inner,
      {
        onMouseEnter: () => {
          enters++
          if (fail) throw new Error('enter failed')
        },
        onMouseLeave: () => {
          leaves++
        },
      },
    ],
  ])
  const dispatcher = createDispatcher(app, {
    rects: rects([app, rect(0, 0, 20, 10)], [inner, rect(0, 0, 5, 5)]),
    handlers: handlersOf(map),
  })
  assert.throws(() => dispatcher.handle(mouse('move', 'none', 1, 1)), /enter failed/)
  assert.equal(enters, 1)
  // The failed enter was not recorded as hovered: the same move retries it.
  fail = false
  dispatcher.handle(mouse('move', 'none', 1, 1))
  assert.equal(enters, 2)
  // Now the hover is recorded, so staying put does not re-enter.
  dispatcher.handle(mouse('move', 'none', 1, 1))
  assert.equal(enters, 2)
  dispatcher.handle(mouse('move', 'none', 10, 2))
  assert.equal(leaves, 1)
})

test('dispatcher: hover on a detached node does not fire leave', () => {
  const target = box()
  const app = root(target)
  const log: string[] = []
  const map = new Map<DOMElement, InputHandlers>([
    [target, {onMouseLeave: () => log.push('leave')}],
  ])
  const dispatcher = createDispatcher(app, {
    rects: rects([app, rect(0, 0, 10, 5)], [target, rect(0, 0, 5, 5)]),
    handlers: handlersOf(map),
  })
  dispatcher.handle(mouse('move', 'none', 1, 1))
  removeChild(app, target)
  // Target no longer has a rect and is detached: moving away must not call it.
  dispatcher.setRects(rects([app, rect(0, 0, 10, 5)]))
  dispatcher.handle(mouse('move', 'none', 1, 1))
  assert.deepEqual(log, [])
})

test('dispatcher: paste goes to the focused element and bubbles to the root', () => {
  const input = tabbable(box(), 0)
  const app = root(input)
  const log: string[] = []
  const map = new Map<DOMElement, InputHandlers>([
    [input, {
      onPasteCapture: (event: InputPasteEvent) => log.push(`input:capture:${event.text}`),
      onPaste: (event: InputPasteEvent) => log.push(`input:${event.text}`),
    }],
    [app, {onPaste: (event: InputPasteEvent) => log.push(`root:${event.text}`)}],
  ])
  const dispatcher = createDispatcher(app, {handlers: handlersOf(map)})

  const toRoot = dispatcher.handle(paste('abc'))
  assert.deepEqual(toRoot, {status: 'dispatched', handled: true, defaultPrevented: false})
  assert.deepEqual(log, ['root:abc'])

  log.length = 0
  dispatcher.focus.focus(input)
  dispatcher.handle(paste('xyz'))
  assert.deepEqual(log, ['input:capture:xyz', 'input:xyz', 'root:xyz'])
})

test('dispatcher: paste events carry type and text, and a handler exception propagates', () => {
  const app = root()
  const seen: InputPasteEvent[] = []
  const dispatcher = createDispatcher(app, {
    handlers: () => ({
      onPaste: (event) => {
        seen.push(event)
      },
    }),
  })
  dispatcher.handle(paste('hello'))
  const event = seen[0]
  assert.ok(event !== undefined)
  assert.equal(event.type, 'paste')
  assert.equal(event.text, 'hello')
  assert.equal(event.target, app)

  const throwing = createDispatcher(root(), {
    handlers: () => ({
      onPaste: () => {
        throw new Error('paste failed')
      },
    }),
  })
  assert.throws(() => throwing.handle(paste('x')), /paste failed/)
})

test('dispatcher: response events are not dispatched', () => {
  const app = root()
  let calls = 0
  const dispatcher = createDispatcher(app, {
    handlers: () => ({
      onKeyDown: () => { calls++ },
      onClick: () => { calls++ },
      onPaste: () => { calls++ },
      onFocus: () => { calls++ },
    }),
  })
  const result = dispatcher.handle({type: 'response', response: {type: 'da1', params: [62]}})
  assert.deepEqual(result, {status: 'response', handled: false, defaultPrevented: false})
  assert.equal(calls, 0)
})

test('dispatcher: setRects refreshes hit testing for later clicks', () => {
  const button = tabbable(box(), 0)
  const app = root(button)
  let clicks = 0
  const map = new Map<DOMElement, InputHandlers>([[button, {onClick: () => { clicks++ }}]])
  const dispatcher = createDispatcher(app, {
    rects: rects([app, rect(0, 0, 20, 10)], [button, rect(0, 0, 4, 2)]),
    handlers: handlersOf(map),
  })
  dispatcher.handle(mouse('press', 'left', 6, 5))
  dispatcher.handle(mouse('release', 'left', 6, 5))
  assert.equal(clicks, 0)
  dispatcher.setRects(rects([app, rect(0, 0, 20, 10)], [button, rect(5, 4, 4, 2)]))
  dispatcher.handle(mouse('press', 'left', 6, 5))
  dispatcher.handle(mouse('release', 'left', 6, 5))
  assert.equal(clicks, 1)
})

test('dispatcher: a caller-supplied focus manager is used for routing and tab movement', () => {
  const a = tabbable(box(), 0)
  const b = tabbable(box(), 1)
  const app = root(a, b)
  const focus = createFocusManager({root: () => app, dispatch: () => true})
  focus.focus(b)
  const seen: string[] = []
  const dispatcher = createDispatcher(app, {
    focus,
    handlers: () => ({onKeyDown: (event) => { if (event.key !== 'tab') seen.push(event.key) }}),
  })
  assert.equal(dispatcher.focus, focus)
  dispatcher.handle(key(null, 'tab'))
  assert.equal(focus.activeElement(), a)
  dispatcher.handle(key('z', null))
  // onKeyDown is installed on every node, so bubbling delivers z to a then root.
  assert.deepEqual(seen, ['z', 'z'])
})

test('dispatcher: the default dispatch has no handlers and never marks events handled', () => {
  const app = root()
  const dispatcher = createDispatcher(app)
  assert.deepEqual(dispatcher.handle(key('a', null)), {status: 'dispatched', handled: false, defaultPrevented: false})
  assert.deepEqual(dispatcher.handle(paste('x')), {status: 'dispatched', handled: false, defaultPrevented: false})
  assert.deepEqual(dispatcher.handle(mouse('press', 'left', 0, 0)), {status: 'ignored', handled: false, defaultPrevented: false})
})
