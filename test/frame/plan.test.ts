/**
 * planFrame: clear, diff and cursor patches composed in one place.
 */

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {defaultStyle} from '../../src/termio/index.ts'
import {createScreen, setText, type Screen} from '../../src/screen/index.ts'
import {planFrame, serializeFrame, type Frame} from '../../src/frame/index.ts'

const ESC = '\u001B'

function nextFrame(screen: Screen, viewport = {width: 10, height: 3}, cursor: Frame['cursor'] = {x: 0, y: 0, visible: true}): Omit<Frame, 'clear'> {
  return {screen, viewport, cursor}
}

function textPatches(patches: ReturnType<typeof planFrame>['patches']): Extract<(typeof patches)[number], {type: 'text'}>[] {
  return patches.filter((patch): patch is Extract<(typeof patches)[number], {type: 'text'}> => patch.type === 'text')
}

test('first frame: clear patch first, frame.clear agrees, cursor patch present', () => {
  const screen = createScreen(3, 1)
  setText(screen, 0, 0, 'ab', defaultStyle())
  const plan = planFrame(undefined, nextFrame(screen))
  assert.equal(plan.frame.clear, 'first-frame')
  assert.deepEqual(plan.patches[0], {type: 'clear', reason: 'first-frame'})
  assert.deepEqual(textPatches(plan.patches), [
    {type: 'text', x: 0, y: 0, text: 'ab', style: defaultStyle(), hyperlink: undefined},
  ])
  assert.deepEqual(plan.patches.at(-1), {type: 'cursor', x: 0, y: 0, visible: true})
})

test('an unchanged cursor emits no cursor patch; each changed field emits one', () => {
  const prevScreen = createScreen(2, 1)
  setText(prevScreen, 0, 0, 'a', defaultStyle())
  const prev: Frame = {...nextFrame(prevScreen), clear: null}
  const samePlan = planFrame(prev, nextFrame(prevScreen))
  assert.equal(samePlan.frame.clear, null)
  assert.equal(samePlan.patches.some((patch) => patch.type === 'cursor'), false)
  assert.equal(samePlan.patches.some((patch) => patch.type === 'clear'), false)
  for (const cursor of [
    {x: 1, y: 0, visible: true},
    {x: 0, y: 1, visible: true},
    {x: 0, y: 0, visible: false},
  ]) {
    const plan = planFrame(prev, nextFrame(prevScreen, {width: 10, height: 3}, cursor))
    assert.deepEqual(plan.patches.at(-1), {type: 'cursor', ...cursor})
  }
})

test('offscreen screen 4x5 in a 4x2 viewport: no text patch at or beyond row 2', () => {
  const screen = createScreen(4, 5)
  for (let y = 0; y < 5; y++) setText(screen, 0, y, 'abcd', defaultStyle())
  const plan = planFrame(undefined, nextFrame(screen, {width: 4, height: 2}))
  assert.equal(plan.frame.clear, 'first-frame')
  const texts = textPatches(plan.patches)
  assert.ok(texts.length > 0)
  assert.ok(texts.every((patch) => patch.y < 2))
  assert.deepEqual(texts.map((patch) => patch.y), [0, 1])
})

test('a patch crossing the right edge is cut at the cluster boundary', () => {
  const screen = createScreen(6, 1)
  setText(screen, 0, 0, 'abcdef', defaultStyle())
  const plan = planFrame(undefined, nextFrame(screen, {width: 4, height: 1}))
  assert.deepEqual(textPatches(plan.patches), [
    {type: 'text', x: 0, y: 0, text: 'abcd', style: defaultStyle(), hyperlink: undefined},
  ])
})

test('a wide cluster at the right edge is dropped whole, never split', () => {
  const screen = createScreen(6, 1)
  // 'abc' then a wide cluster at columns 3..4: only one column remains.
  setText(screen, 0, 0, 'abc中x', defaultStyle())
  const plan = planFrame(undefined, nextFrame(screen, {width: 4, height: 1}))
  assert.deepEqual(textPatches(plan.patches), [
    {type: 'text', x: 0, y: 0, text: 'abc', style: defaultStyle(), hyperlink: undefined},
  ])
})

test('the planned cursor is clamped into the viewport in frame and patch', () => {
  const screen = createScreen(2, 1)
  const left = planFrame(undefined, nextFrame(screen, {width: 4, height: 2}, {x: -1, y: 0, visible: true}))
  assert.deepEqual(left.frame.cursor, {x: 0, y: 0, visible: true})
  assert.deepEqual(left.patches.at(-1), {type: 'cursor', x: 0, y: 0, visible: true})
  const below = planFrame(undefined, nextFrame(screen, {width: 4, height: 2}, {x: 0, y: 4, visible: true}))
  assert.deepEqual(below.frame.cursor, {x: 0, y: 1, visible: true})
  assert.deepEqual(below.patches.at(-1), {type: 'cursor', x: 0, y: 1, visible: true})
  const right = planFrame(undefined, nextFrame(screen, {width: 2, height: 2}, {x: 5, y: 0, visible: true}))
  assert.deepEqual(right.frame.cursor, {x: 1, y: 0, visible: true})
  assert.deepEqual(right.patches.at(-1), {type: 'cursor', x: 1, y: 0, visible: true})
})

test('a 0x0 viewport plans a hidden cursor and no text patches', () => {
  const screen = createScreen(2, 1)
  setText(screen, 0, 0, 'ab', defaultStyle())
  const plan = planFrame(undefined, nextFrame(screen, {width: 0, height: 0}, {x: 3, y: 2, visible: true}))
  assert.deepEqual(plan.frame.cursor, {x: 0, y: 0, visible: false})
  assert.deepEqual(textPatches(plan.patches), [])
  assert.deepEqual(plan.patches.at(-1), {type: 'cursor', x: 0, y: 0, visible: false})
})

test('a visible cursor far outside serializes within the viewport bounds', () => {
  const screen = createScreen(2, 1)
  setText(screen, 0, 0, 'ab', defaultStyle())
  const plan = planFrame(undefined, nextFrame(screen, {width: 4, height: 2}, {x: 99, y: 99, visible: true}))
  const out = serializeFrame(plan.frame, plan.patches)
  assert.ok(out.includes(`${ESC}[2;4H`), out)
  assert.ok(!out.includes('[100;100H'), out)
})

test('a run cut mid-way keeps the fitting narrow clusters before the wide one', () => {
  const screen = createScreen(6, 1)
  setText(screen, 0, 0, 'ab中cd', defaultStyle())
  // Viewport 5 wide: 'ab' (run), '中' at 2..3 fits, 'cd' at 4..5 cut to 'c'.
  const plan = planFrame(undefined, nextFrame(screen, {width: 5, height: 1}))
  assert.deepEqual(textPatches(plan.patches).map((patch) => patch.text), ['ab', '中', 'c'])
})
