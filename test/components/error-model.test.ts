import test from 'node:test'
import assert from 'node:assert/strict'
import {GlyphError, parseStackFrames} from '../../src/components/index.ts'
import type {StackFrame} from '../../src/components/index.ts'

const V8_STACK = [
  'TypeError: boom',
  '    at renderBox (/repo/src/components/Box.ts:42:7)',
  '    at Object.children (/repo/src/renderer/host-config.ts:12:3)',
  '    at /repo/test/app.test.ts:9:15',
  '    at new Promise (<anonymous>)',
  '    at async run (/repo/src/index.ts:100:1)',
].join('\n')

test('parseStackFrames reads V8 frames with and without a function name', () => {
  const frames: StackFrame[] = parseStackFrames(V8_STACK)
  assert.deepEqual(frames, [
    {file: '/repo/src/components/Box.ts', line: 42, column: 7, function: 'renderBox'},
    {file: '/repo/src/renderer/host-config.ts', line: 12, column: 3, function: 'Object.children'},
    {file: '/repo/test/app.test.ts', line: 9, column: 15, function: null},
    {file: '/repo/src/index.ts', line: 100, column: 1, function: 'async run'},
  ])
})

test('parseStackFrames reads SpiderMonkey and JSC frames', () => {
  const stack = [
    'renderBox@/repo/src/Box.tsx:5:9',
    '@/repo/src/entry.ts:1:1',
    'apply@[native code]',
  ].join('\n')
  assert.deepEqual(parseStackFrames(stack), [
    {file: '/repo/src/Box.tsx', line: 5, column: 9, function: 'renderBox'},
    {file: '/repo/src/entry.ts', line: 1, column: 1, function: null},
  ])
})

test('parseStackFrames keeps windows drive letters and parenthesized-free v8 frames', () => {
  const stack = [
    '    at fn (C:\\repo\\app.ts:3:4)',
    '    at C:\\repo\\app.ts:5:6',
  ].join('\n')
  assert.deepEqual(parseStackFrames(stack), [
    {file: 'C:\\repo\\app.ts', line: 3, column: 4, function: 'fn'},
    {file: 'C:\\repo\\app.ts', line: 5, column: 6, function: null},
  ])
})

test('parseStackFrames skips malformed lines, zero coordinates and missing stacks', () => {
  const stack = [
    'Error: bad',
    '    at fn (/repo/a.ts)',
    '    at fn (/repo/a.ts:0:3)',
    '    at fn (/repo/a.ts:x:3)',
    '    at',
    'garbage',
    '    at fn (/repo/a.ts:2:8)',
  ].join('\n')
  assert.deepEqual(parseStackFrames(stack), [{file: '/repo/a.ts', line: 2, column: 8, function: 'fn'}])
  assert.deepEqual(parseStackFrames(null), [])
  assert.deepEqual(parseStackFrames(undefined), [])
  assert.deepEqual(parseStackFrames(''), [])
})

test('GlyphError keeps code, message, cause and component stack', () => {
  const cause = new RangeError('root cause')
  const error = new GlyphError({
    code: 'GLYPH_RENDER',
    message: 'render failed',
    cause,
    componentStack: '\n    at Box\n    at App',
  })
  assert.ok(error instanceof Error)
  assert.ok(error instanceof GlyphError)
  assert.equal(error.name, 'GlyphError')
  assert.equal(error.code, 'GLYPH_RENDER')
  assert.equal(error.message, 'render failed')
  assert.equal(error.cause, cause)
  assert.equal(error.componentStack, '\n    at Box\n    at App')
})

test('GlyphError defaults the component stack to null and rejects an empty code', () => {
  const error = new GlyphError({code: 'GLYPH_TEST', message: 'no stack'})
  assert.equal(error.componentStack, null)
  assert.equal(error.cause, undefined)
  assert.throws(() => new GlyphError({code: '', message: 'x'}), /code must not be empty/)
})

test('parseStackFrames never treats a message line containing @ as a frame', () => {
  const stack = [
    'Error: Failed to load user@example.com:2:3',
    '    at a (/repo/a.ts:1:1)',
    'Error: contact foo@bar:1:2',
    'garbage with a space@/repo/b.ts:2:2',
    'fn@/repo/c.ts:2:3',
  ].join('\n')
  assert.deepEqual(parseStackFrames(stack), [
    {file: '/repo/a.ts', line: 1, column: 1, function: 'a'},
    {file: '/repo/c.ts', line: 2, column: 3, function: 'fn'},
  ])
})
