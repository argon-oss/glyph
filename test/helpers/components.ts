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
import {createDispatcher, type InputDispatcher} from '../../src/input/index.ts'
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
  readonly uncaught: readonly unknown[]
}

type ErrorInfo = {readonly componentStack?: string | null}

function collect(node: DOMElement, out: DOMElement[]): void {
  out.push(node)
  for (const child of node.children) {
    if (child.nodeName !== '#text') collect(child, out)
  }
}

function textOf(element: DOMElement): string {
  let out = ''
  for (const child of element.children) {
    out += child.nodeName === '#text' ? child.nodeValue : textOf(child)
  }
  return out
}

function describe(element: DOMElement): string {
  const name = element.nodeName.replace('glyph-', '')
  if (element.children.length === 0) return name
  const children = element.children
    .map((child) => (child.nodeName === '#text' ? JSON.stringify(child.nodeValue) : describe(child)))
    .join(',')
  return `${name}(${children})`
}

export type MountOptions = {
  /** Collect uncaught render errors instead of throwing them from render. */
  readonly silentErrors?: boolean
}

export function mount(node: ReactNode, options: MountOptions = {}): Mounted {
  const uncaught: unknown[] = []
  const root = createRenderer({
    onCommit: () => undefined,
    onUncaughtError: (error: unknown, _info: ErrorInfo) => {
      if (options.silentErrors === true) {
        uncaught.push(error)
        return
      }
      throw error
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
  const doPaint = (viewport: Size = {width: 40, height: 12}): Painted => paint(root.element, viewport)
  return {
    root,
    rerender: (next) => root.render(next),
    unmount: () => root.unmount(),
    text: () => textOf(root.element),
    shape: () =>
      root.element.children
        .map((child) => (child.nodeName === '#text' ? JSON.stringify(child.nodeValue) : describe(child)))
        .join(', '),
    all,
    find,
    paint: doPaint,
    dispatcher: (viewport) => createDispatcher(root.element, {rects: doPaint(viewport).rects}),
    uncaught,
  }
}

export {createElement as h}

/** Build an element with props the type checker rejects, to test runtime validation. */
export function invalid(type: unknown, props: Record<string, unknown>, ...children: ReactNode[]): ReturnType<typeof createElement> {
  return createElement(type as never, props as never, ...children)
}
