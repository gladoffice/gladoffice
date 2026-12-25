// SPDX-License-Identifier: Apache-2.0
// What is deleted from a table cell is gone from the saved file (docs-source-roundtrip.md,
// Writer hygiene).
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Editor } from '@tiptap/core'
import { addRowAfter } from '@tiptap/pm/tables'
import { parseDocx, saveDocx, type TableModel } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'

const run = (text: string) => `<w:r><w:t>${text}</w:t></w:r>`
const p = (content = '') => `<w:p>${content}</w:p>`
const table = (...cells: string[]) =>
  '<w:tbl><w:tblPr/><w:tblGrid>' +
  cells.map(() => '<w:gridCol w:w="900"/>').join('') +
  `</w:tblGrid><w:tr>${cells.map((cell) => `<w:tc>${cell}</w:tc>`).join('')}</w:tr></w:tbl>`
const control = (content: string) =>
  `<w:sdt><w:sdtPr><w:id w:val="5"/></w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`
const floating = (uri: string, graphic: string) =>
  '<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="5" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">' +
  '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>' +
  '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="300000" cy="300000"/>' +
  `<wp:wrapSquare wrapText="bothSides"/><wp:docPr id="9" name="B"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="${uri}">${graphic}</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`
const SHAPE =
  '<a:xfrm><a:off x="0" y="0"/><a:ext cx="300000" cy="300000"/></a:xfrm><a:prstGeom prst="rect"/>'
const PICTURE = floating(
  'http://schemas.openxmlformats.org/drawingml/2006/picture',
  '<pic:pic><pic:nvPicPr><pic:cNvPr id="7" name="P"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId10"/>' +
    `<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr>${SHAPE}</pic:spPr></pic:pic>`,
)
const WPS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape'
const box = (text: string) =>
  floating(
    WPS,
    `<wps:wsp xmlns:wps="${WPS}"><wps:cNvSpPr txBox="1"/><wps:spPr>${SHAPE}</wps:spPr><wps:txbx><w:txbxContent>${p(run(text))}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>`,
  )
const CHART = (place: (uri: string, graphic: string) => string) =>
  place(
    'http://schemas.openxmlformats.org/drawingml/2006/chart',
    '<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId30"/>',
  )
const inLine = (uri: string, graphic: string) =>
  `<w:r><w:drawing><wp:inline><wp:extent cx="300000" cy="300000"/><wp:docPr id="8" name="C"/><a:graphic><a:graphicData uri="${uri}">${graphic}</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
const NEIGHBOUR = p(run('Other') + box('Beside'))

async function open(cell: string) {
  const bodyXml = table(cell, NEIGHBOUR) + p(run('End'))
  const file = await edit(await buildDocx({ bodyXml, withImage: true }))
  const save = async () => {
    const saved = await file.save()
    // the cell beside it keeps its bytes
    expect(saved.xml).toContain(`<w:tc>${NEIGHBOUR}</w:tc>`)
    return saved
  }
  return { ...file, save }
}

async function edit(bytes: Uint8Array) {
  const parsed = await parseDocx(bytes)
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  /** the positions of the nodes of a type, in the document's order */
  const at = (type: string) => {
    const found: number[] = []
    editor.state.doc.descendants((node, pos) => void (node.type.name === type && found.push(pos)))
    return found
  }
  const drop = (pos: number) => editor.view.dispatch(editor.state.tr.delete(pos, pos + 1))
  const addRow = () => {
    editor.commands.setTextSelection(at('docParagraph')[0]! + 1)
    addRowAfter(editor.state, editor.view.dispatch)
  }
  const save = async () => {
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    const zip = await JSZip.loadAsync(await saveDocx(parsed, plan.saveBlocks))
    const xml = await zip.file('word/document.xml')!.async('string')
    return {
      xml,
      cell: xml.slice(xml.indexOf('<w:body>'), xml.indexOf(`<w:tc>${NEIGHBOUR}`)),
      files: Object.keys(zip.files),
    }
  }
  return { editor, at, drop, addRow, save }
}
const inner = (text: string) => table(p(run(text)))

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

it('beside a nested table that stays a deleted text box stays too, and no row is rebuilt', async () => {
  const cell = p(run('Words') + box('Boxed')) + inner('Inner') + p()
  const { at, drop, save } = await open(cell)
  drop(at('docCellBoxes')[0]!)
  expect((await save()).cell).toContain(`<w:tc>${cell}</w:tc>`)
})

it('of two floating pictures in one paragraph, shown as boxes, both go', async () => {
  const { at, drop, save } = await open(p(PICTURE + PICTURE) + p())
  drop(at('docCellBoxes')[0]!)
  expect((await save()).cell).not.toContain('<w:drawing')
})

it('two deleted text boxes in one choice take nothing after them along', async () => {
  const MC = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'
  const both = [box('One'), box('Two')].map((xml) => xml.slice(5, -6)).join('')
  const { at, drop, save } = await open(
    p(
      `<w:r><mc:AlternateContent ${MC}><mc:Choice Requires="wps">${both}</mc:Choice></mc:AlternateContent></w:r>`,
    ) + p(run('After')),
  )
  drop(at('docCellBoxes')[0]!)
  const { cell } = await save()
  expect(cell).not.toContain('<w:drawing')
  expect(cell).toContain(`</mc:AlternateContent></w:r></w:p>${p(run('After'))}</w:tc>`)
})

it('a deleted horizontal rule is gone from its cell', async () => {
  const rule =
    '<w:r><w:pict xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">' +
    '<v:rect style="width:0;height:1.5pt" o:hralign="center" o:hrstd="t" o:hr="t" fillcolor="#a0a0a0" stroked="f"/></w:pict></w:r>'
  const { at, drop, save } = await open(p(run('Before')) + p(rule) + p())
  drop(at('docInlineImage')[0]!)
  expect((await save()).cell).not.toContain('<w:pict')
})

it('nothing is cut where the tables of the file are not those shown', async () => {
  const cell = '<w:tbl><w:tblPr/></w:tbl>' + p() + inner('Inner') + p()
  const { at, drop, save } = await open(cell)
  drop(at('docNestedTable')[0]!)
  expect((await save()).cell).toContain(cell)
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
