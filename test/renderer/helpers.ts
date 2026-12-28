import {createRenderer} from '../../src/renderer/index.ts'
import type {GlyphRoot} from '../../src/renderer/index.ts'
import type {DOMElement, DOMNode, TextNode} from '../../src/dom/index.ts'
import type {ReactNode} from 'react'

export type ErrorRecord = {readonly error: unknown; readonly componentStack: string | null | undefined}

export type Mounted = {
  readonly root: GlyphRoot
  readonly commits: () => number
  readonly uncaught: ErrorRecord[]
  readonly caught: ErrorRecord[]
  readonly recoverable: ErrorRecord[]
  readonly rerender: (node: ReactNode) => void
  readonly unmount: () => void
  /** Every DOM node in document order, depth first. */
  readonly nodes: () => DOMNode[]
  /** Concatenated `#text` values in document order. */
  readonly text: () => string
  /** Nested element names, e.g. `box(text(#text))`; text nodes are `#text`. */
  readonly shape: () => string
  /** Direct children of the root element. */
  readonly top: () => readonly DOMNode[]
}

function describe(node: DOMNode): string {
  if (node.nodeName === '#text') return node.nodeValue === '' ? '#text' : `#text(${JSON.stringify(node.nodeValue)})`
  if (node.children.length === 0) return node.nodeName.replace('glyph-', '')
  return `${node.nodeName.replace('glyph-', '')}(${node.children.map(describe).join(', ')})`
}

function collect(node: DOMNode, out: DOMNode[]): void {
  out.push(node)
  if (node.nodeName === '#text') return
  for (const child of node.children) collect(child, out)
}

function record(entries: ErrorRecord[], error: unknown, info: {componentStack?: string | null}): void {
  entries.push({error, componentStack: info.componentStack})
}

export function mount(node: ReactNode, options: {silentErrors?: boolean} = {}): Mounted {
  let commitCount = 0
  const uncaught: ErrorRecord[] = []
  const caught: ErrorRecord[] = []
  const recoverable: ErrorRecord[] = []
  const silent = options.silentErrors === true
  const root = createRenderer({
    onCommit: () => {
      commitCount += 1
    },
    onUncaughtError: (error, info) => {
      if (!silent) throw error
      record(uncaught, error, info)
    },
    onCaughtError: (error, info) => {
      if (!silent) throw error
      record(caught, error, info)
    },
    onRecoverableError: (error, info) => {
      record(recoverable, error, info)
    },
  })
  const element: DOMElement = root.element
  root.render(node)
  const nodes = (): DOMNode[] => {
    const out: DOMNode[] = []
    collect(root.element, out)
    return out
  }
  return {
    root,
    commits: () => commitCount,
    uncaught,
    caught,
    recoverable,
    rerender: (next) => {
      root.render(next)
    },
    unmount: () => {
      root.unmount()
    },
    nodes,
    text: () =>
      nodes()
        .filter((n): n is TextNode => n.nodeName === '#text')
        .map((n) => n.nodeValue)
        .join(''),
    shape: () => root.element.children.map(describe).join(', '),
    top: () => root.element.children,
  }
}

/** First descendant element with the given DOM element name. */
export function find(element: DOMElement, name: DOMElement['nodeName']): DOMElement {
  const out: DOMElement[] = []
  const visit = (node: DOMNode): void => {
    if (node.nodeName === name) out.push(node)
    if (node.nodeName !== '#text') for (const child of node.children) visit(child)
  }
  visit(element)
  const first = out[0]
  if (first === undefined) throw new Error(`no ${name} in tree`)
  return first
}

export function elements(element: DOMElement, name: DOMElement['nodeName']): DOMElement[] {
  const out: DOMElement[] = []
  const visit = (node: DOMNode): void => {
    if (node.nodeName === name) out.push(node)
    if (node.nodeName !== '#text') for (const child of node.children) visit(child)
  }
  visit(element)
  return out
}
