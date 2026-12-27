import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseOsc, parseOscColor} from '../../src/termio/osc.ts'
import type {Action} from '../../src/termio/index.ts'

function osc(content: string): Action {
  return parseOsc(content)
}

test('OSC 0/1/2 set the window and icon title', () => {
  assert.deepEqual(osc('0;hello'), {type: 'title', kind: 'both', text: 'hello'})
  assert.deepEqual(osc('1;icon'), {type: 'title', kind: 'icon', text: 'icon'})
  assert.deepEqual(osc('2;window title'), {type: 'title', kind: 'window', text: 'window title'})
  assert.deepEqual(osc('2;'), {type: 'title', kind: 'window', text: ''})
  assert.deepEqual(osc('0;a;b;c'), {type: 'title', kind: 'both', text: 'a;b;c'})
})

test('OSC 8 opens a hyperlink with raw params and uri', () => {
  assert.deepEqual(osc('8;;https://example.com'), {
    type: 'link',
    uri: 'https://example.com',
    params: '',
  })
  assert.deepEqual(osc('8;id=abc:foo=bar;https://example.com/a;b?c=1'), {
    type: 'link',
    uri: 'https://example.com/a;b?c=1',
    params: 'id=abc:foo=bar',
  })
})

test('OSC 8 with an empty URI closes the link', () => {
  assert.deepEqual(osc('8;;'), {type: 'link', uri: '', params: ''})
  assert.deepEqual(osc('8;id=1;'), {type: 'link', uri: '', params: 'id=1'})
})

test('OSC 8 without any separator closes the link with empty params', () => {
  assert.deepEqual(osc('8'), {type: 'link', uri: '', params: ''})
})

test('OSC 21337 tab status: fields, clears and escapes', () => {
  assert.deepEqual(osc('21337;indicator=#ff0000;status=busy;status-color=rgb:0/ffff/0'), {
    type: 'tabstatus',
    indicator: {type: 'rgb', r: 255, g: 0, b: 0},
    status: 'busy',
    statusColor: {type: 'rgb', r: 0, g: 255, b: 0},
  })
  assert.deepEqual(osc('21337;indicator=;status=;status-color='), {
    type: 'tabstatus',
    indicator: null,
    status: null,
    statusColor: null,
  })
  assert.deepEqual(osc('21337;status'), {type: 'tabstatus', status: null})
  assert.deepEqual(osc('21337;status=a\\;b\\\\c'), {type: 'tabstatus', status: 'a;b\\c'})
})

test('OSC 21337 omits fields that were not mentioned', () => {
  const indicatorOnly = osc('21337;indicator=#00ff00')
  assert.deepEqual(indicatorOnly, {type: 'tabstatus', indicator: {type: 'rgb', r: 0, g: 255, b: 0}})
  assert.equal('status' in indicatorOnly, false)
  assert.equal('statusColor' in indicatorOnly, false)

  const statusOnly = osc('21337;status=x')
  assert.equal('indicator' in statusOnly, false)
  assert.equal('statusColor' in statusOnly, false)

  assert.deepEqual(osc('21337;'), {type: 'tabstatus'})
})

test('OSC 21337 ignores unknown keys and unparseable colors', () => {
  assert.deepEqual(osc('21337;bogus=1;status=ok'), {type: 'tabstatus', status: 'ok'})
  const badColor = osc('21337;indicator=nonsense;status=ok')
  assert.deepEqual(badColor, {type: 'tabstatus', status: 'ok'})
  assert.equal('indicator' in badColor, false)
})

test('parseOscColor accepts #rrggbb and rgb:r/g/b with 1-4 digit components', () => {
  assert.deepEqual(parseOscColor('#a1B2c3'), {type: 'rgb', r: 161, g: 178, b: 195})
  assert.deepEqual(parseOscColor('rgb:ff/80/00'), {type: 'rgb', r: 255, g: 128, b: 0})
  assert.deepEqual(parseOscColor('rgb:f/8/0'), {type: 'rgb', r: 255, g: 136, b: 0})
  assert.deepEqual(parseOscColor('rgb:ffff/0000/8080'), {type: 'rgb', r: 255, g: 0, b: 128})
  assert.equal(parseOscColor('#fff'), null)
  assert.equal(parseOscColor('red'), null)
  assert.equal(parseOscColor('rgb:1/2'), null)
  assert.equal(parseOscColor(''), null)
})

test('unknown OSC commands surface with the ESC ] prefix and content', () => {
  assert.deepEqual(osc('52;c;YWJj'), {type: 'unknown', sequence: '\x1b]52;c;YWJj'})
  assert.deepEqual(osc('9;notification'), {type: 'unknown', sequence: '\x1b]9;notification'})
  assert.deepEqual(osc(''), {type: 'unknown', sequence: '\x1b]'})
  assert.deepEqual(osc('abc;x'), {type: 'unknown', sequence: '\x1b]abc;x'})
  assert.deepEqual(osc('133;A'), {type: 'unknown', sequence: '\x1b]133;A'})
})
