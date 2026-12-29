import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import {Box, ScrollBox, Text} from '../../src/components/index.ts'
import {createInputParser, type KeyEvent} from '../../src/input/index.ts'
import {getCell, type Screen} from '../../src/screen/index.ts'
import {createFakeApp} from '../helpers/fake-app.ts'
import {mount} from '../helpers/components.ts'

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

function paintedRows(screen: Screen): string[] {
  const out: string[] = []
  for (let y = 0; y < screen.height; y++) {
    let line = ''
    for (let x = 0; x < screen.width; x++) line += getCell(screen, x, y)?.text ?? ' '
    out.push(line.replace(/\s+$/, ''))
  }
  return out
}

test('ScrollBox ignores key releases and auto-repeats from the real kitty parser', () => {
  const app = createFakeApp()
  const m = withApp(app, createElement(ScrollBox, {height: 2}, ...rows('r', 6)))
  const dispatcher = m.dispatcher()
  dispatcher.focus.focus(m.find('glyph-box'))
  const send = (sequence: string): void => {
    for (const event of createInputParser().feed(sequence)) {
      m.root.discreteUpdates(() => {
        dispatcher.handle(event)
      })
    }
  }
  // Kitty down: 57353. Release and repeat do not scroll; a press scrolls once.
  send('\x1b[57353;1:3u')
  send('\x1b[57353;1:2u')
  assert.equal(m.text(), 'r0r1')
  send('\x1b[57353;1u')
  assert.equal(m.text(), 'r1r2')
  // Legacy down arrow is a press.
  send('\x1b[B')
  assert.equal(m.text(), 'r2r3')
  // Kitty pagedown: 57355; release is ignored, press scrolls by height.
  send('\x1b[57355;1:3u')
  assert.equal(m.text(), 'r2r3')
  send('\x1b[57355;1u')
  assert.equal(m.text(), 'r4r5')
})

test('ScrollBox forwards user handlers and lets user onKeyDown cancel scrolling', () => {
  const app = createFakeApp()
  let clicks = 0
  const keys: string[] = []
  const m = withApp(
    app,
    createElement(
      ScrollBox,
      {
        height: 2,
        width: 6,
        onClick: () => (clicks += 1),
        onKeyDown: (event) => {
          keys.push(event.key)
          if (event.key === 'down') event.preventDefault()
        },
        onMouseEnter: () => undefined,
      },
      ...rows('r', 4),
    ),
  )
  const box = m.find('glyph-box')
  assert.equal(typeof box.attributes.handlers?.onMouseEnter, 'function')
  const painted = m.paint({width: 10, height: 4})
  const dispatcher = m.dispatcher()
  dispatcher.handle({type: 'mouse', kind: 'press', button: 'left', wheel: null, x: 1, y: 0, modifiers: NONE})
  dispatcher.handle({type: 'mouse', kind: 'release', button: 'left', wheel: null, x: 1, y: 0, modifiers: NONE})
  assert.equal(clicks, 1)
  assert.equal(painted.rects.get(box)?.width, 6)
  dispatcher.focus.focus(box)
  m.root.discreteUpdates(() => {
    dispatcher.handle(key('down'))
  })
  assert.deepEqual(keys, ['down'])
  // The user's handler called preventDefault, so the box did not scroll.
  assert.equal(m.text(), 'r0r1')
  m.root.discreteUpdates(() => {
    dispatcher.handle(key('pagedown'))
  })
  assert.deepEqual(keys, ['down', 'pagedown'])
  assert.equal(m.text(), 'r2r3')
})

test('ScrollBox clips a wrapped row to its height and never paints over a following sibling', () => {
  const app = createFakeApp()
  const m = withApp(
    app,
    createElement(
      Box,
      {width: 4, flexDirection: 'column'},
      createElement(
        ScrollBox,
        {height: 2, width: 4},
        createElement(Text, {key: 'a'}, 'a1a2a3'),
        createElement(Text, {key: 'b'}, 'b1b2b3'),
        createElement(Text, {key: 'c'}, 'c1c2c3'),
        createElement(Text, {key: 'd'}, 'd1d2d3'),
      ),
      createElement(Text, {key: 'after'}, 'AFTER'),
    ),
  )
  const boxes = m.all('glyph-box')
  const scrollBox = boxes[1]
  assert.ok(scrollBox !== undefined)
  const firstPaint = m.paint({width: 6, height: 8})
  assert.equal(firstPaint.rects.get(scrollBox)?.height, 2)
  // ScrollBox occupies rows 0..1: 'a1a2a3' wraps to 'a1a2' then 'a3' cut at
  // the window edge; the sibling 'AFTER' starts on row 2 untouched.
  assert.deepEqual(paintedRows(firstPaint.screen).slice(0, 4), ['a1a2', 'a3', 'AFTE', 'R'])
  const dispatcher = m.dispatcher()
  dispatcher.focus.focus(scrollBox)
  m.root.discreteUpdates(() => {
    dispatcher.handle(key('down'))
  })
  const scrolled = m.paint({width: 6, height: 8})
  assert.deepEqual(paintedRows(scrolled.screen).slice(0, 4), ['b1b2', 'b3', 'AFTE', 'R'])
  assert.equal(scrolled.rects.get(scrollBox)?.height, 2)
})
