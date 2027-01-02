import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement, createRef} from 'react'
import {Box, Link, Newline, ScrollBox, Spacer, Text} from '../../src/components/index.ts'
import type {DOMElement} from '../../src/dom/index.ts'
import {LayoutEdge} from '../../src/layout/index.ts'
import type {ClickEvent} from '../../src/input/index.ts'
import {invalid, mount} from '../helpers/components.ts'

test('Box renders a glyph-box and maps layout, border and color props', () => {
  const m = mount(
    createElement(
      Box,
      {
        borderStyle: 'round',
        paddingX: 1,
        gap: 1,
        flexDirection: 'row',
        width: 20,
        height: '50%',
        borderColor: 'cyan',
        borderDim: true,
        backgroundColor: 'blue',
        noSelect: true,
        textWrap: 'truncate',
        marginTop: 1,
        opaque: true,
        contentOffsetY: 3,
      },
      createElement(Text, null, 'hi'),
    ),
  )
  const box = m.find('glyph-box')
  assert.deepEqual(box.style, {
    border: 'round',
    borderColor: {type: 'named', name: 'cyan'},
    borderDim: true,
    backgroundColor: {type: 'named', name: 'blue'},
    noSelect: true,
    textWrap: 'truncate',
    opaque: true,
    contentOffsetY: 3,
    layout: {
      flexDirection: 'row',
      width: 20,
      height: '50%',
      paddingX: 1,
      gap: 1,
      marginTop: 1,
    },
  })
  assert.ok(box.layout !== null)
  box.layout.calculateLayout(40, 20)
  assert.equal(box.layout.getComputedBorder(LayoutEdge.Top), 1)
})

test('Box leaves an undefined style absent and accepts no children', () => {
  const m = mount(createElement(Box))
  assert.deepEqual(m.find('glyph-box').style, {})
  assert.equal(m.shape(), 'box')
})

test('Box accepts borderSides, borderText and borderColors with named colors', () => {
  const m = mount(
    createElement(Box, {
      borderStyle: 'single',
      borderSides: {top: true, bottom: false},
      borderText: {text: 'title', align: 'center', color: {type: 'named', name: 'green'}},
      borderColors: {left: 'red', right: {type: 'rgb', r: 1, g: 2, b: 3}},
    }),
  )
  assert.deepEqual(m.find('glyph-box').style, {
    border: 'single',
    borderSides: {top: true, bottom: false},
    borderText: {text: 'title', align: 'center', color: {type: 'named', name: 'green'}},
    borderColors: {left: {type: 'named', name: 'red'}, right: {type: 'rgb', r: 1, g: 2, b: 3}},
  })
})

test('Box forwards tabIndex, autoFocus and handlers', () => {
  const onClick = (_event: ClickEvent): void => undefined
  const m = mount(createElement(Box, {tabIndex: 2, autoFocus: true, onClick}))
  const box = m.find('glyph-box')
  assert.equal(box.attributes.tabIndex, 2)
  assert.equal(box.attributes.autoFocus, true)
  assert.equal(box.attributes.handlers?.onClick, onClick)
  assert.deepEqual(box.style, {})
})

test('Box forwards a ref-as-prop to its DOMElement and clears it on unmount', () => {
  const ref = createRef<DOMElement>()
  const m = mount(createElement(Box, {ref, width: 6, height: 2}, createElement(Text, null, 'hi')))
  assert.equal(ref.current, m.find('glyph-box'))
  assert.equal(ref.current?.nodeName, 'glyph-box')
  m.unmount()
  assert.equal(ref.current, null)
})

test('Box forwards a callback ref to its DOMElement', () => {
  const seen: (DOMElement | null)[] = []
  const m = mount(createElement(Box, {ref: (element: DOMElement | null) => { seen.push(element) }}, createElement(Text, null, 'hi')))
  assert.equal(seen[seen.length - 1], m.find('glyph-box'))
  m.unmount()
  assert.equal(seen[seen.length - 1], null)
})

test('ScrollBox forwards a ref-as-prop to its DOMElement', () => {
  const ref = createRef<DOMElement>()
  const m = mount(createElement(ScrollBox, {ref, height: 2}, createElement(Text, null, 'row')))
  assert.equal(ref.current, m.find('glyph-box'))
  m.unmount()
  assert.equal(ref.current, null)
})

test('Box rejects unknown props, unknown color names and unknown border sides', () => {
  assert.throws(() => mount(invalid(Box, {bogus: 1})), /unknown prop "bogus" on <Box>/)
  assert.throws(() => mount(invalid(Box, {borderColor: 'notacolor'})), /named ANSI color/)
  assert.throws(() => mount(invalid(Box, {borderColors: {bogus: 'red'}})), /unknown border side "bogus" in borderColors/)
  assert.throws(() => mount(invalid(Box, {borderSides: {bogus: true}})), /unknown border side "bogus"/)
  assert.throws(() => mount(invalid(Box, {borderColors: {top: 'notacolor'}})), /named ANSI color/)
})

test('Text maps style props to textStyles and wrap to style.textWrap', () => {
  const m = mount(
    createElement(
      Text,
      {
        color: 'cyan',
        backgroundColor: {type: 'indexed', index: 4},
        bold: true,
        dim: false,
        italic: true,
        underline: 'curly',
        blink: true,
        inverse: true,
        hidden: false,
        strikethrough: true,
        overline: true,
        wrap: 'truncate-middle',
      },
      'hello ',
      42,
    ),
  )
  const text = m.find('glyph-text')
  assert.equal(m.shape(), 'text("hello ","42")')
  assert.deepEqual(text.style, {
    textWrap: 'truncate-middle',
    text: {
      color: {type: 'named', name: 'cyan'},
      backgroundColor: {type: 'indexed', index: 4},
      bold: true,
      dim: false,
      italic: true,
      underline: 'curly',
      blink: true,
      inverse: true,
      hidden: false,
      strikethrough: true,
      overline: true,
    },
  })
})

test('nested Text becomes a virtual text carrier', () => {
  const m = mount(createElement(Text, {color: 'red'}, 'a', createElement(Text, {bold: true}, 'b')))
  assert.equal(m.shape(), 'text("a",virtual-text("b"))')
  const painted = m.paint({width: 4, height: 1})
  assert.equal(painted.screen.width, 4)
  assert.throws(() => mount(invalid(Text, {nope: true})), /unknown prop "nope" on <Text>/)
  assert.throws(() => mount(invalid(Text, {color: 'chartreuse'})), /named ANSI color/)
})

test('Spacer is a flexible empty box with an overridable flexGrow', () => {
  const m = mount(createElement(Box, {flexDirection: 'row', width: 10}, createElement(Spacer), createElement(Spacer, {flexGrow: 2} as never)))
  const boxes = m.all('glyph-box')
  assert.deepEqual(boxes[1]?.style, {layout: {flexGrow: 1}})
  assert.deepEqual(boxes[2]?.style, {layout: {flexGrow: 2}})
  assert.throws(() => mount(invalid(Spacer, {bogus: 1})), /unknown prop "bogus" on <Spacer>/)
})

test('Newline is a virtual text carrier with a newline run inside Text', () => {
  const m = mount(createElement(Text, null, 'a', createElement(Newline), 'b'))
  assert.equal(m.shape(), 'text("a",virtual-text("\\n"),"b")')
  const outside = mount(createElement(Newline))
  assert.equal(outside.shape(), 'text("\\n")')
  assert.equal(outside.paint({width: 4, height: 3}).screen.height, 3)
  assert.throws(() => mount(invalid(Newline, {bogus: 1})), /unknown prop "bogus" on <Newline>/)
})

test('Link renders a glyph-link with href, text styles and handlers', () => {
  const onClick = (_event: ClickEvent): void => undefined
  const m = mount(
    createElement(
      Text,
      null,
      'see ',
      createElement(Link, {href: 'https://example.test', color: 'blue', underline: true, onClick}, 'site'),
    ),
  )
  const link = m.find('glyph-link')
  assert.equal(link.attributes.href, 'https://example.test')
  assert.equal(link.attributes.handlers?.onClick, onClick)
  assert.deepEqual(link.style.text, {color: {type: 'named', name: 'blue'}, underline: true})
  assert.equal(m.text(), 'see site')
  assert.throws(() => mount(invalid(Link, {href: ''}, 'x')), /non-empty string "href"/)
  assert.throws(() => mount(createElement(Text, null, invalid(Link, {href: 'https://x', bogus: 1}, 'x'))), /unknown prop/)
})
