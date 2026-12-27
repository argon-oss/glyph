/**
 * serializeFrame: exact ANSI inline for small cases.
 */

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {defaultStyle, type TextStyle} from '../../src/termio/index.ts'
import {createScreen} from '../../src/screen/index.ts'
import type {Patch} from '../../src/screen/index.ts'
import {emptyFrame, serializeFrame, type Frame} from '../../src/frame/index.ts'

const ESC = '\u001B'
const bold = (patch: Partial<TextStyle>): TextStyle => ({...defaultStyle(), ...patch})

function frameWith(cursor: Frame['cursor'], clear: Frame['clear'] = null): Frame {
  return {...emptyFrame({width: 10, height: 3}), cursor, clear}
}

test('a text patch moves with absolute CUP, emits style prefix and text', () => {
  const patches: Patch[] = [
    {type: 'text', x: 0, y: 0, text: 'hi', style: defaultStyle(), hyperlink: undefined},
  ]
  const out = serializeFrame(frameWith({x: 2, y: 0, visible: true}), patches)
  assert.equal(out, `${ESC}[1;1Hhi${ESC}[?25h${ESC}[1;3H`)
})

test('a styled text patch enters the style and resets before the cursor', () => {
  const red = bold({fg: {type: 'named', name: 'red'}})
  const patches: Patch[] = [{type: 'text', x: 1, y: 2, text: 'x', style: red, hyperlink: undefined}]
  const out = serializeFrame(frameWith({x: 0, y: 0, visible: true}), patches)
  assert.equal(out, `${ESC}[3;2H${ESC}[0;31mx${ESC}[0m${ESC}[?25h${ESC}[1;1H`)
})

test('a style change between patches emits the new prefix, which starts with a reset, before the move', () => {
  const a = bold({bold: true})
  const b = bold({italic: true})
  const patches: Patch[] = [
    {type: 'text', x: 0, y: 0, text: 'a', style: a, hyperlink: undefined},
    {type: 'text', x: 1, y: 0, text: 'b', style: b, hyperlink: undefined},
  ]
  const out = serializeFrame(frameWith({x: 0, y: 0, visible: false}), patches)
  assert.equal(out, `${ESC}[1;1H${ESC}[0;1ma${ESC}[1;2H${ESC}[0;3mb${ESC}[0m${ESC}[?25l`)
})

test('a hyperlink opens with OSC 8 and closes after the patch', () => {
  const patches: Patch[] = [
    {type: 'text', x: 0, y: 0, text: 'go', style: defaultStyle(), hyperlink: 'https://example.test'},
  ]
  const out = serializeFrame(frameWith({x: 0, y: 0, visible: false}), patches)
  assert.equal(out, `${ESC}[1;1H${ESC}]8;;https://example.test${ESC}\\go${ESC}]8;;${ESC}\\${ESC}[?25l`)
})

test('a hyperlink change closes the old link and opens the new one', () => {
  const patches: Patch[] = [
    {type: 'text', x: 0, y: 0, text: 'a', style: defaultStyle(), hyperlink: 'https://a.test'},
    {type: 'text', x: 1, y: 0, text: 'b', style: defaultStyle(), hyperlink: 'https://b.test'},
    {type: 'text', x: 2, y: 0, text: 'c', style: defaultStyle(), hyperlink: undefined},
  ]
  const out = serializeFrame(frameWith({x: 0, y: 0, visible: false}), patches)
  assert.equal(
    out,
    `${ESC}[1;1H${ESC}]8;;https://a.test${ESC}\\a` +
      `${ESC}[1;2H${ESC}]8;;${ESC}\\${ESC}]8;;https://b.test${ESC}\\b` +
      `${ESC}[1;3H${ESC}]8;;${ESC}\\c` +
      `${ESC}[?25l`,
  )
})

test('a clear patch emits erase display and cursor home before the text', () => {
  const patches: Patch[] = [
    {type: 'clear', reason: 'resize'},
    {type: 'text', x: 0, y: 0, text: 'a', style: defaultStyle(), hyperlink: undefined},
  ]
  const out = serializeFrame(frameWith({x: 1, y: 0, visible: true}, 'resize'), patches)
  assert.equal(out, `${ESC}[2J${ESC}[H${ESC}[1;1Ha${ESC}[?25h${ESC}[1;2H`)
})

test('a clear patch after styled text resets style and closes the link first', () => {
  const patches: Patch[] = [
    {type: 'text', x: 0, y: 0, text: 'a', style: bold({bold: true}), hyperlink: 'https://a.test'},
    {type: 'clear', reason: 'clear'},
  ]
  const out = serializeFrame(frameWith({x: 0, y: 0, visible: false}, 'clear'), patches)
  assert.equal(out, `${ESC}[1;1H${ESC}]8;;https://a.test${ESC}\\${ESC}[0;1ma${ESC}[0m${ESC}]8;;${ESC}\\${ESC}[2J${ESC}[H${ESC}[?25l`)
})

test('a cursor patch overrides the frame cursor; the last one wins', () => {
  const patches: Patch[] = [
    {type: 'cursor', x: 4, y: 2, visible: true},
    {type: 'cursor', x: 1, y: 1, visible: false},
  ]
  assert.equal(serializeFrame(frameWith({x: 0, y: 0, visible: true}), patches), `${ESC}[?25l`)
})

test('a visible cursor moves with 1-based CUP and a hidden cursor emits no position', () => {
  const visible = serializeFrame(frameWith({x: 3, y: 1, visible: true}), [])
  assert.equal(visible, `${ESC}[?25h${ESC}[2;4H`)
  const hidden = serializeFrame(frameWith({x: 3, y: 1, visible: false}), [])
  assert.equal(hidden, `${ESC}[?25l`)
})

test('frame.clear alone emits no erase bytes and there is no trailing newline', () => {
  const out = serializeFrame(frameWith({x: 0, y: 0, visible: true}, 'resize'), [])
  assert.equal(out, `${ESC}[?25h${ESC}[1;1H`)
  assert.equal(out.endsWith('\n'), false)
})

test('the same cursor position and style stay active across adjacent patches without a reset', () => {
  const red = bold({fg: {type: 'named', name: 'red'}})
  const patches: Patch[] = [
    {type: 'text', x: 0, y: 0, text: 'a', style: red, hyperlink: undefined},
    {type: 'text', x: 1, y: 0, text: 'b', style: red, hyperlink: undefined},
  ]
  const out = serializeFrame(frameWith({x: 0, y: 0, visible: false}), patches)
  assert.equal(out, `${ESC}[1;1H${ESC}[0;31ma${ESC}[1;2Hb${ESC}[0m${ESC}[?25l`)
})
