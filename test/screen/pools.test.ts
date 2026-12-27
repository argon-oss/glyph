/**
 * Pools: interning is by value, ids are stable, and pools survive reset and
 * resize of the screen that owns them. Observed through the public grid
 * functions that write cells, and through the pools a `Screen` owns.
 */

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {defaultStyle, type TextStyle} from '../../src/termio/index.ts'
import {
  createScreen,
  getCell,
  resetScreen,
  resizeScreen,
  setCell,
  setText,
} from './helpers.ts'

function styleWith(patch: Partial<TextStyle>): TextStyle {
  return {...defaultStyle(), ...patch}
}

function cellWith(style: TextStyle, text = 'x'): {
  text: string
  width: 1
  style: TextStyle
  hyperlink: undefined
  noSelect: false
} {
  return {text, width: 1, style, hyperlink: undefined, noSelect: false}
}

test('same style value interns to one id regardless of object identity', () => {
  const screen = createScreen(2, 1)
  setCell(screen, 0, 0, cellWith(styleWith({bold: true})))
  setCell(screen, 1, 0, cellWith({...styleWith({bold: true})}))
  // Id 0 is the default style, id 1 the bold style shared by both cells.
  assert.equal(screen.pools.styles.byId.length, 2)
  assert.equal(screen.pools.styles.byId[1]?.bold, true)
})

test('different styles intern to different ids, including colour variants', () => {
  const screen = createScreen(8, 1)
  const styles: TextStyle[] = [
    defaultStyle(),
    styleWith({bold: true}),
    styleWith({fg: {type: 'named', name: 'red'}}),
    styleWith({bold: true, fg: {type: 'named', name: 'red'}}),
    styleWith({fg: {type: 'named', name: 'blue'}}),
    styleWith({fg: {type: 'indexed', index: 1}}),
    styleWith({fg: {type: 'rgb', r: 1, g: 0, b: 0}}),
    styleWith({underline: 'curly'}),
  ]
  styles.forEach((style, x) => setCell(screen, x, 0, cellWith(style)))
  assert.equal(screen.pools.styles.byId.length, styles.length)
  assert.deepEqual(screen.pools.styles.byId, styles)
})

test('style id 0 is the default style', () => {
  const screen = createScreen(1, 1)
  assert.equal(screen.pools.styles.byId.length, 1)
  assert.deepEqual(screen.pools.styles.byId[0], defaultStyle())
})

test('characters and hyperlinks intern once by value', () => {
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
  assert.deepEqual(screen.pools.chars.byId, [' ', 'a'])
  assert.deepEqual(screen.pools.links.byId, [undefined, 'https://example.test'])
  assert.equal(screen.pools.chars.toId.get('a'), 1)
  assert.equal(screen.pools.links.toId.get('https://example.test'), 1)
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
