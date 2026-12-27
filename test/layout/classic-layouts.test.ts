/**
 * End-to-end invariants proven here: the classic application layouts compose
 * from the individual flexbox properties with the numbers a layout author
 * would predict on paper.
 */
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {box, quad, text} from './helpers.ts'

test('column shell: fixed header and footer with a growing content area between them', () => {
  const header = box({height: 2})
  const content = box({flexGrow: 1})
  const footer = box({height: 1})
  const root = box({flexDirection: 'column', width: 20, height: 10}, [header, content, footer])
  root.calculateLayout(20, 10)
  assert.deepEqual(quad(header), [0, 0, 20, 2])
  assert.deepEqual(quad(content), [0, 2, 20, 7])
  assert.deepEqual(quad(footer), [0, 9, 20, 1])
})

test('column shell: header and footer are separated by a gap', () => {
  const header = box({height: 1})
  const content = box({flexGrow: 1})
  const footer = box({height: 1})
  const root = box({flexDirection: 'column', width: 10, height: 8, rowGap: 1}, [header, content, footer])
  root.calculateLayout(10, 8)
  assert.deepEqual(quad(header), [0, 0, 10, 1])
  assert.deepEqual(quad(content), [0, 2, 10, 4])
  assert.deepEqual(quad(footer), [0, 7, 10, 1])
})

test('row sidebar: a fixed sidebar beside a growing content pane', () => {
  const sidebar = box({width: 6, height: 4})
  const main = box({flexGrow: 1})
  const root = box({flexDirection: 'row', width: 20, height: 4}, [sidebar, main])
  root.calculateLayout(20, 4)
  assert.deepEqual(quad(sidebar), [0, 0, 6, 4])
  assert.deepEqual(quad(main), [6, 0, 14, 4])
})

test('wrap grid: a growing grid pane takes the remaining width and flows cells into rows', () => {
  const cells = [0, 1, 2, 3, 4].map(() => box({width: 4, height: 2}))
  // flexBasis 0 makes the pane's flex base zero so it takes the full remaining
  // 14 cells; without it the pane's base would be its intrinsic 19-cell width.
  const grid = box(
    {flexDirection: 'row', flexWrap: 'wrap', gap: 1, flexGrow: 1, flexBasis: 0},
    cells,
  )
  const sidebar = box({width: 6, height: 9})
  const root = box({flexDirection: 'row', width: 20, height: 9}, [sidebar, grid])
  root.calculateLayout(20, 9)
  // Grid content width 20 - 6 = 14: three 4-wide cells and two 1-cell gaps fit
  // per row (4 + 1 + 4 + 1 + 4 = 14), so the grid has two rows.
  assert.deepEqual(quad(grid), [6, 0, 14, 9])
  assert.deepEqual(cells.map(quad), [
    [0, 0, 4, 2],
    [5, 0, 4, 2],
    [10, 0, 4, 2],
    [0, 3, 4, 2],
    [5, 3, 4, 2],
  ])
})

test('a flex-basis: 0 grid pane shrinks to the remaining width even before cells flow', () => {
  const cells = [0, 1, 2].map(() => box({width: 4, height: 1}))
  const grid = box(
    {flexDirection: 'row', flexWrap: 'wrap', flexGrow: 1, flexBasis: 0, height: 4},
    cells,
  )
  const sidebar = box({width: 10, height: 4})
  const root = box({flexDirection: 'row', width: 16, height: 4}, [sidebar, grid])
  root.calculateLayout(16, 4)
  // The pane gets 6 cells; cells of 4 wrap one per line: the second is at y=1.
  assert.deepEqual(quad(grid), [10, 0, 6, 4])
  assert.deepEqual(cells.map(quad), [[0, 0, 4, 1], [0, 1, 4, 1], [0, 2, 4, 1]])
})

test('centered overlay: a dialog is absolutely positioned over the full screen', () => {
  const backdrop = box({position: 'absolute', left: 0, top: 0, right: 0, bottom: 0})
  const dialog = box({position: 'absolute', left: 6, top: 4, width: 8, height: 3, border: 1})
  const root = box({width: 20, height: 11}, [backdrop, dialog])
  root.calculateLayout(20, 11)
  assert.deepEqual(quad(backdrop), [0, 0, 20, 11])
  assert.deepEqual(quad(dialog), [6, 4, 8, 3])
})

test('toolbar: a full-width row with a spacer pushing a status label to the right', () => {
  const title = text(5, 1)
  const spacer = box({flexGrow: 1, height: 1})
  const status = text(3, 1)
  const bar = box({flexDirection: 'row', width: 20, height: 1, alignItems: 'flex-start'}, [title, spacer, status])
  bar.calculateLayout(20, 1)
  assert.deepEqual(quad(title), [0, 0, 5, 1])
  assert.deepEqual(quad(spacer), [5, 0, 12, 1])
  assert.deepEqual(quad(status), [17, 0, 3, 1])
})

test('equal-width tabs: three growing tabs split an odd width without losing a cell', () => {
  const tabs = [0, 1, 2].map(() => box({flexGrow: 1, height: 1}))
  const root = box({flexDirection: 'row', width: 10, height: 1}, tabs)
  root.calculateLayout(10, 1)
  // 10 / 3 = 3.33: rounded edges 0, 3, 7, 10.
  assert.deepEqual(tabs.map(quad), [[0, 0, 3, 1], [3, 0, 4, 1], [7, 0, 3, 1]])
  assert.equal(tabs.reduce((sum, tab) => sum + tab.getComputedWidth(), 0), 10)
})

test('bordered card: padding, border and gap compose inside a fixed card', () => {
  const label = text(6, 1)
  const value = text(3, 1)
  const row = box({flexDirection: 'row', gap: 1, alignItems: 'flex-start'}, [label, value])
  const card = box({width: 16, height: 5, border: 1, padding: 1}, [row])
  card.calculateLayout(16, 5)
  assert.deepEqual(quad(card), [0, 0, 16, 5])
  // Card content box: 16 - 2*(1 + 1) = 12 wide, 5 - 2*(1 + 1) = 1 tall.
  assert.deepEqual(quad(row), [2, 2, 12, 1])
  assert.deepEqual(quad(label), [0, 0, 6, 1])
  assert.deepEqual(quad(value), [7, 0, 3, 1])
})

test('two-pane split with a percentage pane and a growing pane', () => {
  const left = box({width: '25%', height: 3})
  const right = box({flexGrow: 1})
  const root = box({flexDirection: 'row', width: 20, height: 3}, [left, right])
  root.calculateLayout(20, 3)
  assert.deepEqual(quad(left), [0, 0, 5, 3])
  assert.deepEqual(quad(right), [5, 0, 15, 3])
})

test('a wrapped list of text rows: wrapped measure height drives each row height', () => {
  const rows = [0, 1].map(() => {
    const node = box({width: 5})
    node.setMeasureFunc((width, widthMode) => {
      const available = widthMode === 'undefined' ? 10 : width ?? 0
      return {width: Math.min(10, available), height: Math.max(1, Math.ceil(10 / available))}
    })
    return node
  })
  const root = box({flexDirection: 'column', width: 5}, rows)
  root.calculateLayout(5)
  // Each row measures 2 lines at width 5: 2 + 2 = 4.
  assert.deepEqual(quad(root), [0, 0, 5, 4])
  assert.deepEqual(rows.map(quad), [[0, 0, 5, 2], [0, 2, 5, 2]])
})

test('a centered modal is produced by column growth with justify-content: center and align-items: center', () => {
  const modal = box({width: 6, height: 2})
  const root = box(
    {flexDirection: 'column', width: 20, height: 10, justifyContent: 'center', alignItems: 'center'},
    [modal],
  )
  root.calculateLayout(20, 10)
  assert.deepEqual(quad(modal), [7, 4, 6, 2])
})

test('a scrollable viewport: overflow container keeps its height, content grows beyond it', () => {
  const lines = [0, 1, 2].map(() => box({height: 4, flexShrink: 0}))
  const content = box({flexDirection: 'column', flexGrow: 1, flexShrink: 0, width: '100%'}, lines)
  const viewport = box({width: 10, height: 5, overflow: 'scroll', flexShrink: 0}, [content])
  const root = box({flexDirection: 'column', width: 10, height: 5}, [viewport])
  root.calculateLayout(10, 5)
  assert.deepEqual(quad(viewport), [0, 0, 10, 5])
  // Content is not shrunk: 3 lines * 4 = 12 tall, overflowing the viewport.
  assert.deepEqual(quad(content), [0, 0, 10, 12])
  assert.deepEqual(lines.map(quad), [[0, 0, 10, 4], [0, 4, 10, 4], [0, 8, 10, 4]])
})
