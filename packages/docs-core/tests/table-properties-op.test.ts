// SPDX-License-Identifier: Apache-2.0
// setTableProperties (docs/spec/docs-shared-agent.md, Editor commands as tools): Table
// Properties › Table alignment and Options (default cell margins) and Row › Allow row to
// break across pages, the attrs the dialog writes.
import { beforeAll, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/extensions'
import { executeOps } from '../src/ai/ops'
import { loadMoreOps } from '../src/ai/more-op-catalog'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '../src/editor/convert'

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

it('setTableProperties reverses the columns of a table in the file and turns them back', async () => {
  const cell = (text: string) => `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`
  // a pending change of the widths stays with the table
  const widths =
    '<w:tblGridChange w:id="1"><w:tblGrid><w:gridCol w:w="2500"/><w:gridCol w:w="1500"/></w:tblGrid></w:tblGridChange>'
  let bytes = await buildDocx({
    bodyXml:
      '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/></w:tblPr>' +
      `<w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/>${widths}</w:tblGrid><w:tr>${cell('a')}${cell('b')}</w:tr></w:tbl><w:p/>`,
  })
  for (const rightToLeft of [true, false]) {
    const doc = await parseDocx(bytes)
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: blocksToPmDoc(doc.blocks),
    })
    const done = executeOps(editor, [
      { op: 'setTableProperties', target: { nodeType: 'table' }, rightToLeft },
    ])
    expect(done.ok, JSON.stringify(done)).toBe(true)
    const { saveBlocks } = pmDocToSavePlan(editor.getJSON() as PmNode, doc.blocks)
    editor.destroy()
    bytes = await saveDocx(doc, saveBlocks)
    const again = await parseDocx(bytes)
    const table = again.blocks.find((block) => block.table)!.table!
    expect(!!table.bidiVisual).toBe(rightToLeft)
    expect(table.rows[0]!.map(({ paras }) => paras)).toEqual([['a'], ['b']])
    expect(table.tblStyleId).toBe('TableGrid')
    expect(again.blocks[0]!.originalXml).toContain(widths)
  }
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

it('merging across a leading grid gap keeps the text after reopening', async () => {
  const cell = (text: string) => `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`
  const parsed = await parseDocx(
    await buildDocx({
      bodyXml:
        '<w:tbl><w:tblGrid>' +
        '<w:gridCol w:w="2000"/>'.repeat(3) +
        '</w:tblGrid>' +
        '<w:tr><w:trPr><w:gridBefore w:val="1"/></w:trPr>' +
        cell('Plum') +
        cell('Pear') +
        '</w:tr>' +
        '<w:tr>' +
        cell('Red') +
        cell('Blue') +
        cell('Green') +
        '</w:tr></w:tbl>',
    }),
  )
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  try {
    const before = editor.state.doc
    expect(
      executeOps(editor, [
        {
          op: 'mergeTableCells',
          target: { nodeType: 'table' },
          range: { row: 0, col: 0, colEnd: 1 },
        },
      ]).ok,
    ).toBe(true)
    const { saveBlocks } = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    const reopened = await parseDocx(await saveDocx(parsed, saveBlocks))
    const doc = editor.schema.nodeFromJSON(blocksToPmDoc(reopened.blocks))
    const row = doc.child(0).child(0)
    expect(row.child(0).textContent).toBe('Plum')
    expect(row.child(0).attrs.colspan).toBe(2)
    expect(row.child(1).textContent).toBe('Pear')
    expect(doc.child(0).child(1).textContent).toBe('RedBlueGreen')
    editor.commands.undo()
    expect(editor.state.doc.eq(before)).toBe(true)
  } finally {
    editor.destroy()
  }
})
