import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h, createRef} from 'react'
import {find, mount} from './helpers.ts'
import type {DOMElement} from '../../src/dom/index.ts'

function recordedError(element: ReturnType<typeof h>): Error {
  const m = mount(element, {silentErrors: true})
  assert.equal(m.uncaught.length, 1)
  const error = m.uncaught[0]?.error
  assert.ok(error instanceof Error)
  return error
}

test('a callback ref on glyph-box receives the DOM element and null on unmount', () => {
  const calls: (DOMElement | null)[] = []
  const ref = (element: DOMElement | null): void => {
    calls.push(element)
  }
  const m = mount(h('glyph-box', {ref}, h('glyph-text', null, 'hi')))
  assert.equal(calls.length, 1)
  assert.equal(calls[0]?.nodeName, 'glyph-box')
  assert.equal(calls[0], find(m.root.element, 'glyph-box'))
  assert.deepEqual(find(m.root.element, 'glyph-box').attributes, {})
  m.unmount()
  assert.equal(calls.length, 2)
  assert.equal(calls[1], null)
})

test('an object ref on glyph-text tracks the element through detach and unmount', () => {
  const ref = createRef<DOMElement>()
  const currentName = (): string | undefined => ref.current?.nodeName
  const m = mount(h('glyph-box', null, h('glyph-text', {ref}, 'hi')))
  assert.equal(currentName(), 'glyph-text')
  assert.equal(ref.current, find(m.root.element, 'glyph-text'))
  m.rerender(h('glyph-box', null, h('glyph-text', null, 'hi')))
  assert.equal(ref.current, null)
  m.rerender(h('glyph-box', null, h('glyph-text', {ref}, 'hi')))
  assert.equal(currentName(), 'glyph-text')
  m.unmount()
  assert.equal(ref.current, null)
})

test('a callback ref on a nested virtual text receives the virtual element', () => {
  const calls: (DOMElement | null)[] = []
  const ref = (element: DOMElement | null): void => {
    calls.push(element)
  }
  const m = mount(h('glyph-text', null, 'a', h('glyph-text', {ref}, 'b')))
  assert.equal(calls.length, 1)
  assert.equal(calls[0]?.nodeName, 'glyph-virtual-text')
  assert.equal(calls[0], find(m.root.element, 'glyph-virtual-text'))
  m.unmount()
  assert.deepEqual(calls.map((call) => call?.nodeName ?? null), ['glyph-virtual-text', null])
})

test('swapping a callback ref detaches the old one with null and attaches the new one', () => {
  const first: (DOMElement | null)[] = []
  const second: (DOMElement | null)[] = []
  const m = mount(
    h('glyph-box', {
      ref: (element: DOMElement | null): void => {
        first.push(element)
      },
    }),
  )
  const box = find(m.root.element, 'glyph-box')
  m.rerender(
    h('glyph-box', {
      ref: (element: DOMElement | null): void => {
        second.push(element)
      },
    }),
  )
  assert.deepEqual(first, [box, null])
  assert.deepEqual(second, [box])
  m.unmount()
  assert.deepEqual(second, [box, null])
})

test('removing a subtree nulls its ref', () => {
  const calls: (DOMElement | null)[] = []
  const ref = (element: DOMElement | null): void => {
    calls.push(element)
  }
  const m = mount(h('glyph-box', null, h('glyph-text', {key: 'a', ref}, 'a')))
  m.rerender(h('glyph-box', null))
  assert.equal(calls.length, 2)
  assert.equal(calls[0]?.nodeName, 'glyph-text')
  assert.equal(calls[1], null)
})

test('invalid ref values are rejected with the ref contract message', () => {
  // String and number refs never reach the host: React rejects them itself
  // during element creation. Object-shaped bad refs reach our validator.
  for (const bad of ['nope', 42]) {
    const error = recordedError(h('glyph-box', {ref: bad}))
    assert.equal(error.message, 'Expected ref to be a function, an object returned by React.createRef(), or undefined/null.')
  }
  const array = recordedError(h('glyph-box', {ref: []}))
  assert.ok(array instanceof TypeError)
  assert.equal(
    array.message,
    'glyph: the "ref" prop on <glyph-box> must be a function or an object with a "current" property',
  )
})

test('non-writable object refs are rejected with the mutable-ref message and do not wedge the root', () => {
  const frozen = Object.freeze({current: null})
  const m = mount(h('glyph-box', {ref: frozen}, h('glyph-text', null, 'x')), {silentErrors: true})
  assert.equal(m.uncaught.length, 1)
  const frozenError = m.uncaught[0]?.error
  assert.ok(frozenError instanceof TypeError)
  assert.equal(
    frozenError.message,
    'glyph: the "ref" prop on <glyph-box> must be a mutable object with a writable "current" property',
  )
  m.rerender(h('glyph-box', null, h('glyph-text', null, 'ok')))
  assert.equal(m.text(), 'ok')
  m.unmount()

  const sealed = Object.seal({})
  const sealedError = recordedError(h('glyph-text', {ref: sealed}, 'hi'))
  assert.ok(sealedError instanceof TypeError)
  assert.equal(
    sealedError.message,
    'glyph: the "ref" prop on <glyph-text> must be a mutable object with a writable "current" property',
  )

  const readOnly = Object.defineProperty({}, 'current', {value: null, writable: false})
  const readOnlyError = recordedError(h('glyph-box', {ref: readOnly}))
  assert.equal(
    readOnlyError.message,
    'glyph: the "ref" prop on <glyph-box> must be a mutable object with a writable "current" property',
  )

  const getterOnly = Object.defineProperty({}, 'current', {get: () => null})
  const getterError = recordedError(h('glyph-box', {ref: getterOnly}))
  assert.equal(
    getterError.message,
    'glyph: the "ref" prop on <glyph-box> must be a mutable object with a writable "current" property',
  )
})

test('plain and accessor object refs without a writable data property are accepted', () => {
  const plain: {current?: unknown} = {}
  const m = mount(h('glyph-box', {ref: plain}, h('glyph-text', null, 'x')))
  assert.equal(plain.current, find(m.root.element, 'glyph-box'))
  m.unmount()
  assert.equal(plain.current, null)

  const seen: unknown[] = []
  let stored: unknown = null
  const accessor = Object.defineProperty({}, 'current', {
    get: () => stored,
    set: (value: unknown) => {
      stored = value
      seen.push(value)
    },
  })
  const withAccessor = mount(h('glyph-box', {ref: accessor}, h('glyph-text', null, 'y')))
  assert.equal(stored, find(withAccessor.root.element, 'glyph-box'))
  withAccessor.unmount()
  assert.deepEqual(seen.map((value) => (value === null ? null : 'element')), ['element', null])
})

test('unknown nested style and text style properties are rejected by name', () => {
  const style = recordedError(h('glyph-box', {style: {bogus: 1}}))
  assert.ok(style instanceof TypeError)
  assert.equal(style.message, 'glyph: unknown style property "bogus"')
  const textStyles = recordedError(h('glyph-box', {textStyles: {bogus: 1}}))
  assert.equal(textStyles.message, 'glyph: unknown text style property "bogus"')
  const layout = recordedError(h('glyph-box', {style: {layout: {bogus: 1}}}))
  assert.equal(layout.message, 'glyph: unknown layout property "bogus" in style.layout')
})

test('wrong boolean types in text styles are rejected with their path', () => {
  const fromProp = recordedError(h('glyph-box', {textStyles: {bold: 'yes'}}))
  assert.ok(fromProp instanceof TypeError)
  assert.equal(fromProp.message, 'glyph: textStyles.bold must be a boolean, got "yes"')
  const fromStyle = recordedError(h('glyph-box', {style: {text: {italic: 1}}}))
  assert.equal(fromStyle.message, 'glyph: style.text.italic must be a boolean, got 1')
})

test('bogus enum values are rejected with the allowed set', () => {
  const display = recordedError(h('glyph-box', {style: {layout: {display: 'bogus'}}}))
  assert.equal(display.message, 'glyph: style.layout.display must be one of "flex", "none", got "bogus"')
  const border = recordedError(h('glyph-box', {style: {border: 'bogus'}}))
  assert.equal(
    border.message,
    'glyph: style.border must be one of "single", "double", "round", "bold", "singleDouble", ' +
      '"doubleSingle", "classic", "arrow", "dashed", got "bogus"',
  )
  const position = recordedError(h('glyph-box', {style: {layout: {position: 'fixed'}}}))
  assert.equal(position.message, 'glyph: style.layout.position must be one of "relative", "absolute", got "fixed"')
  const alignItems = recordedError(h('glyph-box', {style: {layout: {alignItems: 'auto'}}}))
  assert.equal(
    alignItems.message,
    'glyph: style.layout.alignItems must be one of "stretch", "flex-start", "center", "flex-end", got "auto"',
  )
  const wrap = recordedError(h('glyph-box', {style: {textWrap: 'bogus'}}))
  assert.ok(wrap.message.startsWith('glyph: style.textWrap must be one of '))
  const underline = recordedError(h('glyph-box', {textStyles: {underline: 'wavy'}}))
  assert.ok(underline.message.startsWith('glyph: textStyles.underline must be one of '))
})

test('bad layout values are rejected before any write', () => {
  const notObject = recordedError(h('glyph-box', {style: {layout: 42}}))
  assert.ok(notObject instanceof TypeError)
  assert.equal(notObject.message, 'glyph: style.layout must be an object, got 42')
  const percent = recordedError(h('glyph-box', {style: {layout: {width: '50'}}}))
  assert.equal(
    percent.message,
    'glyph: style.layout.width must be a number, "auto", or a percentage like "50%", got "50"',
  )
  const nan = recordedError(h('glyph-box', {style: {layout: {flexGrow: Number.NaN}}}))
  assert.equal(nan.message, 'glyph: style.layout.flexGrow must be a finite number, got NaN')
  const boolWidth = recordedError(h('glyph-box', {style: {layout: {width: true}}}))
  assert.ok(boolWidth.message.startsWith('glyph: style.layout.width must be a number'))
})

test('bad colors are rejected with their path and byte range', () => {
  const named = recordedError(h('glyph-box', {textStyles: {color: {type: 'named', name: 'orange'}}}))
  assert.ok(named instanceof TypeError)
  assert.ok(named.message.startsWith('glyph: textStyles.color.name must be one of '))
  const bogusType = recordedError(h('glyph-box', {textStyles: {color: {type: 'bogus'}}}))
  assert.equal(
    bogusType.message,
    'glyph: textStyles.color.type must be one of "default", "named", "indexed", "rgb", got "bogus"',
  )
  const indexed = recordedError(h('glyph-box', {textStyles: {color: {type: 'indexed', index: 300}}}))
  assert.ok(indexed instanceof RangeError)
  assert.equal(indexed.message, 'glyph: textStyles.color.index must be an integer in 0..255, got 300')
  const rgb = recordedError(h('glyph-box', {style: {backgroundColor: {type: 'rgb', r: 256, g: 0, b: 0}}}))
  assert.ok(rgb instanceof RangeError)
  assert.equal(rgb.message, 'glyph: style.backgroundColor.r must be an integer in 0..255, got 256')
  const extra = recordedError(h('glyph-box', {textStyles: {color: {type: 'default', name: 'red'}}}))
  assert.equal(extra.message, 'glyph: unknown color property "name" in textStyles.color')
  const notObject = recordedError(h('glyph-box', {textStyles: {color: 'red'}}))
  assert.equal(notObject.message, 'glyph: textStyles.color must be an object, got "red"')
})

test('NaN and fractional tabIndex values are rejected', () => {
  const nan = recordedError(h('glyph-box', {tabIndex: Number.NaN}))
  assert.ok(nan instanceof TypeError)
  assert.equal(nan.message, 'glyph: the "tabIndex" prop on <glyph-box> must be an integer, got NaN')
  const fractional = recordedError(h('glyph-box', {tabIndex: 1.5}))
  assert.equal(fractional.message, 'glyph: the "tabIndex" prop on <glyph-box> must be an integer, got 1.5')
})

test('border decorations validate their nested shapes', () => {
  const side = recordedError(h('glyph-box', {style: {borderSides: {middle: true}}}))
  assert.equal(side.message, 'glyph: unknown border side "middle" in style.borderSides')
  const sideValue = recordedError(h('glyph-box', {style: {borderSides: {top: 'yes'}}}))
  assert.equal(sideValue.message, 'glyph: style.borderSides.top must be a boolean, got "yes"')
  const missingText = recordedError(h('glyph-box', {style: {borderText: {position: 'top'}}}))
  assert.equal(missingText.message, 'glyph: style.borderText.text must be a string, got undefined')
  const offset = recordedError(h('glyph-box', {style: {borderText: {text: 'x', offset: 'left'}}}))
  assert.equal(offset.message, 'glyph: style.borderText.offset must be a finite number, got "left"')
  const color = recordedError(h('glyph-box', {style: {borderColors: {top: {type: 'indexed', index: -1}}}}))
  assert.ok(color instanceof RangeError)
  assert.equal(color.message, 'glyph: style.borderColors.top.index must be an integer in 0..255, got -1')
  const noSelect = recordedError(h('glyph-box', {style: {noSelect: 'everywhere'}}))
  assert.equal(noSelect.message, 'glyph: style.noSelect must be one of "from-left-edge", got "everywhere"')
})

test('non-finite and non-integer borderText offsets are rejected', () => {
  const nan = recordedError(h('glyph-box', {style: {borderText: {text: 'x', offset: Number.NaN}}}))
  assert.ok(nan instanceof TypeError)
  assert.equal(nan.message, 'glyph: style.borderText.offset must be a finite number, got NaN')
  const infinity = recordedError(h('glyph-box', {style: {borderText: {text: 'x', offset: Number.POSITIVE_INFINITY}}}))
  assert.ok(infinity instanceof TypeError)
  assert.equal(infinity.message, 'glyph: style.borderText.offset must be a finite number, got Infinity')
  const fractional = recordedError(h('glyph-box', {style: {borderText: {text: 'x', offset: 1.5}}}))
  assert.ok(fractional instanceof TypeError)
  assert.equal(fractional.message, 'glyph: style.borderText.offset must be an integer, got 1.5')
})

test('contentOffsetY must be a finite number at the renderer boundary', () => {
  const nan = recordedError(h('glyph-box', {style: {contentOffsetY: Number.NaN}}))
  assert.ok(nan instanceof TypeError)
  assert.equal(nan.message, 'glyph: style.contentOffsetY must be a finite number, got NaN')
  const word = recordedError(h('glyph-box', {style: {contentOffsetY: '3'}}))
  assert.equal(word.message, 'glyph: style.contentOffsetY must be a finite number, got "3"')
})

test('a full valid style passes validation and reaches the DOM unchanged', () => {
  const style = {
    layout: {display: 'none', position: 'absolute', width: '50%', minWidth: 10, flexBasis: 'content'},
    textWrap: 'truncate-middle',
    border: 'round',
    borderSides: {top: true, left: false},
    borderText: {text: 'x', position: 'bottom', align: 'center', offset: 1, color: {type: 'named', name: 'red'}, dim: true},
    borderColor: {type: 'default'},
    borderColors: {top: {type: 'rgb', r: 1, g: 2, b: 3}},
    borderDim: true,
    text: {bold: true, italic: false, underline: 'curly', color: {type: 'indexed', index: 42}},
    backgroundColor: {type: 'named', name: 'blue'},
    opaque: true,
    noSelect: 'from-left-edge',
    contentOffsetY: -2,
  }
  const m = mount(h('glyph-box', {style, textStyles: {dim: true}}))
  assert.deepEqual(find(m.root.element, 'glyph-box').style, {...style, text: {...style.text, dim: true}})
  m.unmount()
})

test('a rejected style on update leaves the previous style in place', () => {
  const m = mount(h('glyph-box', {style: {border: 'single'}}), {silentErrors: true})
  const box = find(m.root.element, 'glyph-box')
  m.rerender(h('glyph-box', {style: {layout: {display: 'bogus'}}}))
  assert.equal(m.uncaught.length, 1)
  const error = m.uncaught[0]?.error
  assert.ok(error instanceof TypeError)
  assert.equal(error.message, 'glyph: style.layout.display must be one of "flex", "none", got "bogus"')
  assert.deepEqual(box.style, {border: 'single'})
})
