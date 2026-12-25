// SPDX-License-Identifier: Apache-2.0
// What the cells of a table hold stays in the file when their row or table is written again
// (docs-source-roundtrip.md, Writer hygiene).
import { deleteColumn, mergeCells, CellSelection, deleteCellSelection } from '@tiptap/pm/tables'
import {
  deleteCells,
  splitCellsInto,
  insertRowsOrColumns,
  splitTableAtSelection,
} from '@gladoffice/docs-core/editor/table-ops'
import { expect, it } from 'vitest'
import { buildDocx, TINY_PNG_BASE64 } from '../../../packages/docx-engine/tests/helpers/build-docx'
import {
  box,
  CHART,
  control,
  edit,
  inLine,
  inner,
  NEIGHBOUR,
  open,
  p,
  PICTURE,
  run,
  table,
} from './helpers/cell-file'

const HELD =
  p(
    '<w:bookmarkStart w:id="3" w:name="bm"/>' +
      run('Words') +
      '<w:bookmarkEnd w:id="3"/>' +
      box('Boxed'),
  ) +
  p(CHART(inLine)) +
  control(p(run('Held')))
const DROP = { dropCap: '{"type":"drop","lines":3}' }
/** a table of HELD, a cell to edit and one more */
const held = async (cell = p(run('Edited'))) =>
  edit(await buildDocx({ bodyXml: table(HELD, cell, NEIGHBOUR) + p(run('End')), withImage: true }))
type File = Awaited<ReturnType<typeof held>>
const caret = ({ editor }: File, text: string) => {
  let at = 0
  editor.state.doc.descendants((node, pos) => void (!at && node.text === text && (at = pos)))
  editor.commands.setTextSelection(at)
  return at
}
const setBlock = (file: File, text: string, attrs: object) => {
  const { editor } = file
  const at = caret(file, text) - 1
  const node = editor.state.doc.nodeAt(at)!
  editor.view.dispatch(editor.state.tr.setNodeMarkup(at, undefined, { ...node.attrs, ...attrs }))
}
const holds = async ({ save }: File) => {
  const { xml } = await save()
  expect(xml).toContain(HELD)
  return xml
}

it('a cell that must be generated leaves the other cells of its row as read', async () => {
  const file = await held()
  setBlock(file, 'Edited', DROP)
  const xml = await holds(file)
  expect(xml).toContain('w:dropCap="drop"')
  expect(xml).toContain(NEIGHBOUR)
})

it.each(['left', 'right'] as const)(
  'a column added on the %s keeps what the cells hold, and an edit beside it',
  async (side) => {
    const file = await held()
    const at = caret(file, 'Edited')
    file.editor.view.dispatch(file.editor.state.tr.insertText('Now ', at))
    caret(file, side === 'left' ? 'Words' : 'Now Edited')
    insertRowsOrColumns(1, side, 900)(file.editor.state, file.editor.view.dispatch)
    const xml = await holds(file)
    expect(xml).toContain('Now Edited')
    expect(xml).toContain(NEIGHBOUR)
    expect(xml.match(/<w:tc>/g)).toHaveLength(4)
  },
)

it('a column deleted, a cell filled and a row made higher keep what the other cells hold', async () => {
  const file = await held()
  caret(file, 'Edited')
  deleteColumn(file.editor.state, file.editor.view.dispatch)
  setBlock(file, 'Other', { align: 'center' })
  const { state, view } = file.editor
  view.dispatch(
    state.tr.setNodeMarkup(1, undefined, {
      ...state.doc.nodeAt(1)!.attrs,
      heightTwips: 900,
      heightRule: 'atLeast',
    }),
  )
  const cell = file.at('docTableCell')[0]!
  view.dispatch(view.state.tr.setNodeAttribute(cell, 'fill', 'FF0000'))
  const xml = await holds(file)
  expect(xml).toContain('w:fill="FF0000"')
  expect(xml).toContain('Beside')
  expect(xml).not.toContain('Edited')
})

it('a cell split in two keeps its content in the first', async () => {
  const file = await held()
  caret(file, 'Words')
  splitCellsInto(2, 2, false)(file.editor.state, file.editor.view.dispatch)
  expect((await holds(file)).split('Boxed')).toHaveLength(2)
})

it('the rows a table is split into keep what their cells hold', async () => {
  const two = table(p(run('One')), p(run('Two'))).replace(
    '</w:tr></w:tbl>',
    `</w:tr><w:tr><w:tc>${HELD}</w:tc><w:tc>${NEIGHBOUR}</w:tc></w:tr></w:tbl>`,
  )
  const file = await edit(await buildDocx({ bodyXml: two + p(run('End')) }))
  caret(file, 'Words')
  splitTableAtSelection()(file.editor.state, file.editor.view.dispatch)
  expect(await holds(file)).toContain(NEIGHBOUR)
})

it('two cells merged keep the words of both and what the first holds', async () => {
  const file = await held(p(run('One')) + p(run('Two')) + p(run('Three')) + p(run('Four')))
  const [first, second] = file.at('docTableCell')
  const { state, view } = file.editor
  view.dispatch(state.tr.setSelection(CellSelection.create(state.doc, first!, second!)))
  mergeCells(view.state, view.dispatch)
  const { xml } = await file.save()
  expect(
    xml
      .slice(0, xml.indexOf('Other'))
      .match(/<w:t[ >][^<]+/g)!
      .map((t) => t.replace(/.*>/, '')),
  ).toEqual(['Words', 'Boxed', 'Held', 'One', 'Two', 'Three', 'Four'])
  expect(xml).toContain('<c:chart')
})

it('a merge that would lose the control of the other cell refuses the save', async () => {
  const file = await held(control(p(run('Bound'))))
  const [first, second] = file.at('docTableCell')
  const { state, view } = file.editor
  view.dispatch(state.tr.setSelection(CellSelection.create(state.doc, first!, second!)))
  mergeCells(view.state, view.dispatch)
  await expect(file.save()).rejects.toThrow()
})

it('a cleared cell keeps what the page does not show, and nothing that was on it', async () => {
  const file = await open(p(run('Words') + box('Boxed')) + p(CHART(inLine)) + p(run('More')))
  const [cell] = file.at('docTableCell')
  const { state, view } = file.editor
  view.dispatch(state.tr.setSelection(CellSelection.create(state.doc, cell!)))
  deleteCellSelection(view.state, view.dispatch)
  const { cell: saved } = await file.save()
  expect(saved).not.toMatch(/Words|Boxed|More/)
  expect(saved).toContain('<c:chart')
})

it('a picture put into a cell keeps what that cell and the others hold', async () => {
  const cell = p(run('Edited') + box('Second'))
  const file = await held(cell)
  const { schema, state, view } = file.editor
  const picture = schema.nodes.docInlineImage!.create({
    dataUrl: `data:image/png;base64,${TINY_PNG_BASE64}`,
    widthPx: 20,
    heightPx: 10,
  })
  view.dispatch(state.tr.insert(caret(file, 'Edited') + 'Edited'.length, picture))
  const { xml, files } = await file.save()
  expect(xml).toContain(HELD)
  expect(xml).toContain(box('Second'))
  // after the box, which hangs on the same line
  expect(xml).toMatch(/Second(?:(?!<\/w:tc>).)*<w:drawing><wp:inline[^>]*><wp:extent cx="190500"/)
  expect(xml).not.toMatch(/glad:|aidocs/)
  expect(files.filter((name) => name.startsWith('word/media/'))).toHaveLength(2)
  // a second in a new row, the table written again
  file.addRow()
  view.dispatch(view.state.tr.insert(file.at('docParagraph').at(-2)! + 1, picture))
  const two = (await file.save()).xml
  expect(two).toContain(HELD)
  expect(two.match(/<wp:inline distT/g)).toHaveLength(2)
  expect(two).not.toMatch(/glad:|aidocs/)
})

it('a picture put into a table in a control keeps the control', async () => {
  const file = await edit(
    await buildDocx({ bodyXml: control(table(p(run('In')))) + p(run('End')) }),
  )
  const { schema, state, view } = file.editor
  const dataUrl = `data:image/png;base64,${TINY_PNG_BASE64}`
  const picture = schema.nodes.docInlineImage!.create({ dataUrl, widthPx: 20, heightPx: 10 })
  view.dispatch(state.tr.insert(caret(file, 'In'), picture))
  const inControl = /<w:sdtContent><w:tbl>.*<wp:inline.*<\/w:tbl><\/w:sdtContent>/s
  expect((await file.save()).xml).toMatch(inControl)
  file.addRow()
  expect((await file.save()).xml).toMatch(inControl)
})

it('a picture deleted after a chart is the one that goes, in a row kept or written again', async () => {
  const cell = p(run('Words') + CHART(inLine) + PICTURE)
  for (const isRewritten of [false, true]) {
    const file = await held(cell)
    file.drop(file.at('docInlineImage')[0]!)
    caret(file, 'Words')
    if (isRewritten)
      insertRowsOrColumns(1, 'right', 900)(file.editor.state, file.editor.view.dispatch)
    expect(await holds(file)).toContain(`${p(run('Words') + CHART(inLine))}</w:tc>`)
  }
})

const START = '<w:bookmarkStart w:id="7" w:name="over"/>'
const END = '<w:bookmarkEnd w:id="7"/>'
const row = (first: string) => `<w:tr><w:tc>${p(first)}</w:tc><w:tc>${p()}</w:tc></w:tr>`
const rows = (...parts: string[]) =>
  `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="900"/><w:gridCol w:w="900"/></w:tblGrid>${parts.join('')}</w:tbl>`
it.each([
  ['ends', rows(row(START + run('One')) + END, row(run('Two')))],
  ['starts', rows(row(run('One')) + START, row(run('Two') + END))],
  [
    'ends after a cell',
    rows(row(START + run('One')).replace('</w:tc>', `</w:tc>${END}`), row(run('Two'))),
  ],
])('a bookmark that %s between rows keeps its place or goes whole', async (_, table) => {
  for (const [way, words] of [
    ['right', 'One'],
    ['above', 'One'],
    ['below', 'One'],
    ['column', 'One'],
  ] as const) {
    const file = await edit(await buildDocx({ bodyXml: table + p(run('End')) }))
    caret(file, words)
    const command = way === 'column' ? deleteColumn : insertRowsOrColumns(1, way, 900)
    command(file.editor.state, file.editor.view.dispatch)
    const { xml } = await file.save()
    const over = /<w:bookmarkStart[^>]*>(.*)<w:bookmarkEnd/s.exec(xml)?.[1]
    if (way === 'column') expect(xml.match(/<w:bookmark/g)?.length ?? 0).not.toBe(1)
    else expect(over).toContain(table.includes('</w:tr>' + START) ? 'Two' : 'One')
  }
})

it('a deleted paragraph that starts a bookmark takes its end in a later one along', async () => {
  const file = await held(p(START + run('First')) + p(END + run('Second')))
  const at = caret(file, 'First') - 1
  file.editor.view.dispatch(file.editor.state.tr.delete(at, at + 'First'.length + 2))
  const xml = await holds(file)
  const [start, end] = [xml.indexOf(START), xml.indexOf(END)]
  expect(end < 0 ? start : Math.sign(end - start)).toBe(end < 0 ? -1 : 1)
})

it('an empty cell made of another one does not bring back what was deleted with that', async () => {
  const chart = (text: string) => p(run(text) + CHART(inLine))
  const columns = await edit(await buildDocx({ bodyXml: table(chart('One'), p()) + p(run('End')) }))
  caret(columns, 'One')
  splitCellsInto(1, 2, false)(columns.editor.state, columns.editor.view.dispatch)
  caret(columns, 'One')
  deleteColumn(columns.editor.state, columns.editor.view.dispatch)
  expect((await columns.save()).xml).not.toContain('c:chart')

  const up = await edit(
    await buildDocx({ bodyXml: rows(row(run('One')), row(run('Two') + CHART(inLine))) + p() }),
  )
  caret(up, 'Two')
  deleteCells('shiftUp')(up.editor.state, up.editor.view.dispatch)
  expect((await up.save()).xml).not.toContain('c:chart')
})

it('Delete Cells, shift up, moves the text boxes with their text', async () => {
  const cells = ['One', 'Two', 'Three'].map((text) => run(text) + box(`${text} boxed`))
  const file = await edit(await buildDocx({ bodyXml: rows(...cells.map(row)) + p() }))
  caret(file, 'One')
  deleteCells('shiftUp')(file.editor.state, file.editor.view.dispatch)
  const { xml } = await file.save()
  expect(xml).not.toContain('One')
  for (const cell of cells.slice(1)) expect(xml).toContain(`<w:tc>${p(cell)}</w:tc>`.slice(6))
})

it('typing beside a nested table keeps it and the text boxes of the cell', async () => {
  const cell = p(run('Words') + box('Boxed')) + inner('Inner') + p(run('After')) + p(CHART(inLine))
  const file = await open(cell)
  const at = caret(file, 'After')
  file.editor.view.dispatch(file.editor.state.tr.insertText('X', at + 'After'.length))
  expect((await file.save()).cell).toContain(`<w:tc>${cell.replace('After', 'AfterX')}</w:tc>`)
})

it('Enter and a deleted paragraph beside a nested table keep the order', async () => {
  const file = await open(p(run('Before') + box('Boxed')) + inner('Inner') + p(run('After')))
  caret(file, 'After')
  file.editor.commands.setTextSelection(caret(file, 'After') + 2)
  file.editor.commands.splitBlock()
  const words = async () =>
    (await file.save()).cell.match(/<w:t[ >][^<]+/g)!.map((t) => t.replace(/.*>/, ''))
  expect(await words()).toEqual(['Before', 'Boxed', 'Inner', 'Af', 'ter'])
  const from = file.at('docNestedTable')[0]! + 1
  file.editor.view.dispatch(file.editor.state.tr.delete(from, from + 'After'.length + 4))
  expect(await words()).toEqual(['Before', 'Boxed', 'Inner'])
  expect((await file.save()).cell).toMatch(/<\/w:tbl><w:p[^>]*\/><\/w:tc>$/)
})

it('a paragraph put between a nested table and the text after it stays there', async () => {
  const cell = p(run('Before') + PICTURE) + inner('Inner') + p(run('After'))
  const file = await edit(await buildDocx({ bodyXml: table(cell), withImage: true }))
  const { schema, state, view } = file.editor
  const line = schema.nodes.docParagraph!.create(null, schema.text('New'))
  view.dispatch(state.tr.insert(file.at('docNestedTable')[0]! + 1, line))
  const { xml } = await file.save()
  expect(xml.replace(/<wp:pos[^/]*\/wp:posOffset>|<[^>]+>|\s/g, '')).toBe('BeforeInnerNewAfter')
  expect(xml).toContain('<w:drawing')
})
