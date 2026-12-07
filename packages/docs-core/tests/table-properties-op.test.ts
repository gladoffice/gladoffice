// SPDX-License-Identifier: Apache-2.0
// setTableProperties (docs/spec/docs-shared-agent.md, Editor commands as tools): Table
// Properties › Table alignment and Options (default cell margins) and Row › Allow row to
// break across pages, the attrs the dialog writes.
import { beforeAll, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/extensions'
import { executeOps } from '../src/ai/ops'
import { loadMoreOps } from '../src/ai/more-op-catalog'

beforeAll(() => loadMoreOps())

function editorWithTable(): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content:
      '<p>Intro</p><table><tbody><tr><td><p>a</p></td><td><p>b</p></td></tr><tr><td><p>c</p></td><td><p>d</p></td></tr></tbody></table>',
  })
}

it('setTableProperties sets the alignment, the default cell margins and row breaking like the dialog', () => {
  const editor = editorWithTable()
  const done = executeOps(editor, [
    {
      op: 'setTableProperties',
      target: { nodeType: 'table' },
      align: 'center',
      cellMargins: { left: '0.3cm', top: 0 },
      allowRowBreak: false,
    },
  ])
  expect(done.ok, JSON.stringify(done)).toBe(true)
  const table = editor.state.doc.child(1)
  expect(table.attrs.tblAlign).toBe('center')
  expect(table.attrs.cellMar).toEqual({ top: 0, right: 108, bottom: 0, left: 170 })
  expect(table.attrs.cellMarEdited).toBe(true)
  table.forEach((row) =>
    expect(row.attrs).toMatchObject({ cantSplit: true, cantSplitEdited: true }),
  )
  editor.destroy()
})

it('deleteTableCells shifts the cells left or up like Delete Cells', () => {
  const cellTexts = (editor: Editor) => {
    const rows: string[][] = []
    editor.state.doc.child(1).forEach((row) => {
      const cells: string[] = []
      row.forEach((cell) => cells.push(cell.attrs.gridGap ? '·' : cell.textContent))
      rows.push(cells)
    })
    return rows
  }
  const left = editorWithTable()
  const shifted = executeOps(left, [
    {
      op: 'deleteTableCells',
      target: { nodeType: 'table' },
      range: { row: 0, col: 0 },
      shift: 'left',
    },
  ])
  expect(shifted.ok, JSON.stringify(shifted)).toBe(true)
  expect(cellTexts(left)).toEqual([
    ['b', '·'],
    ['c', 'd'],
  ])
  left.destroy()
  const up = editorWithTable()
  expect(
    executeOps(up, [
      {
        op: 'deleteTableCells',
        target: { nodeType: 'table' },
        range: { row: 0, col: 1 },
        shift: 'up',
      },
    ]).ok,
  ).toBe(true)
  expect(cellTexts(up)).toEqual([
    ['a', 'd'],
    ['c', ''],
  ])
  expect(
    executeOps(up, [
      {
        op: 'deleteTableCells',
        target: { nodeType: 'table' },
        range: { row: 0, col: 0 },
        shift: 'down',
      },
    ]).ok,
  ).toBe(false)
  up.destroy()
})

it('setTableProperties refuses unknown values and an empty change', () => {
  const editor = editorWithTable()
  for (const wrong of [
    { align: 'middle' },
    { cellMargins: { inside: 10 } },
    { cellMargins: { left: -5 } },
    { allowRowBreak: 'no' },
    {},
  ])
    expect(
      executeOps(editor, [{ op: 'setTableProperties', target: { nodeType: 'table' }, ...wrong }])
        .ok,
      JSON.stringify(wrong),
    ).toBe(false)
  editor.destroy()
})
