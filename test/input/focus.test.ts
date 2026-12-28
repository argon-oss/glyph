import assert from 'node:assert/strict'
import test from 'node:test'
import {removeChild, type DOMElement} from '../../src/dom/index.ts'
import {createFocusManager, type FocusEvent, type FocusManager} from '../../src/input/index.ts'
import {box, root, tabbable} from './fixtures.ts'

function setup(tree: DOMElement): {manager: FocusManager; events: FocusEvent[]; log: string[]} {
  const events: FocusEvent[] = []
  const log: string[] = []
  const manager = createFocusManager({
    root: () => tree,
    dispatch: (target, event) => {
      events.push(event)
      log.push(`${event.type}:${target.attributes.tabIndex ?? '?'}:${event.relatedTarget?.attributes.tabIndex ?? 'null'}`)
      return true
    },
  })
  return {manager, events, log}
}

test('focus: initial state is null and enabled', () => {
  const {manager} = setup(root())
  assert.equal(manager.activeElement(), null)
  assert.equal(manager.isEnabled(), true)
})

test('focus: focus sets active and fires focus on the new element and blur on the old one with relatedTarget', () => {
  const a = tabbable(box(), 1)
  const b = tabbable(box(), 2)
  const {manager, events, log} = setup(root(a, b))
  manager.focus(a)
  assert.equal(manager.activeElement(), a)
  assert.deepEqual(log, ['focus:1:null'])
  assert.equal(events[0]?.target, a)
  assert.equal(events[0]?.currentTarget, a)
  assert.equal(events[0]?.relatedTarget, null)

  manager.focus(b)
  assert.equal(manager.activeElement(), b)
  assert.deepEqual(log, ['focus:1:null', 'blur:1:2', 'focus:2:1'])
  assert.equal(events[1]?.target, a)
  assert.equal(events[1]?.relatedTarget, b)
  assert.equal(events[2]?.target, b)
  assert.equal(events[2]?.relatedTarget, a)
})

test('focus: re-focusing the active element is a no-op', () => {
  const a = tabbable(box(), 1)
  const {manager, log} = setup(root(a))
  manager.focus(a)
  manager.focus(a)
  assert.deepEqual(log, ['focus:1:null'])
})

test('focus: focusing a detached node is a no-op — no blur, no events, no history change', () => {
  const a = tabbable(box(), 1)
  const b = tabbable(box(), 2)
  const detached = tabbable(box(), 99)
  const tree = root(a, b)
  const {manager, log} = setup(tree)
  manager.focus(detached)
  assert.equal(manager.activeElement(), null)
  assert.deepEqual(log, [])

  manager.focus(a)
  manager.focus(b)
  log.length = 0
  // Every entry point that goes through focus inherits the attachment guard.
  manager.focus(detached)
  manager.handleAutoFocus(detached)
  manager.handleClickFocus(detached)
  assert.equal(manager.activeElement(), b)
  assert.deepEqual(log, [])
  // History is untouched: removing b still restores a.
  removeChild(tree, b)
  manager.handleNodeRemoved(b)
  assert.equal(manager.activeElement(), a)
})

test('focus: blur clears active and fires blur with relatedTarget null', () => {
  const a = tabbable(box(), 1)
  const {manager, events} = setup(root(a))
  manager.focus(a)
  manager.blur()
  assert.equal(manager.activeElement(), null)
  assert.deepEqual(events.map(e => [e.type, e.relatedTarget]), [
    ['focus', null],
    ['blur', null],
  ])
  manager.blur()
  assert.equal(events.length, 2)
})

test('focus: history keeps at most 32 entries, evicting the oldest', () => {
  const nodes: DOMElement[] = []
  for (let i = 0; i < 40; i++) nodes.push(tabbable(box(), i))
  const tree = root(...nodes)
  const {manager} = setup(tree)
  for (const node of nodes) manager.focus(node)
  // Active is 39; pushes 0..38 bounded to 32 keep nodes 7..38: nodes 0..6 were
  // evicted from the history.
  const removeAndRestore = (node: DOMElement): void => {
    removeChild(tree, node)
    manager.handleNodeRemoved(node)
  }
  removeAndRestore(nodes[39] as DOMElement)
  assert.equal(manager.activeElement(), nodes[38])
  for (let i = 38; i >= 8; i--) removeAndRestore(nodes[i] as DOMElement)
  assert.equal(manager.activeElement(), nodes[7])
  removeAndRestore(nodes[7] as DOMElement)
  assert.equal(manager.activeElement(), null)
  // Nodes 0..6 are still attached and were never restored: they were evicted.
  assert.equal(nodes[6]?.parent, tree)
})

test('focus: re-focusing an element in the history makes it active and leaves the previous element newest in the history', () => {
  const a = tabbable(box(), 1)
  const b = tabbable(box(), 2)
  const c = tabbable(box(), 3)
  const tree = root(a, b, c)
  const {manager} = setup(tree)
  manager.focus(a)
  manager.focus(b)
  manager.focus(c)
  manager.focus(a)
  // History: b, c (a is active). Removing a restores c (newest), not b.
  removeChild(tree, a)
  manager.handleNodeRemoved(a)
  assert.equal(manager.activeElement(), c)
  removeChild(tree, c)
  manager.handleNodeRemoved(c)
  assert.equal(manager.activeElement(), b)
})

test('focus: the active element is never left in the history after blur and re-focus', () => {
  const a = tabbable(box(), 1)
  const b = tabbable(box(), 2)
  const tree = root(a, b)
  const {manager, log} = setup(tree)
  manager.focus(a)
  manager.focus(b)
  manager.focus(a)
  // History: [b] (a is active); blur does not push a.
  manager.blur()
  // History: [b]; focusing b makes it active and removes it from the history.
  manager.focus(b)
  assert.equal(manager.activeElement(), b)
  log.length = 0
  // With b gone from the history (and a never pushed by blur), removing b
  // restores nothing instead of resurrecting a from a stale history entry.
  removeChild(tree, b)
  manager.handleNodeRemoved(b)
  assert.equal(manager.activeElement(), null)
  assert.deepEqual(log, ['blur:2:null'])
})

test('focus: focusNext/focusPrevious wrap over numeric tabIndex >= 0 in document order, root included', () => {
  const first = tabbable(box(), 0)
  const negative = tabbable(box(), -1)
  const nonNumeric = box()
  const nested = tabbable(box(), 2)
  const outer = box(negative, nested)
  const last = tabbable(box(), 5)
  const tree = tabbable(root(first, nonNumeric, outer, last), 1)
  const {manager} = setup(tree)
  manager.focusNext()
  assert.equal(manager.activeElement(), tree)
  manager.focusNext()
  assert.equal(manager.activeElement(), first)
  manager.focusNext()
  assert.equal(manager.activeElement(), nested)
  manager.focusNext()
  assert.equal(manager.activeElement(), last)
  manager.focusNext()
  assert.equal(manager.activeElement(), tree)
  manager.focusPrevious()
  assert.equal(manager.activeElement(), last)

  const fresh = setup(tree).manager
  fresh.focusPrevious()
  assert.equal(fresh.activeElement(), last)
})

test('focus: focusNext and focusPrevious do nothing when nothing is tabbable', () => {
  const negative = tabbable(box(), -2)
  const tree = root(negative, box(nonNumericBox()))
  const {manager} = setup(tree)
  manager.focusNext()
  assert.equal(manager.activeElement(), null)
  manager.focusPrevious()
  assert.equal(manager.activeElement(), null)
})

function nonNumericBox(): DOMElement {
  return box()
}

test('focus: handleAutoFocus focuses and handleClickFocus only acts on numeric tabIndex', () => {
  const a = tabbable(box(), 1)
  const plain = box()
  const {manager} = setup(root(a, plain))
  manager.handleAutoFocus(a)
  assert.equal(manager.activeElement(), a)
  manager.blur()
  manager.handleClickFocus(plain)
  assert.equal(manager.activeElement(), null)
  manager.handleClickFocus(a)
  assert.equal(manager.activeElement(), a)
})

test('focus: handleNodeRemoved blurs a removed active descendant and restores the newest attached element', () => {
  const first = tabbable(box(), 1)
  const second = tabbable(box(), 2)
  const doomed = tabbable(box(), 3)
  const nested = tabbable(box(doomed), 4)
  const branch = box(nested)
  const tree = root(first, second, branch)
  const {manager, events, log} = setup(tree)
  manager.focus(doomed)
  manager.focus(second)
  manager.focus(doomed)
  // History: 2; active: 3 (inside branch) — but branch was never an ancestor
  // in history, so removing it restores 2.
  log.length = 0
  events.length = 0
  removeChild(branch, nested)
  removeChild(tree, branch)
  manager.handleNodeRemoved(branch)
  assert.equal(manager.activeElement(), second)
  assert.deepEqual(log, ['blur:3:null', 'focus:2:3'])
})

test('focus: handleNodeRemoved ignores removals that do not contain the active element but filters the history', () => {
  const a = tabbable(box(), 1)
  const b = tabbable(box(), 2)
  const c = tabbable(box(), 3)
  const tree = root(a, b, c)
  const {manager, log} = setup(tree)
  manager.focus(a)
  manager.focus(b)
  manager.focus(c)
  log.length = 0
  // Remove a: not active, but it leaves the history.
  removeChild(tree, a)
  manager.handleNodeRemoved(a)
  assert.equal(manager.activeElement(), c)
  assert.deepEqual(log, [])
  // Removing c restores b, not the removed a.
  removeChild(tree, c)
  manager.handleNodeRemoved(c)
  assert.equal(manager.activeElement(), b)
  assert.deepEqual(log, ['blur:3:null', 'focus:2:3'])
})

test('focus: handleNodeRemoved with detached active element blurs and restores from history', () => {
  const a = tabbable(box(), 1)
  const b = tabbable(box(), 2)
  const tree = root(a, b)
  const {manager, log} = setup(tree)
  manager.focus(a)
  manager.focus(b)
  log.length = 0
  // Detach b without telling the manager, then report the removal of b.
  removeChild(tree, b)
  manager.handleNodeRemoved(b)
  assert.equal(manager.activeElement(), a)
  assert.deepEqual(log, ['blur:2:null', 'focus:1:2'])
})

test('focus: disabled manager ignores focus, blur, next and previous', () => {
  const a = tabbable(box(), 1)
  const b = tabbable(box(), 2)
  const tree = root(a, b)
  const {manager, log} = setup(tree)
  manager.focus(a)
  log.length = 0
  manager.disable()
  assert.equal(manager.isEnabled(), false)
  manager.focus(b)
  manager.blur()
  manager.focusNext()
  manager.focusPrevious()
  assert.equal(manager.activeElement(), a)
  assert.deepEqual(log, [])
  manager.enable()
  assert.equal(manager.isEnabled(), true)
  manager.focusNext()
  assert.equal(manager.activeElement(), b)
  assert.deepEqual(log, ['blur:1:2', 'focus:2:1'])
})
