import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import {ErrorOverview, GlyphError, excerptFor} from '../../src/components/index.ts'
import {getCell, type Screen} from '../../src/screen/index.ts'
import {invalid, mount} from '../helpers/components.ts'

function paintedRows(screen: Screen): string[] {
  const out: string[] = []
  for (let y = 0; y < screen.height; y++) {
    let line = ''
    for (let x = 0; x < screen.width; x++) line += getCell(screen, x, y)?.text ?? ' '
    out.push(line.replace(/\s+$/, ''))
  }
  return out
}

test('ErrorOverview paints one row per element with no blank lines between them', () => {
  const error = new GlyphError({
    code: 'GLYPH_X',
    message: 'boom',
    cause: new RangeError('root'),
    componentStack: '\n    at Box\n    at App',
  })
  error.stack = ['Error: boom', '    at a (/repo/a.ts:2:1)'].join('\n')
  const m = mount(
    createElement(ErrorOverview, {error, readSource: (file) => (file === '/repo/a.ts' ? 'one\ntwo\nthree\nfour' : undefined)}),
  )
  const rows = paintedRows(m.paint({width: 40, height: 12}).screen)
  assert.deepEqual(rows, [
    'GlyphError: boom',
    'code GLYPH_X',
    'caused by RangeError: root',
    'at a (/repo/a.ts):2:1',
    '1 │ one',
    '2 │ two',
    '3 │ three',
    '4 │ four',
    'component stack',
    'at Box',
    'at App',
    '',
  ])
})

test('ErrorOverview walks the full cause chain and treats null as no cause', () => {
  const top = new GlyphError({code: 'C', message: 'top', cause: new Error('mid', {cause: new RangeError('root')})})
  top.stack = 'GlyphError: top'
  const rows = paintedRows(mount(createElement(ErrorOverview, {error: top})).paint({width: 40, height: 8}).screen)
  assert.deepEqual(rows.slice(0, 4), ['GlyphError: top', 'code C', 'caused by Error: mid', 'caused by RangeError: root'])
  const nullCause = new GlyphError({code: 'C', message: 'no cause', cause: null})
  nullCause.stack = 'GlyphError: no cause'
  const none = paintedRows(mount(createElement(ErrorOverview, {error: nullCause})).paint({width: 40, height: 4}).screen)
  assert.deepEqual(none.slice(0, 2), ['GlyphError: no cause', 'code C'])
  assert.doesNotMatch(none.join('\n'), /caused by/)
  // A cycle in the cause chain ends the walk instead of looping or repeating.
  const loopA: {cause?: unknown} = {}
  const loopB: {cause?: unknown} = {cause: loopA}
  loopA.cause = loopB
  const cyclic = new GlyphError({code: 'C', message: 'cycle', cause: loopA})
  cyclic.stack = 'GlyphError: cycle'
  const text = mount(createElement(ErrorOverview, {error: cyclic})).text()
  assert.equal(text.match(/caused by/g)?.length, 2)
})

test('ErrorOverview renders no excerpt and does not throw when readSource throws', () => {
  const error = new GlyphError({code: 'C', message: 'boom'})
  error.stack = 'Error: boom\n    at a (/repo/a.ts:1:1)'
  const m = mount(
    createElement(ErrorOverview, {
      error,
      readSource: () => {
        throw new Error('EACCES')
      },
    }),
  )
  const rows = paintedRows(m.paint({width: 30, height: 6}).screen)
  assert.deepEqual(rows.slice(0, 3), ['GlyphError: boom', 'code C', 'at a (/repo/a.ts):1:1'])
  assert.doesNotMatch(rows.join('\n'), /│/)
})

test('ErrorOverview validates its props, maxFrames and strips CRLF from excerpts', () => {
  const error = new GlyphError({code: 'C', message: 'boom'})
  error.stack = 'Error: boom\n    at a (/repo/a.ts:1:1)'
  assert.throws(() => mount(invalid(ErrorOverview, {error, bogus: 1})), /unknown prop "bogus" on <ErrorOverview>/)
  for (const maxFrames of [-1, 1.5, Number.NaN]) {
    assert.throws(() => mount(invalid(ErrorOverview, {error, maxFrames})), /non-negative integer/)
  }
  assert.deepEqual(
    paintedRows(mount(createElement(ErrorOverview, {error, maxFrames: 0})).paint({width: 20, height: 4}).screen).slice(0, 2),
    ['GlyphError: boom', 'code C'],
  )
  const crlf = mount(createElement(ErrorOverview, {error, readSource: () => 'one\r\ntwo\r\n'}))
  assert.deepEqual(paintedRows(crlf.paint({width: 40, height: 6}).screen).slice(0, 4), [
    'GlyphError: boom',
    'code C',
    'at a (/repo/a.ts):1:1',
    '1 │ one',
  ])
})

test('excerptFor rejects an invalid context instead of returning a broken window', () => {
  const source = (): string => 'a\nb\nc\nd\ne'
  for (const context of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => excerptFor(source, 'f', 3, context), /context must be a non-negative integer/)
  }
  assert.deepEqual(excerptFor(source, 'f', 3, 0), {start: 3, lines: [{number: 3, text: 'c', highlighted: true}]})
  assert.deepEqual(excerptFor(source, 'f', 3, 10)?.start, 1)
})

test('excerptFor yields no excerpt when the reader throws and strips CRLF carriage returns', () => {
  const throwing = (): string => {
    throw new Error('EACCES')
  }
  assert.equal(excerptFor(throwing, 'f', 1), null)
  const excerpt = excerptFor(() => 'one\r\ntwo\r\nthree\r\n', 'f', 2, 1)
  assert.deepEqual(excerpt, {
    start: 1,
    lines: [
      {number: 1, text: 'one', highlighted: false},
      {number: 2, text: 'two', highlighted: true},
      {number: 3, text: 'three', highlighted: false},
    ],
  })
})
