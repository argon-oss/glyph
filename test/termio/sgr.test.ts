import {test} from 'node:test'
import assert from 'node:assert/strict'
import {applySgr} from '../../src/termio/sgr.ts'
import {defaultStyle, stylesEqual, type TextStyle} from '../../src/termio/index.ts'

function styled(raw: string, base: TextStyle = defaultStyle()): TextStyle {
  return applySgr(raw, base)
}

test('empty SGR is a reset', () => {
  const bold = styled('1')
  assert.equal(stylesEqual(styled('', bold), defaultStyle()), true)
})

test('0 resets every attribute including colors', () => {
  const decorated = styled('1;2;3;4;5;7;8;9;53;31;42')
  assert.equal(stylesEqual(styled('0', decorated), defaultStyle()), true)
})

test('attribute codes set and their paired codes clear only that attribute', () => {
  const full = styled('1;2;3;4;5;7;8;9;53')
  assert.equal(full.bold, true)
  assert.equal(full.dim, true)
  assert.equal(full.italic, true)
  assert.equal(full.underline, 'single')
  assert.equal(full.blink, true)
  assert.equal(full.inverse, true)
  assert.equal(full.hidden, true)
  assert.equal(full.strikethrough, true)
  assert.equal(full.overline, true)

  assert.equal(stylesEqual(styled('22', full), {...full, bold: false, dim: false}), true)
  assert.equal(stylesEqual(styled('23', full), {...full, italic: false}), true)
  assert.equal(stylesEqual(styled('24', full), {...full, underline: 'none'}), true)
  assert.equal(stylesEqual(styled('25', full), {...full, blink: false}), true)
  assert.equal(stylesEqual(styled('27', full), {...full, inverse: false}), true)
  assert.equal(stylesEqual(styled('28', full), {...full, hidden: false}), true)
  assert.equal(stylesEqual(styled('29', full), {...full, strikethrough: false}), true)
  assert.equal(stylesEqual(styled('55', full), {...full, overline: false}), true)
})

test('22 clears bold and dim together', () => {
  assert.equal(stylesEqual(styled('22', styled('1;2')), defaultStyle()), true)
})

test('blink accepts both slow (5) and rapid (6)', () => {
  assert.equal(styled('5').blink, true)
  assert.equal(styled('6').blink, true)
})

test('underline variants via 4:x and 21', () => {
  const expected = ['none', 'single', 'double', 'curly', 'dotted', 'dashed'] as const
  for (const [variant, style] of expected.entries()) {
    assert.equal(styled(`4:${variant}`).underline, style, `4:${variant}`)
  }
  assert.equal(styled('4:6').underline, 'none', 'out-of-range variant leaves underline unchanged')
  assert.equal(styled('4:6', styled('4:3')).underline, 'curly', 'out-of-range variant leaves an existing underline')
  assert.equal(styled('4:abc').underline, 'none')
  assert.equal(styled('21').underline, 'double')
  assert.equal(styled('4:0', styled('4')).underline, 'none')
})

test('named foreground and background colors 30-37/40-47 and bright 90-97/100-107', () => {
  const names = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'] as const
  for (const [offset, name] of names.entries()) {
    assert.deepEqual(styled(String(30 + offset)).fg, {type: 'named', name})
    assert.deepEqual(styled(String(40 + offset)).bg, {type: 'named', name})
    assert.deepEqual(styled(String(90 + offset)).fg, {type: 'named', name: `bright${name.charAt(0).toUpperCase()}${name.slice(1)}`})
    assert.deepEqual(styled(String(100 + offset)).bg, {type: 'named', name: `bright${name.charAt(0).toUpperCase()}${name.slice(1)}`})
  }
})

test('39 and 49 restore default colors without touching other attributes', () => {
  const colored = styled('1;31;42')
  const resetFg = styled('39', colored)
  assert.deepEqual(resetFg.fg, {type: 'default'})
  assert.deepEqual(resetFg.bg, {type: 'named', name: 'green'})
  assert.equal(resetFg.bold, true)
  const resetBg = styled('49', colored)
  assert.deepEqual(resetBg.bg, {type: 'default'})
  assert.deepEqual(resetBg.fg, {type: 'named', name: 'red'})
})

test('256-color foreground and background in semicolon form', () => {
  const style = styled('38;5;196;48;5;21')
  assert.deepEqual(style.fg, {type: 'indexed', index: 196})
  assert.deepEqual(style.bg, {type: 'indexed', index: 21})
})

test('256-color in colon form', () => {
  const style = styled('38:5:196;48:5:21')
  assert.deepEqual(style.fg, {type: 'indexed', index: 196})
  assert.deepEqual(style.bg, {type: 'indexed', index: 21})
})

test('truecolor foreground and background in semicolon form', () => {
  const style = styled('38;2;1;2;3;48;2;250;251;252')
  assert.deepEqual(style.fg, {type: 'rgb', r: 1, g: 2, b: 3})
  assert.deepEqual(style.bg, {type: 'rgb', r: 250, g: 251, b: 252})
})

test('truecolor in colon form with and without the colorspace id', () => {
  assert.deepEqual(styled('38:2::1:2:3').fg, {type: 'rgb', r: 1, g: 2, b: 3})
  assert.deepEqual(styled('38:2:1:2:3').fg, {type: 'rgb', r: 1, g: 2, b: 3})
  assert.deepEqual(styled('48:2::10:20:30').bg, {type: 'rgb', r: 10, g: 20, b: 30})
})

test('parameters consumed by an extended color are not reinterpreted as codes', () => {
  // 0 inside the rgb triplet must not reset and 1 must not turn bold on.
  const style = styled('1;38;2;0;1;7')
  assert.equal(style.bold, true)
  assert.deepEqual(style.fg, {type: 'rgb', r: 0, g: 1, b: 7})
})

test('codes after an extended color still apply', () => {
  const style = styled('38;5;1;31')
  assert.deepEqual(style.fg, {type: 'named', name: 'red'})
  const rgbThenUnderline = styled('38;2;1;2;3;4')
  assert.deepEqual(rgbThenUnderline.fg, {type: 'rgb', r: 1, g: 2, b: 3})
  assert.equal(rgbThenUnderline.underline, 'single')
})

test('out-of-range color components leave the color unchanged', () => {
  const base = styled('31')
  assert.deepEqual(styled('38;5;256', base).fg, base.fg)
  assert.deepEqual(styled('38;5;abc', base).fg, base.fg)
  assert.deepEqual(styled('38;2;256;0;0', base).fg, base.fg)
  assert.deepEqual(styled('38:2::1:2:300', base).fg, base.fg)
  assert.deepEqual(styled('48;5;300', styled('42')).bg, {type: 'named', name: 'green'})
})

test('incomplete extended colors leave the color unchanged and do not bleed into later codes', () => {
  const base = styled('31')
  assert.deepEqual(styled('38;2;1;2', base).fg, base.fg)
  assert.deepEqual(styled('38;5', base).fg, base.fg)
  assert.deepEqual(styled('38', base).fg, base.fg)
  const after = styled('1;38;2;1;2;3;4', styled('0'))
  assert.equal(after.underline, 'single')
  assert.equal(after.bold, true)
})

test('unknown extended color modes leave the color and interpret following params as codes', () => {
  // The unknown mode parameter is consumed; the parameter after it is a
  // normal code and enables bold.
  const style = styled('38;3;1')
  assert.deepEqual(style.fg, {type: 'default'})
  assert.equal(style.italic, false)
  assert.equal(style.bold, true)
})

test('underline color parameters are consumed and do not leak into other attributes', () => {
  const style = styled('1;58;5;10;59;99')
  assert.equal(style.bold, true)
  assert.equal(style.blink, false)
  assert.equal(stylesEqual({...style, bold: false}, defaultStyle()), true)
})

test('empty parameters act as zero at any position', () => {
  assert.equal(stylesEqual(styled('31;'), defaultStyle()), true)
  assert.equal(stylesEqual(styled(';'), defaultStyle()), true)
  assert.deepEqual(styled('0;;31').fg, {type: 'named', name: 'red'})
})

test('applySgr does not mutate the input style', () => {
  const base = defaultStyle()
  const snapshot = {...base}
  applySgr('1;31;4:3;38;2;1;2;3', base)
  assert.deepEqual(base, snapshot)
  assert.equal(base.fg, snapshot.fg)
})

test('realistic compound sequence (underline color and styled text)', () => {
  const style = styled('1;38:2::255:128:0;48:5:235;4:3;53')
  assert.equal(style.bold, true)
  assert.deepEqual(style.fg, {type: 'rgb', r: 255, g: 128, b: 0})
  assert.deepEqual(style.bg, {type: 'indexed', index: 235})
  assert.equal(style.underline, 'curly')
  assert.equal(style.overline, true)
})
