/**
 * frameDiagnostics: counts and flags derived from timings and patches.
 */

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {defaultStyle} from '../../src/termio/index.ts'
import type {Patch} from '../../src/screen/index.ts'
import {frameDiagnostics, type PhaseTimings} from '../../src/frame/index.ts'

const timings: PhaseTimings = {layout: 1.5, render: 2, diff: 0.25, serialize: 0, write: 3.75}

const text = (value: string): Patch => ({
  type: 'text',
  x: 0,
  y: 0,
  text: value,
  style: defaultStyle(),
  hyperlink: undefined,
})

test('timings are passed through unchanged', () => {
  const diagnostics = frameDiagnostics({timings, patches: []})
  assert.equal(diagnostics.timings, timings)
  assert.deepEqual(diagnostics.timings, {layout: 1.5, render: 2, diff: 0.25, serialize: 0, write: 3.75})
})

test('clearReason and fullRepaint are derived from the clear patch', () => {
  const none = frameDiagnostics({timings, patches: [text('ab')]})
  assert.equal(none.clearReason, null)
  assert.equal(none.fullRepaint, false)
  for (const reason of ['resize', 'offscreen', 'clear', 'first-frame'] as const) {
    const diagnostics = frameDiagnostics({timings, patches: [{type: 'clear', reason}, text('ab')]})
    assert.equal(diagnostics.clearReason, reason)
    assert.equal(diagnostics.fullRepaint, true)
  }
})

test('patches counts every patch kind', () => {
  const patches: Patch[] = [
    {type: 'clear', reason: 'resize'},
    text('ab'),
    {type: 'cursor', x: 1, y: 0, visible: true},
  ]
  assert.equal(frameDiagnostics({timings, patches}).patches, 3)
})

test('cellsChanged is the sum of the display width of text patches', () => {
  const patches: Patch[] = [
    text('ab'),
    text('中'),
    text('e\u0301x'),
    {type: 'cursor', x: 0, y: 0, visible: false},
    {type: 'text', x: 0, y: 1, text: '  ', style: defaultStyle(), hyperlink: undefined},
  ]
  // 'ab' = 2, '中' = 2, 'e◌́x' = 2, '  ' = 2; the cursor covers no cell.
  assert.equal(frameDiagnostics({timings, patches}).cellsChanged, 8)
})
