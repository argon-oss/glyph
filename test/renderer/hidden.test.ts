import test from 'node:test'
import assert from 'node:assert/strict'
import {Activity, createElement as h} from 'react'
import type {ReactNode} from 'react'
import {find, mount} from './helpers.ts'
import {plainText, textSegments} from '../../src/dom/index.ts'

/** `<Activity>` needs its child in props for the published React types. */
function activity(mode: 'visible' | 'hidden', child: ReactNode): ReturnType<typeof h> {
  return h(Activity, {mode, children: child})
}

test('a hidden nested Text does not leak into the parent text', () => {
  const m = mount(h('glyph-text', null, 'a', activity('hidden', h('glyph-text', null, 'b')), 'c'))
  assert.equal(m.text(), 'ac')
  assert.equal(plainText(find(m.root.element, 'glyph-text')), 'ac')
  m.rerender(h('glyph-text', null, 'a', activity('visible', h('glyph-text', null, 'b')), 'c'))
  assert.equal(m.text(), 'abc')
  assert.equal(plainText(find(m.root.element, 'glyph-text')), 'abc')
})

test('updating hidden text stays hidden and appears only on unhide', () => {
  const m = mount(h('glyph-text', null, 'a', activity('hidden', h('glyph-text', null, 'b')), 'c'))
  assert.equal(m.text(), 'ac')
  m.rerender(h('glyph-text', null, 'a', activity('hidden', h('glyph-text', null, 'B')), 'c'))
  assert.equal(m.text(), 'ac')
  m.rerender(h('glyph-text', null, 'a', activity('visible', h('glyph-text', null, 'B')), 'c'))
  assert.equal(m.text(), 'aBc')
})

test('a hidden link contributes neither text nor a hyperlink segment', () => {
  const tree = (mode: 'visible' | 'hidden', href: string): ReturnType<typeof h> =>
    h('glyph-text', null, 'a', activity(mode, h('glyph-link', {href}, 'b')), 'c')
  const m = mount(tree('visible', 'u1'))
  const segments = (): {readonly text: string; readonly hyperlink: string | undefined}[] =>
    textSegments(find(m.root.element, 'glyph-text')).map((segment) => ({
      text: segment.text,
      hyperlink: segment.hyperlink,
    }))
  assert.deepEqual(segments(), [
    {text: 'a', hyperlink: undefined},
    {text: 'b', hyperlink: 'u1'},
    {text: 'c', hyperlink: undefined},
  ])
  m.rerender(tree('hidden', 'u1'))
  assert.equal(m.text(), 'ac')
  assert.deepEqual(segments(), [
    {text: 'a', hyperlink: undefined},
    {text: 'c', hyperlink: undefined},
  ])
  // Updating the href while hidden must not resurrect the link.
  m.rerender(tree('hidden', 'u2'))
  assert.equal(m.text(), 'ac')
  assert.deepEqual(segments(), [
    {text: 'a', hyperlink: undefined},
    {text: 'c', hyperlink: undefined},
  ])
  m.rerender(tree('visible', 'u2'))
  assert.deepEqual(segments(), [
    {text: 'a', hyperlink: undefined},
    {text: 'b', hyperlink: 'u2'},
    {text: 'c', hyperlink: undefined},
  ])
})

test('nested text inside a hidden text stays hidden at every depth', () => {
  const tree = (mode: 'visible' | 'hidden'): ReturnType<typeof h> =>
    h(
      'glyph-text',
      null,
      'a',
      activity(mode, h('glyph-text', null, 'b', h('glyph-text', null, 'c'))),
      'd',
    )
  const m = mount(tree('hidden'))
  assert.equal(m.text(), 'ad')
  m.rerender(tree('visible'))
  assert.equal(m.text(), 'abcd')
})

test('toggling an Activity back and forth restores the same text each time', () => {
  const tree = (mode: 'visible' | 'hidden'): ReturnType<typeof h> =>
    h('glyph-text', null, 'a', activity(mode, h('glyph-text', null, 'b')), 'c')
  const m = mount(tree('visible'))
  for (let round = 0; round < 3; round++) {
    m.rerender(tree('hidden'))
    assert.equal(m.text(), 'ac')
    m.rerender(tree('visible'))
    assert.equal(m.text(), 'abc')
  }
})

test('text inserted while hidden does not appear until unhide', () => {
  const tree = (mode: 'visible' | 'hidden', extra: boolean): ReturnType<typeof h> =>
    h('glyph-text', null, 'a', activity(mode, h('glyph-text', null, extra ? 'new' : null, 'b')), 'c')
  const m = mount(tree('hidden', false))
  assert.equal(m.text(), 'ac')
  m.rerender(tree('hidden', true))
  assert.equal(m.text(), 'ac')
  m.rerender(tree('visible', true))
  assert.equal(m.text(), 'anewbc')
})

test('raw text updated while hidden stays hidden and unhides with the new value', () => {
  const tree = (mode: 'visible' | 'hidden', word: string): ReturnType<typeof h> =>
    h('glyph-text', null, 'a', activity(mode, word), 'c')
  const m = mount(tree('hidden', 'secret'))
  assert.equal(m.text(), 'ac')
  m.rerender(tree('hidden', 'updated'))
  assert.equal(m.text(), 'ac')
  m.rerender(tree('visible', 'updated'))
  assert.equal(m.text(), 'aupdatedc')
})

test('a hidden inner Activity stays hidden after the outer one unhides', () => {
  const tree = (outer: 'visible' | 'hidden', inner: 'visible' | 'hidden'): ReturnType<typeof h> =>
    h(
      'glyph-text',
      null,
      'a',
      activity(outer, h('glyph-text', null, 'b', activity(inner, h('glyph-text', null, 'c')), 'd')),
      'e',
    )
  const m = mount(tree('hidden', 'visible'))
  assert.equal(m.text(), 'ae')
  // Unhiding the inner Activity while the outer stays hidden changes nothing.
  m.rerender(tree('hidden', 'visible'))
  assert.equal(m.text(), 'ae')
  m.rerender(tree('visible', 'visible'))
  assert.equal(m.text(), 'abcde')
  m.rerender(tree('visible', 'hidden'))
  assert.equal(m.text(), 'abde')
  m.rerender(tree('hidden', 'hidden'))
  assert.equal(m.text(), 'ae')
  m.rerender(tree('visible', 'hidden'))
  assert.equal(m.text(), 'abde')
  m.rerender(tree('visible', 'visible'))
  assert.equal(m.text(), 'abcde')
})
