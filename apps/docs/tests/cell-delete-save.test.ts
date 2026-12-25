// SPDX-License-Identifier: Apache-2.0
// What is deleted from a table cell is gone from the saved file (docs-source-roundtrip.md,
// Writer hygiene).
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { type TableModel } from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import {
  box,
  CHART,
  control,
  edit,
  floating,
  inLine,
  inner,
  NEIGHBOUR,
  open,
  p,
  PICTURE,
  run,
  table,
} from './helpers/cell-file'

for (const [name, cell, left] of [
  ['the only block', inner('Inner') + p(), p()],
  ['the last block', p(run('Before')) + inner('Inner') + p(), p(run('Before')) + p()],
  [
    'between text',
    p(run('Before')) + inner('Inner') + p(run('After')),
    p(run('Before')) + p(run('After')),
  ],
  ['alone in a content control', p() + control(inner('Inner')) + p(), p() + p()],
  ['with a content control in it', table(control(p(run('Inner')))) + p(), p()],
  ['the only one, without the paragraph Word asks for', inner('Inner'), '<w:p/>'],
] as const)
  it(`a deleted nested table is gone from the file, the rest of its cell as read: ${name}`, async () => {
    const { at, drop, save } = await open(cell)
    drop(at('docNestedTable')[0]!)
    expect((await save()).cell.endsWith(`<w:tc>${left}</w:tc>`)).toBe(true)
  })

it('of several nested tables the deleted one goes, and an edit in one that stays lands in it', async () => {
  for (const gone of [0, 1, 2]) {
    const { editor, at, drop, save } = await open(
      ['One', 'Two', 'Three'].map((text) => inner(text) + p()).join(''),
    )
    drop(at('docNestedTable')[gone]!)
    const last = at('docNestedTable')[1]!
    const { model } = editor.state.doc.nodeAt(last)!.attrs as { model: TableModel }
    const rows = [[{ ...model.rows[0]![0]!, paras: ['Typed'], richParas: undefined }]]
    editor.view.dispatch(editor.state.tr.setNodeAttribute(last, 'model', { ...model, rows }))
    const texts = [...(await save()).cell.matchAll(/<w:t[^>]*>([^<]+)/g)].map((m) => m[1])
    expect(texts).toEqual(
      [
        ['Two', 'Typed'],
        ['One', 'Typed'],
        ['One', 'Typed'],
      ][gone],
    )
  }
})

it('a nested table replaced by text over a selection leaves the text alone', async () => {
  const { editor, save } = await open(p(run('Before')) + inner('Inner') + p(run('After')))
  // from the end of Before to the start of After
  const from = 3 + 1 + 'Before'.length
  editor.view.dispatch(editor.state.tr.insertText('New', from, from + 1 + 1 + 1))
  const { cell } = await save()
  expect(cell).not.toContain('Inner')
  expect(cell.replace(/<[^>]+>/g, '')).toBe('BeforeNewAfter')
})

it('a deleted floating picture is gone from its cell, its file with it', async () => {
  const { at, drop, save } = await open(p(run('Before')) + p(PICTURE) + p())
  drop(at('docInlineImage')[0]!)
  const { cell, files } = await save()
  expect(cell).not.toContain('<w:drawing')
  expect(files.filter((file) => file.startsWith('word/media/'))).toEqual([])
})

const COMMENT = (id: number, content: string) =>
  `<w:commentRangeStart w:id="${id}"/>${content}<w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r>`

it('the comment of a paragraph taken out of a cell goes, one joined to another keeps it', async () => {
  const cell = p(run('First')) + p(COMMENT(1, run('Second'))) + p(COMMENT(2, run('Third')))
  const bodyXml = table(cell, NEIGHBOUR)
  const { editor, at, save } = await edit(await buildDocx({ bodyXml }))
  // the words, then Backspace; then Backspace at the start of the next one
  const [first, second] = at('docParagraph')
  const { tr } = editor.state
  tr.delete(second! + 1, second! + 1 + 'Second'.length).join(second!)
  editor.view.dispatch(tr)
  const { cell: taken } = await save()
  expect(taken).not.toMatch(/w:comment\w+ w:id="1"/)
  expect(taken).toContain(COMMENT(2, run('Third')))
  editor.view.dispatch(editor.state.tr.join(first! + editor.state.doc.nodeAt(first!)!.nodeSize))
  const { cell: joined } = await save()
  expect(joined.replace(/<[^>]+>/g, '')).toBe('FirstThird')
  expect(joined.match(/<w:comment\w+ w:id="2"/g)).toHaveLength(3)
})

it('a comment over a paragraph taken out and the next one stays on the next one', async () => {
  const [start, end] = COMMENT(1, '|').split('|')
  const cell = p(run('First')) + p(start + run('Second')) + p(run('Third') + end)
  const bodyXml = table(cell, NEIGHBOUR)
  const { editor, at, save } = await edit(await buildDocx({ bodyXml }))
  const second = at('docParagraph')[1]!
  editor.view.dispatch(editor.state.tr.delete(second, second + 'Second'.length + 2))
  expect((await save()).cell.match(/<w:comment\w+ w:id="1"/g)).toHaveLength(3)
})

it('a deleted text box is gone from its cell, also of two paragraphs that read the same', async () => {
  const same = p(run('Words') + box('Boxed'))
  const { at, drop, save } = await open(same + same)
  drop(at('docCellBoxes')[1]!)
  const { cell } = await save()
  expect(cell).toContain(`<w:tc>${same}`)
  expect(cell.split('Boxed')).toHaveLength(2)
  expect(cell.split('Words')).toHaveLength(3)
})

it('a deleted text box takes nothing with it that the editor does not show', async () => {
  for (const chart of [CHART(floating), CHART(inLine)]) {
    const { at, drop, save } = await open(p(run('Words') + box('Boxed') + chart))
    drop(at('docCellBoxes')[0]!)
    expect((await save()).cell).toContain(`<w:tc>${p(run('Words') + '<w:r></w:r>' + chart)}</w:tc>`)
  }
})

it('a text box deleted beside a nested table is gone, and the table stays', async () => {
  const cell = p(run('Words') + box('Boxed')) + inner('Inner') + p()
  const { at, drop, save } = await open(cell)
  drop(at('docCellBoxes')[0]!)
  const left = cell.replace(box('Boxed'), '<w:r></w:r>')
  expect((await save()).cell).toContain(`<w:tc>${left}</w:tc>`)
})

it('of two floating pictures in one paragraph, shown as boxes, both go', async () => {
  const { at, drop, save } = await open(p(PICTURE + PICTURE) + p())
  drop(at('docCellBoxes')[0]!)
  expect((await save()).cell).not.toContain('<w:drawing')
})

it('two deleted text boxes in one choice take it along, and nothing after it', async () => {
  const MC = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'
  const both = [box('One'), box('Two')].map((xml) => xml.slice(5, -6)).join('')
  const { at, drop, save } = await open(
    p(
      `<w:r><mc:AlternateContent ${MC}><mc:Choice Requires="wps">${both}</mc:Choice><mc:Fallback>${both}</mc:Fallback></mc:AlternateContent></w:r>`,
    ) + p(run('After')),
  )
  drop(at('docCellBoxes')[0]!)
  const { cell } = await save()
  expect(cell).not.toContain('<w:drawing')
  expect(cell).toContain(`<w:tc>${p('<w:r></w:r>')}${p(run('After'))}</w:tc>`)
})

it('a deleted horizontal rule is gone from its cell', async () => {
  const rule =
    '<w:r><w:pict xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">' +
    '<v:rect style="width:0;height:1.5pt" o:hralign="center" o:hrstd="t" o:hr="t" fillcolor="#a0a0a0" stroked="f"/></w:pict></w:r>'
  const { at, drop, save } = await open(p(run('Before')) + p(rule) + p())
  drop(at('docInlineImage')[0]!)
  expect((await save()).cell).not.toContain('<w:pict')
})

it('a nested table deleted beside one without rows, which is not shown, is gone', async () => {
  const cell = '<w:tbl><w:tblPr/></w:tbl>' + p() + inner('Inner') + p()
  const { at, drop, save } = await open(cell)
  drop(at('docNestedTable')[0]!)
  const left = cell.replace(inner('Inner'), '')
  expect((await save()).cell).toContain(`<w:tc>${left}</w:tc>`)
})

it('a bookmark that starts or ends in a deleted nested table keeps both its ends', async () => {
  const [start, end] = ['<w:bookmarkStart w:id="4" w:name="b"/>', '<w:bookmarkEnd w:id="4"/>']
  const own = '<w:bookmarkStart w:id="5" w:name="own"/><w:bookmarkEnd w:id="5"/>'
  for (const [before, within, after] of [
    [start, end, ''],
    ['', start, end],
  ] as const) {
    const cell =
      p(before + run('Before')) + table(p(within + own + run('In'))) + p(run('After') + after)
    const { at, drop, save } = await open(cell)
    drop(at('docNestedTable')[0]!)
    expect((await save()).cell).toContain(
      `<w:tc>${p(before + run('Before'))}${within}${p(run('After') + after)}</w:tc>`,
    )
  }
})

it('a table with cells merged the old way takes what is typed after and inside them', async () => {
  const cell = (hMerge: string, content: string) =>
    `<w:tc><w:tcPr><w:hMerge${hMerge}/></w:tcPr>${content}</w:tc>`
  const merged = (content: string, text: string) =>
    `<w:tbl><w:tblPr/><w:tblGrid>${'<w:gridCol w:w="900"/>'.repeat(3)}</w:tblGrid><w:tr>` +
    `${cell(' w:val="restart"', content)}${cell('', p())}<w:tc>${p(run(text))}</w:tc></w:tr></w:tbl>`
  const bodyXml = merged(merged(p(run('One')), 'Two') + p(), 'Three') + p()
  const { editor, at, save } = await edit(await buildDocx({ bodyXml }))
  const [place] = at('docNestedTable')
  const { model } = editor.state.doc.nodeAt(place!)!.attrs as { model: TableModel }
  const typed = (text: string) => [`${text} typed`]
  const rows = model.rows.map((row) =>
    row.map((one) => ({ ...one, paras: typed(one.paras[0]!), richParas: undefined })),
  )
  editor.view.dispatch(editor.state.tr.setNodeAttribute(place!, 'model', { ...model, rows }))
  const last = at('docParagraph')[1]!
  editor.view.dispatch(editor.state.tr.insertText(' typed', last + 1 + 'Three'.length))
  const { xml } = await save()
  for (const text of ['One', 'Two', 'Three']) expect(xml).toMatch(new RegExp(`>${text} typed<`))
  expect(xml.replace(/ typed| xml:space="preserve"/g, '')).toContain(bodyXml)
})

it('a row added to a table leaves a row with a picture, a text box and a chart as written', async () => {
  const cell = p(run('Words') + PICTURE) + p(CHART(inLine)) + p(run('More') + box('Boxed'))
  const { addRow, save } = await open(cell)
  addRow()
  expect((await save()).xml).toContain(`<w:tr><w:tc>${cell}</w:tc><w:tc>${NEIGHBOUR}</w:tc></w:tr>`)
})

// a file of the local corpus, which git does not hold
const git = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'])
const REAL = join(
  dirname(dirname(git.toString().trim())),
  'fixtures-local/office-corpus/docx/2c85bb1477d3-textframe-in-shape.docx',
)
it.skipIf(!existsSync(REAL))(
  'a row added to a table of a real file loses no text box',
  async () => {
    const bytes = new Uint8Array(readFileSync(REAL))
    const boxes = (xml: string) => xml.split('<wps:wsp').length
    const read = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
    const { at, addRow, save } = await edit(bytes)
    const rows = at('docTableRow').length
    addRow()
    expect(at('docTableRow')).toHaveLength(rows + 1)
    expect(boxes((await save()).xml)).toBe(boxes(read))
  },
)
