/**
 * shouldClearScreen and emptyFrame: when a full repaint is required.
 */

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createScreen} from '../../src/screen/index.ts'
import {emptyFrame, shouldClearScreen, type Frame} from '../../src/frame/index.ts'

function frame(width: number, height: number, viewport = {width, height}): Frame {
  return {
    screen: createScreen(width, height),
    viewport,
    cursor: {x: 0, y: 0, visible: true},
    clear: null,
  }
}

const next = (f: Frame): Omit<Frame, 'clear'> => ({
  screen: f.screen,
  viewport: f.viewport,
  cursor: f.cursor,
})

test('no previous frame: first-frame', () => {
  assert.equal(shouldClearScreen(undefined, next(frame(4, 2))), 'first-frame')
})

test('same viewport and content fits: no clear', () => {
  const prev = frame(4, 2)
  assert.equal(shouldClearScreen(prev, next(frame(3, 2, prev.viewport))), null)
})

test('a viewport width change or height change: resize', () => {
  const prev = frame(4, 2)
  assert.equal(shouldClearScreen(prev, next(frame(4, 2, {width: 5, height: 2}))), 'resize')
  assert.equal(shouldClearScreen(prev, next(frame(4, 2, {width: 4, height: 3}))), 'resize')
})

test('the previous frame overflowed its viewport: offscreen', () => {
  const prev = frame(4, 3, {width: 4, height: 2})
  assert.equal(shouldClearScreen(prev, next(frame(4, 2))), 'offscreen')
  const wider = frame(5, 2, {width: 4, height: 2})
  assert.equal(shouldClearScreen(wider, next(frame(4, 2))), 'offscreen')
})

test('the next frame overflows its viewport: offscreen', () => {
  const prev = frame(4, 2)
  assert.equal(shouldClearScreen(prev, next(frame(4, 3, {width: 4, height: 2}))), 'offscreen')
})

test('clear precedence: first-frame, then resize, then offscreen', () => {
  const overflowingPrev = frame(4, 3, {width: 4, height: 2})
  const overflowingNext = frame(4, 3, {width: 5, height: 2})
  assert.equal(shouldClearScreen(undefined, next(overflowingNext)), 'first-frame')
  assert.equal(shouldClearScreen(overflowingPrev, next(overflowingNext)), 'resize')
  assert.equal(shouldClearScreen(overflowingPrev, next(frame(4, 2, {width: 4, height: 2}))), 'offscreen')
})

test('emptyFrame is a 0x0 screen with a visible cursor at the origin and no clear', () => {
  const frame = emptyFrame({width: 80, height: 24})
  assert.equal(frame.screen.width, 0)
  assert.equal(frame.screen.height, 0)
  assert.deepEqual(frame.viewport, {width: 80, height: 24})
  assert.deepEqual(frame.cursor, {x: 0, y: 0, visible: true})
  assert.equal(frame.clear, null)
})
