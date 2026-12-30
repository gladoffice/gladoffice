// SPDX-License-Identifier: Apache-2.0
import { loadMoreOps } from '@gladoffice/docs-core/ai/more-op-catalog'
// What the cells of a table hold stays in the file when their row or table is written again
// (docs-source-roundtrip.md, Writer hygiene).
import { parseDocx } from '@gladoffice/docx-engine'
import type { Command } from '@tiptap/pm/state'
import {
  addRowBefore,
  deleteColumn,
  deleteRow,
  CellSelection,
  deleteCellSelection,
} from '@tiptap/pm/tables'
import { mergeCells } from '@gladoffice/docs-core/editor/merged-cells'
import {
  deleteCells,
  splitCellsInto,
  insertRowsOrColumns,
  splitTableAtSelection,
} from '@gladoffice/docs-core/editor/table-ops'
import { insertTableAt } from '../src/renderer/insert-actions'
import { executeOps } from '@gladoffice/docs-core/ai/ops'
import { freshDragCopy, noteDrop } from '@gladoffice/docs-core/editor/drag-copy'
import { NodeSelection } from '@tiptap/pm/state'
import { describe, expect, it, vi } from 'vitest'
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

it('a drop cap and a new nested table leave all the cell holds', async () => {
  const file = await held()
  setBlock(file, 'Words', DROP)
  expect((await file.save()).xml).toContain(
    HELD.replace(
      '<w:p>',
      '<w:p><w:pPr><w:framePr w:dropCap="drop" w:lines="3" w:wrap="around" w:vAnchor="text" w:hAnchor="text"/></w:pPr>',
    ),
  )
  setBlock(file, 'Words', { dropCap: null })
  caret(file, 'Words')
  insertTableAt(file.editor, 1, 2)
  const xml = await holds(file)
  expect(xml.split(HELD)[1]).toMatch(/^<w:tbl>.*?<\/w:tbl><w:p><\/w:p><\/w:tc>/)
  expect(xml).toContain(NEIGHBOUR)
  // between the paragraphs, beside a table the cell had
  const cell = p(run('Before') + box('Boxed')) + inner('Inner') + p(run('After'))
  const both = await edit(await buildDocx({ bodyXml: table(cell) }))
  const { state, view } = both.editor
  const at = both.at('docNestedTable')[0]!
  const [model, place] = [{ rows: [[{ paras: ['New'] }]] }, null]
  const node = state.schema.nodes.docNestedTable!.create({ model, place })
  view.dispatch(state.tr.insert(at + 1, node).insert(at, node))
  const words = (await both.save()).xml.match(/<w:t[ >][^<]+/g)!.map((t) => t.replace(/.*>/, ''))
  expect(words).toEqual(['Before', 'Boxed', 'New', 'Inner', 'New', 'After'])
})

it('a cell that must be generated leaves the other cells of its row as read', async () => {
  const file = await held()
  setBlock(file, 'Edited', { textDirection: 'tbRl' })
  const xml = await holds(file)
  expect(xml).toContain('<w:textDirection w:val="tbRl"/>')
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

/** Merge Cells over the cells from one to another */
const mergeOver = ({ editor, at }: File, from: number, to: number) => {
  const cells = at('docTableCell')
  const { state, view } = editor
  view.dispatch(state.tr.setSelection(CellSelection.create(state.doc, cells[from]!, cells[to]!)))
  mergeCells(view.state, view.dispatch)
}

it('deleting a column below two vertical merges leaves one column after reopening', async () => {
  const top = '<w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p/></w:tc>'
  const next = '<w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc>'
  const bodyXml = table(p(run('Keep')), p(run('Delete'))).replace(
    '<w:tr>',
    `<w:tr>${top.repeat(2)}</w:tr><w:tr>${next.repeat(2)}</w:tr><w:tr>`,
  )
  const file = await edit(await buildDocx({ bodyXml }))
  caret(file, 'Delete')
  deleteColumn(file.editor.state, file.editor.view.dispatch)
  const { bytes, xml } = await file.save()
  expect(xml.match(/<w:tc>/g)).toHaveLength(3)
  const reopened = await edit(bytes)
  expect(reopened.at('docTableCell')).toHaveLength(2)
  reopened.editor.destroy()
  file.editor.destroy()
})

it('merging the first two full rows leaves two columns after reopening', async () => {
  const row = (a: string, b: string) =>
    `<w:tr><w:tc>${p(run(a))}</w:tc><w:tc>${p(run(b))}</w:tc></w:tr>`
  const bodyXml =
    '<w:tbl><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>' +
    row('A', 'B') +
    row('C', 'D') +
    row('E', 'F') +
    '</w:tbl>'
  const file = await edit(await buildDocx({ bodyXml }))
  mergeOver(file, 0, 3)
  const { bytes, xml } = await file.save()
  expect(xml.match(/<w:gridCol\b/g)).toHaveLength(2)
  const reopened = await edit(bytes)
  expect(reopened.at('docTableCell')).toHaveLength(3)
  expect(reopened.editor.state.doc.textContent).toBe('ABCDEF')
  reopened.editor.destroy()
  file.editor.destroy()
})

it('cells merged keep all they hold: text boxes, charts, bookmarks, controls, nested tables', async () => {
  const second =
    p('<w:bookmarkStart w:id="4" w:name="two"/>' + run('Two') + '<w:bookmarkEnd w:id="4"/>') +
    inner('Inner') +
    control(p(run('Bound') + CHART(inLine))) +
    p(run('Last') + box('Second'))
  const file = await held(second)
  mergeOver(file, 0, 1)
  expect((await file.save()).xml).toContain(HELD + second + '</w:tc>')
  // a merged cell merged again, and an edit in it
  mergeOver(file, 0, 1)
  const at = caret(file, 'Bound')
  file.editor.view.dispatch(file.editor.state.tr.insertText('X', at + 'Bound'.length))
  const all = HELD + second.replace('Bound', 'BoundX') + NEIGHBOUR
  expect((await file.save()).xml).toContain(all + '</w:tc>')
  file.editor.commands.undo()
  file.editor.commands.undo()
  file.editor.commands.undo()
  const { xml } = await file.save()
  expect(xml).toContain(`${HELD}</w:tc><w:tc>${second}</w:tc><w:tc>${NEIGHBOUR}</w:tc>`)
})

it('an empty cell merged into another, or the other way round, keeps its chart', async () => {
  const chart = p(CHART(inLine))
  for (const cells of [
    [chart, p(run('Words'))],
    [p(run('Words')), chart],
  ]) {
    const file = await edit(await buildDocx({ bodyXml: table(...cells, NEIGHBOUR) + p() }))
    mergeOver(file, 0, 1)
    const { xml } = await file.save()
    expect(xml.match(/<c:chart/g)).toHaveLength(1)
    expect(xml).toContain('Words')
    // one paragraph, as in Word, and the cell beside it
    expect(xml.slice(0, xml.indexOf('Other')).match(/<w:p>/g)).toHaveLength(2)
  }
})

it('the assistant merges cells with all they hold', async () => {
  const second = p(run('Two') + CHART(inLine)) + control(p(run('Bound') + box('Second')))
  const file = await held(second)
  const range = { row: 0, col: 0, colEnd: 1 }
  const done = executeOps(file.editor, [
    { op: 'mergeTableCells', target: { blockIndexes: [0] }, range },
  ])
  expect(done.error ?? '').toBe('')
  expect((await file.save()).xml).toContain(HELD + second + '</w:tc>')
})

it('a paragraph dropped into another cell takes nothing of that cell, and a merge after it', async () => {
  const file = await held(p(run('Moved')) + p(run('Stays') + box('Second')))
  const { view } = file.editor
  view.setProps({ handleDOMEvents: { drop: noteDrop }, transformPasted: freshDragCopy })
  const at = caret(file, 'Moved') - 1
  view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, at)))
  const picked = view.state.selection as NodeSelection
  vi.spyOn(view, 'posAtCoords').mockReturnValue({ pos: caret(file, 'Held') - 1, inside: -1 })
  view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, at)))
  view.dragging = { slice: picked.content(), move: true, node: picked } as typeof view.dragging
  const drop = new Event('drop', { bubbles: true, cancelable: true })
  Object.assign(drop, { dataTransfer: {}, clientX: 0, clientY: 0 })
  view.dom.dispatchEvent(drop)
  const left = p(run('Stays') + box('Second'))
  const words = (xml: string) =>
    xml
      .replace(/<w:drawing>.*?<\/w:drawing>|<[^>]+>/gs, ' ')
      .split(/\s+/)
      .join(' ')
  const { xml } = await file.save()
  expect(words(xml)).toContain('Words Moved Held Stays Other')
  expect(xml).toContain(control(p(run('Held'))))
  expect(xml).toContain(`<w:tc>${left}</w:tc>`)
  mergeOver(file, 0, 1)
  expect((await file.save()).xml).toContain(`${control(p(run('Held')))}${left}</w:tc>`)
})

const CONTROL = (id: number, content: string) => control(content).replace('"5"', `"${id}"`)
const ROW = (...cells: string[]) => `<w:tr>${cells.join('')}</w:tr>`
const CELL = (text: string) => `<w:tc>${p(run(text))}</w:tc>`

const reopened = async (file: File) =>
  (await parseDocx((await file.save()).bytes)).blocks[0]!.originalXml!

it('a control follows its cell up a row', async () => {
  const bodyXml = rows(ROW(CELL('One'), CELL('Two')), ROW(control(CELL('Three')), CELL('Four')))
  const file = await edit(await buildDocx({ bodyXml }))
  caret(file, 'One')
  deleteCells('shiftUp')(file.editor.state, file.editor.view.dispatch)
  expect(await reopened(file)).toMatch(/<w:sdtContent><w:tc>.*Three.*<\/w:tc><\/w:sdtContent>.*Two/)
})

it('merging two controlled cells keeps both controls', async () => {
  const bodyXml = rows(ROW(CONTROL(1, CELL('One')), CONTROL(2, CELL('Two'))))
  const file = await edit(await buildDocx({ bodyXml }))
  mergeOver(file, 0, 1)
  expect(await reopened(file)).toMatch(/w:id w:val="1".*w:id w:val="2".*One.*Two/)
})

it('a row of vertical continuations keeps its row control', async () => {
  const start = '<w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr>'
  const down = '<w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc>'
  const bodyXml = rows(
    ROW(CELL('One'), CELL('Two')).replaceAll('<w:tc>', start),
    control(ROW(down, down)),
  )
  const file = await edit(await buildDocx({ bodyXml }))
  caret(file, 'One')
  insertRowsOrColumns(1, 'right', 900)(file.editor.state, file.editor.view.dispatch)
  expect(await reopened(file)).toContain('<w:sdtContent><w:tr>')
})

it('a cell after a horizontal merge keeps its control', async () => {
  const pair = '<w:tcPr><w:hMerge w:val="restart"/></w:tcPr>' + p(run('One'))
  const bodyXml = table(pair, '<w:tcPr><w:hMerge/></w:tcPr>' + p(), p(run('Three'))).replace(
    CELL('Three'),
    control(CELL('Three')),
  )
  const file = await edit(await buildDocx({ bodyXml }))
  caret(file, 'One')
  insertRowsOrColumns(1, 'left', 900)(file.editor.state, file.editor.view.dispatch)
  const xml = await reopened(file)
  expect(xml).not.toContain('w:hMerge')
  expect(xml).toMatch(/<w:sdtContent><w:tc>.*Three.*<\/w:tc><\/w:sdtContent>/)
})

it('adding a column keeps custom XML around rows and cells', async () => {
  const wrap = (name: string, xml: string) =>
    `<w:customXml w:element="${name}"><w:customXmlPr/>${xml}</w:customXml>`
  const body = (middle = '') => wrap('row', ROW(CELL('One'), middle, wrap('cell', CELL('Two'))))
  const file = await edit(await buildDocx({ bodyXml: rows(body()) }))
  caret(file, 'One')
  insertRowsOrColumns(1, 'right', 900)(file.editor.state, file.editor.view.dispatch)
  const { xml } = await file.save()
  expect(xml.replace(/<w:tcPr>.*?<\/w:tcPr>/g, '')).toContain(body(`<w:tc>${p()}</w:tc>`))
})

it('the controls around rows and around cells stay when the table is written again', async () => {
  const body =
    ROW(CELL('Head'), CELL('Top')) +
    CONTROL(
      1,
      CONTROL(2, ROW(CELL('One'), CONTROL(3, CELL('Two')))) +
        CONTROL(4, ROW(CELL('Three'), CELL('Four'))),
    ) +
    ROW(CELL('Foot'), CELL('Low'))
  /** the words of the saved file, a control as its number and brackets */
  const after = async (words: string, ...commands: Command[]) => {
    const file = await edit(await buildDocx({ bodyXml: rows(body) + p(run('End')) }))
    caret(file, words)
    for (const command of commands) command(file.editor.state, file.editor.view.dispatch)
    const { xml } = await file.save()
    return xml
      .slice(xml.indexOf('<w:body>'))
      .replace(/<w:id w:val="(\d)"\/>/g, '$1(')
      .replace(/<\/w:sdt>/g, ')')
      .replace(/<\/w:tr>/g, '/')
      .replace(/<\/w:t[ch]>/g, ' ')
      .replace(/<[^>]+>/g, '')
      .replace('End', '')
  }
  const right = insertRowsOrColumns(1, 'right', 900)
  expect(await after('Head', right)).toBe(
    'Head  Top /1(2(One  3(Two )/)4(Three  Four /))Foot  Low /',
  )
  expect(await after('Two', deleteColumn)).toBe('Head /1(2(One /)4(Three /))Foot /')
  expect(await after('One', insertRowsOrColumns(1, 'below', 900))).toBe(
    'Head Top /1(2(One 3(Two )/)  /4(Three Four /))Foot Low /',
  )
  expect(await after('One', deleteRow)).toBe('Head Top /1(4(Three Four /))Foot Low /')
  expect(await after('Three', splitTableAtSelection())).toMatch(
    /^Head Top \/1\(2\(One 3\(Two \)\/\)\).*4\(Three Four \/\)Foot Low \/$/s,
  )
})

describe('a table whose rows are written again', () => {
  const again = async (bodyXml: string, act: Command = addRowBefore) => {
    const file = await edit(await buildDocx({ bodyXml: bodyXml + p(run('End')) }))
    caret(file, 'Here')
    act(file.editor.state, file.editor.view.dispatch)
    return (await file.save()).xml.replace(/.*<w:body>/s, '')
  }
  const twice = async (bodyXml: string) => {
    const first = await again(bodyXml)
    return [first, await again(first.replace(/<w:p[^>]*><w:r><w:t>End.*/s, ''))]
  }
  const count = (xml: string, tag: string) => xml.split(tag).length - 1

  it('saves with a row of only merged-down cells', async () => {
    const down = (merge: string, text = '') =>
      `<w:tc><w:tcPr><w:vMerge${merge}/></w:tcPr>${p(text && run(text))}</w:tc>`
    const start = ' w:val="restart"'
    const body = rows(
      ROW(CELL('Here'), CELL('Top')) +
        ROW(down(start, 'A'), down(start, 'B')) +
        ROW(down(''), down('')),
    )
    for (const act of [addRowBefore, insertRowsOrColumns(1, 'right', 900), deleteRow])
      expect(await again(body, act)).toContain('<w:vMerge/>')
  })

  it('has the control around the whole table once, after every session', async () => {
    const own = CONTROL(2, ROW(CELL('Here'), CELL('Two')))
    for (const [xml, n] of [
      [control(rows(ROW(CELL('Here'), CELL('Two')))), 1],
      [control(rows(own + ROW(CELL('Three'), CELL('Four')))), 2],
      [control(p(run('Before')) + rows(own)), 2],
      [control(rows(own) + p(run('After'))), 2],
      [control(rows(own)) + rows(ROW(CELL('Next'))), 2],
    ] as const)
      for (const saved of await twice(xml)) {
        expect([count(saved, '<w:sdt>'), count(saved, '</w:sdt>')], xml).toEqual([n, n])
        expect(count(saved, '<w:id w:val="5"/>')).toBe(1)
      }
  })

  it('takes a control without content for none of its rows', async () => {
    const empty = (content: string) =>
      `<w:sdt><w:sdtPr><w:id w:val="8"/></w:sdtPr>${content}</w:sdt>`
    for (const content of ['<w:sdtContent/>', '<w:sdtContent></w:sdtContent>', '']) {
      const xml = await again(
        rows(empty(content) + CONTROL(2, ROW(CELL('Here'))) + ROW(CELL('Low'))),
      )
      expect(xml).toMatch(/w:val="2".*Here.*<\/w:tr><\/w:sdtContent><\/w:sdt>.*Low/s)
      expect([count(xml, 'Here'), count(xml, '<w:sdt>'), count(xml, '</w:sdt>')]).toEqual([1, 1, 1])
    }
  })
})

it('a text box deleted from a merged cell is the one that goes', async () => {
  const file = await held(p(run('Two') + box('Second')) + p(run('Three') + box('Third')))
  mergeOver(file, 0, 1)
  file.drop(file.at('docCellBoxes')[1]!)
  const { xml } = await file.save()
  expect(xml).toContain(
    `${HELD}${p(run('Two') + '<w:r></w:r>')}${p(run('Three') + box('Third'))}</w:tc>`,
  )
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

function dragPastTable(file: File) {
  const from = caret(file, 'Moved') - 1
  const { state, view } = file.editor
  const node = state.doc.nodeAt(from)!
  const to = file.at('docNestedTable')[0]! + 1
  view.dispatch(state.tr.insert(to, node).delete(from, from + node.nodeSize))
}

it.each([
  ['one more before it', p(run('Lead')), 'LeadInnerMovedBoxedAfter'],
  ['none before it', '', 'InnerMovedBoxedAfter'],
])('a paragraph dragged behind a nested table is saved there, with %s', async (_, lead, words) => {
  const cell = lead + p(run('Moved') + box('Boxed')) + inner('Inner') + p(run('After'))
  const file = await edit(await buildDocx({ bodyXml: table(cell) }))
  dragPastTable(file)
  expect(file.editor.getText()).toContain('Moved')
  const { xml } = await file.save()
  expect(xml.replace(/<wp:pos[^/]*\/wp:posOffset>|<[^>]+>|\s/g, '')).toBe(words)
})

it('dragging a paragraph past a nested table keeps the control around the table alone', async () => {
  const moved = p(run('Moved'))
  const held = control(inner('Inner'))
  const approval = control('').replace('val="5"', 'val="6"')
  const after = approval + p(run('After'))
  const file = await edit(await buildDocx({ bodyXml: table(moved + held + after) }))
  dragPastTable(file)
  expect((await file.save()).xml).toContain(held + moved + after)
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

const mergedRows = async () => {
  const bodyXml =
    '<w:tbl><w:tblGrid><w:gridCol w:w="1800"/><w:gridCol w:w="1800"/></w:tblGrid>' +
    ['', '<w:vMerge w:val="restart"/>', '<w:vMerge/>']
      .map(
        (merge, i) =>
          `<w:tr><w:tc><w:tcPr>${merge}</w:tcPr>${p(i === 1 ? run('Group') : '')}</w:tc><w:tc>${p(run('Record' + i))}</w:tc></w:tr>`,
      )
      .join('') +
    '</w:tbl>'
  return edit(await buildDocx({ bodyXml }))
}

it('splitTable cuts a first-column merge at the requested row before the next write', async () => {
  const f = await mergedRows()
  const result = executeOps(f.editor, [
    { op: 'splitTable', target: { blockIndexes: [0] }, row: 2 },
    { op: 'setTableCell', target: { blockIndexes: [2] }, row: 0, col: 1, text: 'Language' },
  ])
  expect(result.ok, result.error).toBe(true)
  const { xml } = await f.save()
  const [upper, lower] = xml.split('</w:tbl>')
  expect(upper).toContain('Record1')
  expect(upper).toContain('Group')
  expect(lower).toContain('Language')
  expect(lower).not.toContain('Group')
  expect(xml).not.toContain('Record2')
  expect(xml).not.toContain('<w:vMerge')
  f.editor.destroy()
})

it('row height, headers and cell formatting stay within the requested grid range', async () => {
  await loadMoreOps()
  const f = await mergedRows()
  const target = { blockIndexes: [0] }
  const result = executeOps(f.editor, [
    { op: 'setTableRowHeight', target, rows: { from: 2, to: 2 }, height: 600 },
    { op: 'setTableLayout', target, repeatHeaderRows: 3 },
    { op: 'setTableLayout', target, repeatHeaderRows: 2 },
    {
      op: 'setTableCellFormat',
      target,
      range: { row: 2, col: 0, colEnd: 1 },
      textDirection: 'btLr',
    },
  ])
  expect(result.ok, result.error).toBe(true)
  const rows = (await f.save()).xml.split('</w:tr>')
  expect(rows[1]).not.toContain('trHeight')
  expect(rows[1]).toContain('tblHeader')
  expect(rows[1]!.split('</w:tc>')[1]).not.toContain('btLr')
  expect(rows[2]).toContain('trHeight')
  expect(rows[2]).toContain('btLr')
  expect(rows[2]).not.toContain('<w:tblHeader/>')
  f.editor.destroy()
})

it('distributeColumns leaves a column outside the range alone across a merge', async () => {
  const bodyXml =
    '<w:tbl><w:tblGrid><w:gridCol w:w="1800"/><w:gridCol w:w="900"/><w:gridCol w:w="1500"/></w:tblGrid>' +
    '<w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p/></w:tc><w:tc><w:p/></w:tc></w:tr></w:tbl>'
  const f = await edit(await buildDocx({ bodyXml }))
  const target = { blockIndexes: [0] }
  const result = executeOps(f.editor, [
    { op: 'setTableLayout', target, distributeColumns: true, columns: { from: 1, to: 2 } },
  ])
  expect(result.ok, result.error).toBe(true)
  const { xml } = await f.save()
  expect(xml).toContain('<w:gridCol w:w="1800"/><w:gridCol w:w="1200"/><w:gridCol w:w="1200"/>')
  f.editor.destroy()
})
