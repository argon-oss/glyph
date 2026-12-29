import test from 'node:test'
import assert from 'node:assert/strict'
import {Text} from '../../src/components/index.ts'
import {Box, Button} from '../../src/components/index.ts'
import {createDispatcher, createInputParser} from '../../src/input/index.ts'
import type {InputEvent, KeyEvent, MouseEvent} from '../../src/input/index.ts'
import {createElement} from 'react'
import {invalid, mount} from '../helpers/components.ts'

const NONE = {ctrl: false, shift: false, meta: false, super: false}

function mouse(kind: MouseEvent['kind'], x: number, y: number): MouseEvent {
  return {type: 'mouse', kind, button: 'left', wheel: null, x, y, modifiers: NONE}
}

function key(name: KeyEvent['name'], text: string | null = null): KeyEvent {
  return {type: 'key', text, name, modifiers: NONE, eventType: 1, sequence: text ?? name ?? ''}
}

test('Button renders a focusable box with tabIndex 0 by default', () => {
  const m = mount(createElement(Button, {onPress: () => undefined}, createElement(Text, null, 'Go')))
  const box = m.find('glyph-box')
  assert.equal(box.attributes.tabIndex, 0)
  assert.equal(m.text(), 'Go')
  assert.equal(typeof box.attributes.handlers?.onClick, 'function')
  assert.equal(typeof box.attributes.handlers?.onKeyDown, 'function')
})

test('Button calls onPress on a click inside its painted box', () => {
  let presses = 0
  const m = mount(
    createElement(
      Box,
      {width: 12, height: 3},
      createElement(Button, {onPress: () => (presses += 1), width: 6, height: 1}, createElement(Text, null, 'Go')),
    ),
  )
  const painted = m.paint({width: 20, height: 5})
  const button = m.find('glyph-box')
  const dispatcher = createDispatcher(m.root.element, {rects: painted.rects})
  dispatcher.handle(mouse('press', 1, 0))
  dispatcher.handle(mouse('release', 1, 0))
  assert.equal(presses, 1)
  assert.equal(painted.rects.get(button)?.width, 12)
})

test('Button activates on Enter and Space while focused and ignores other keys', () => {
  let presses = 0
  const m = mount(createElement(Button, {onPress: () => (presses += 1), autoFocus: true}, createElement(Text, null, 'Go')))
  const box = m.find('glyph-box')
  const dispatcher = m.dispatcher()
  dispatcher.focus.focus(box)
  dispatcher.handle(key('escape'))
  dispatcher.handle(key('return'))
  dispatcher.handle(key(null, ' '))
  dispatcher.handle(key('space'))
  dispatcher.handle(key(null, 'x'))
  assert.equal(presses, 3)
})

test('Button honors tabIndex and rejects a missing onPress or unknown props', () => {
  const m = mount(createElement(Button, {onPress: () => undefined, tabIndex: 3, width: 4}, createElement(Text, null, 'x')))
  assert.equal(m.find('glyph-box').attributes.tabIndex, 3)
  assert.throws(() => mount(invalid(Button, {})), /requires an "onPress" function/)
  assert.throws(() => mount(invalid(Button, {onPress: () => undefined, bogus: 1})), /unknown prop "bogus" on <Button>/)
})

function parsed(sequence: string): InputEvent[] {
  return createInputParser().feed(sequence)
}

test('Button ignores key releases and auto-repeats from the real kitty parser', () => {
  let presses = 0
  const m = mount(createElement(Button, {onPress: () => (presses += 1)}, createElement(Text, null, 'Go')))
  const dispatcher = m.dispatcher()
  dispatcher.focus.focus(m.find('glyph-box'))
  // Kitty: CSI 13;1:3u is return release, CSI 13;1:2u is return repeat, CSI 13;1u is a press.
  for (const event of [...parsed('\x1b[13;1:3u'), ...parsed('\x1b[13;1:2u'), ...parsed('\x1b[13;1u')]) dispatcher.handle(event)
  assert.equal(presses, 1)
  // Kitty text-as-codepoint space: CSI 32;1:3u is release, CSI 32;1u is a press.
  for (const event of [...parsed('\x1b[32;1:3u'), ...parsed('\x1b[32;1:2u'), ...parsed('\x1b[32;1u')]) dispatcher.handle(event)
  assert.equal(presses, 2)
  // Legacy space is always a press.
  for (const event of parsed(' ')) dispatcher.handle(event)
  assert.equal(presses, 3)
})
