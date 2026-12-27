/**
 * Pools: interning is by value, ids are stable, and pools survive reset and
 * resize of the screen that owns them.
 */

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {defaultStyle, type TextStyle} from '../../src/termio/index.ts'
import {
  createPools,
  createScreen,
  getCell,
  internLink,
  internStyle,
  resetScreen,
  resizeScreen,
  setCell,
  setText,
} from './helpers.ts'

function styleWith(patch: Partial<TextStyle>): TextStyle {
  return {...defaultStyle(), ...patch}
}

test('same style value interns to one id regardless of object identity', () => {
  const pools = createPools()
  const first = internStyle(pools, styleWith({bold: true}))
  const second = internStyle(pools, {...styleWith({bold: true})})
  assert.equal(first, second)
  assert.equal(pools.styles.byId.length, 2)
})

test('different styles intern to different ids, including colour variants', () => {
  const pools = createPools()
  const ids = [
    internStyle(pools, defaultStyle()),
    internStyle(pools, styleWith({bold: true})),
    internStyle(pools, styleWith({fg: {type: 'named', name: 'red'}})),
    internStyle(pools, styleWith({bold: true, fg: {type: 'named', name: 'red'}})),
    internStyle(pools, styleWith({fg: {type: 'named', name: 'blue'}})),
    internStyle(pools, styleWith({fg: {type: 'indexed', index: 1}})),
    internStyle(pools, styleWith({fg: {type: 'rgb', r: 1, g: 0, b: 0}})),
    internStyle(pools, styleWith({underline: 'curly'})),
  ]
  assert.deepEqual(ids, [0, 1, 2, 3, 4, 5, 6, 7])
})

test('style id 0 is the default style', () => {
  const pools = createPools()
  assert.equal(internStyle(pools, defaultStyle()), 0)
  assert.deepEqual(pools.styles.byId[0], defaultStyle())
})

test('characters and hyperlinks intern once by value', () => {
  const pools = createPools()
  const screen = createScreen(4, 1)
  setText(screen, 0, 0, 'aa', defaultStyle(), {hyperlink: 'https://example.test'})
  const before = {
    chars: screen.pools.chars.byId.length,
    links: screen.pools.links.byId.length,
    styles: screen.pools.styles.byId.length,
  }
  setText(screen, 0, 0, 'aa', defaultStyle(), {hyperlink: 'https://example.test'})
  assert.deepEqual(
    {
      chars: screen.pools.chars.byId.length,
      links: screen.pools.links.byId.length,
      styles: screen.pools.styles.byId.length,
    },
    before,
  )
  assert.equal(pools.links.byId[0], undefined)
  assert.equal(internLink(pools, 'https://a.test'), 1)
  assert.equal(internLink(pools, 'https://a.test'), 1)
  assert.equal(internLink(pools, 'https://b.test'), 2)
})

test('resetScreen and resizeScreen keep the pools and empty the grid', () => {
  const screen = createScreen(3, 1)
  const bold = styleWith({bold: true})
  setCell(screen, 0, 0, {text: 'x', width: 1, style: bold, hyperlink: 'https://a.test', noSelect: false})
  const pools = screen.pools
  const counts = {
    chars: pools.chars.byId.length,
    styles: pools.styles.byId.length,
    links: pools.links.byId.length,
  }
  resetScreen(screen)
  assert.equal(screen.pools, pools)
  assert.deepEqual(getCell(screen, 0, 0), {
    text: ' ',
    width: 1,
    style: defaultStyle(),
    hyperlink: undefined,
    noSelect: false,
  })
  resizeScreen(screen, 2, 2)
  assert.equal(screen.pools, pools)
  assert.deepEqual(
    {chars: pools.chars.byId.length, styles: pools.styles.byId.length, links: pools.links.byId.length},
    counts,
  )
  assert.equal(getCell(screen, 2, 0), undefined)
  assert.equal(getCell(screen, 1, 1)?.text, ' ')
})

test('two screens created side by side do not share pools', () => {
  const a = createScreen(1, 1)
  const b = createScreen(1, 1)
  assert.notEqual(a.pools, b.pools)
  setText(a, 0, 0, 'q', defaultStyle())
  assert.equal(a.pools.chars.byId.length, 2)
  assert.equal(b.pools.chars.byId.length, 1)
})
