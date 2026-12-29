/**
 * Test harness for components: mounts React trees on the real renderer and
 * gives tests a small surface to inspect the DOM, paint the tree and drive
 * the input dispatcher without a session.
 */
import {createElement} from 'react'
import type {ReactNode} from 'react'
import {createRenderer} from '../../src/renderer/index.ts'
import type {GlyphRoot} from '../../src/renderer/index.ts'
import type {DOMElement} from '../../src/dom/index.ts'
import {createDispatcher, type DispatchResult, type InputDispatcher} from '../../src/input/index.ts'
import type {InputEvent} from '../../src/input/index.ts'
import {paint, type Painted} from '../../src/frame/index.ts'
import type {Size} from '../../src/layout/index.ts'

export type Mounted = {
  readonly root: GlyphRoot
  readonly rerender: (node: ReactNode) => void
  readonly unmount: () => void
  readonly text: () => string
  readonly shape: () => string
  /** All `<name>` descendants of the root, depth first. */
  readonly all: (name: DOMElement['nodeName']) => DOMElement[]
  /** First `<name>` descendant; throws when absent. */
  readonly find: (name: DOMElement['nodeName']) => DOMElement
  /** Paint the current DOM at `viewport` (default 40x12). */
  readonly paint: (viewport?: Size) => Painted
  /** Create a dispatcher over the root with painted rects for the current tree. */
  readonly dispatcher: (viewport?: Size) => InputDispatcher
}

function collect(node: DOMElement, out: DOMElement[]): void {
  out.push(node)
  for (const child of node.children) {
    if (child.nodeName !== '#text') collect(child, out)
  }
}

export function mount(node: ReactNode): Mounted {
  let commits = 0
  const root = createRenderer({
    onCommit: () => {
      commits += 1
    },
  })
  root.render(node)
  const all = (name: DOMElement['nodeName']): DOMElement[] => {
    const out: DOMElement[] = []
    collect(root.element, out)
    return out.filter((element) => element.nodeName === name)
  }
  const find = (name: DOMElement['nodeName']): DOMElement => {
    const first = all(name)[0]
    if (first === undefined) throw new Error(`test: no ${name} in tree`)
    return first
  }
  const textOf = (element: DOMElement): string => {
    let out = ''
    for (const child of element.children) {
      out += child.nodeName === '#text' ? child.nodeValue : textOf(child)
    }
    return out
  }
  const describe = (element: DOMElement): string => {
    const name = element.nodeName.replace('glyph-', '')
    if (element.children.length === 0) return name
    const children = element.children
      .map((child) => (child.nodeName === '#text' ? JSON.stringify(child.nodeValue) : describe(child)))
      .join(',')
    return `${name}(${children})`
  }
  const doPaint = (viewport: Size = {width: 40, height: 12}): Painted => paint(root.element, viewport)
  return {
    root,
    rerender: (next) => root.render(next),
    unmount: () => root.unmount(),
    text: () => textOf(root.element),
    shape: () => root.element.children.map((child) => (child.nodeName === '#text' ? JSON.stringify(child.nodeValue) : describe(child))).join(', '),
    all,
    find,
    paint: doPaint,
    dispatcher: (viewport) => createDispatcher(root.element, {rects: doPaint(viewport).rects}),
  }
}

export function h(type: string, props?: Record<string, unknown> | null, ...children: ReactNode[]): ReturnType<typeof createElement> {
  return createElement(type, props, ...children)
}

/** Build a normalized key event; name is null for printable characters. */
export function keyEvent(key: string | null, modifiers: Partial<{ctrl: boolean; shift: boolean; meta: boolean; super: boolean}> = {}): InputEvent {
  return {
    type: 'key',
    text: key,
    name: null,
    modifiers: {ctrl: false, shift: false, meta: false, super: false, ...modifiers},
    eventType: 1,
    sequence: key ?? '',
  }
}

export type {DispatchResult}
