/**
 * Golden serialization fixtures (D7): the input cells and the expected ANSI
 * bytes are separate committed files under test/golden/. Nothing here
 * rewrites them.
 */

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readGoldenInput, readPreviousRuns, readExpected, renderFirstFrame, renderSecondFrame} from './helpers.ts'

test('golden: a colored 4-row screen as a first frame', () => {
  const name = 'frame-colored-screen'
  assert.equal(renderFirstFrame(readGoldenInput(name)), readExpected(name))
})

test('golden: a second frame patched over the colored screen', () => {
  const name = 'frame-diff-screen'
  const input = readGoldenInput(name)
  const previous = readPreviousRuns(name)
  if (previous === undefined) throw new Error(`${name}: fixture has no previousRuns`)
  assert.equal(renderSecondFrame(input, previous), readExpected(name))
})
