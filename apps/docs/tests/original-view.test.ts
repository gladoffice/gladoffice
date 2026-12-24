// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md, 10: the Original view shows the document as if every
// change were rejected, list numbers and text boxes included (corpus tdf149711, Comment042).
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions, setRevisionDisplay } from '@gladoffice/docs-core/editor/extensions'
import {
  acceptAllRevisions,
  applyRevisions,
  collectRevisions,
  revisionCount,
} from '@gladoffice/docs-core/editor/revisions'
const NUMBERING =
  '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  '<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/>' +
  '<w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum>' +
  '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>'

const by = 'w:author="A" w:date="2022-07-07T10:30:00Z"'
const item = (text: string, mark = '', wrap = '') =>
  '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' +
  (mark ? `<w:rPr><${mark} w:id="9" ${by}/></w:rPr>` : '') +
  '</w:pPr>' +
  (wrap
    ? `<${wrap} w:id="8" ${by}><w:r><w:t>${text}</w:t></w:r></${wrap}>`
    : `<w:r><w:t>${text}</w:t></w:r>`) +
  '</w:p>'

// tdf149711: "Item 2" moved below "Item 3"
const MOVED_ITEM =
  item('Item 1') +
  item('Item 2', 'w:moveFrom', 'w:moveFrom') +
  item('Item 3') +
  item('Item 2', 'w:moveTo', 'w:moveTo') +
  item('Item 4') +
  // text moved into an item that was already there: the item keeps its number
  item('Item 5', '', 'w:moveTo')

const TEXTBOX = (txbx: string) =>
  '<w:p><w:r><mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
  '<mc:Choice Requires="wps"><w:drawing>' +
  '<wp:anchor behindDoc="1" simplePos="0" locked="0" layoutInCell="1" allowOverlap="1">' +
  '<wp:simplePos x="0" y="0"/><wp:extent cx="3000000" cy="900000"/>' +
  '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">' +
  '<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">' +
  '<wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3000000" cy="900000"/></a:xfrm></wps:spPr>' +
  '<wps:bodyPr/>' +
  `<wps:txbx><w:txbxContent>${txbx}</w:txbxContent></wps:txbx></wps:wsp>` +
  '</a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice>' +
  '<mc:Fallback><w:pict>' +
  '<v:rect xmlns:v="urn:schemas-microsoft-com:vml" id="box1" style="position:absolute">' +
  `<v:textbox><w:txbxContent>${txbx}</w:txbxContent></v:textbox></v:rect>` +
  '</w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>'

const editors: Editor[] = []
afterEach(() => {
  setRevisionDisplay('all')
  for (const editor of editors.splice(0)) editor.destroy()
  document.body.replaceChildren()
})

async function open(bodyXml: string) {
  const parsed = await parseDocx(await buildDocx({ bodyXml, numberingXml: NUMBERING }))
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
  })
  editors.push(editor)
  editor.storage.listNumbering.defs = parsed.numbering
  editor.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
  return editor
}

const markers = (editor: Editor) =>
  [...editor.view.dom.querySelectorAll('.doc-li')].map((node) => [
    node.textContent,
    node.getAttribute('data-marker'),
  ])

it('Original view numbers a moved list item where it was and drops the moved-to marker', async () => {
  const editor = await open(MOVED_ITEM)
  setRevisionDisplay('original')
  expect(markers(editor)).toEqual([
    ['Item 1', '1.'],
    ['Item 2', '2.'],
    ['Item 3', '3.'],
    // an empty marker, so the CSS counter fallback draws none either
    ['Item 2', ''],
    ['Item 4', '4.'],
    ['Item 5', '5.'],
  ])
  // back to All Markup: the moved-away item takes no number of its own again
  setRevisionDisplay('all')
  expect(markers(editor).map(([, marker]) => marker)).toEqual(['1.', '2.', '2.', '3.', '4.', '5.'])
})

it('an accepted moved-here or inserted list item is numbered in Original view', async () => {
  const INSERTED = item('Item 1') + item('New', 'w:ins', 'w:ins') + item('Item 2')
  const all = await open(MOVED_ITEM)
  acceptAllRevisions(all)
  setRevisionDisplay('original')
  expect(markers(all).map(([, marker]) => marker)).toEqual(['1.', '2.', '3.', '4.', '5.'])
  setRevisionDisplay('all')
  const moved = await open(MOVED_ITEM)
  // only the moved-here text (the moved-away item stays a revision)
  const movedHere = moved.view.dom.querySelectorAll('.doc-li')[3]
  const at = moved.view.posAtDOM(movedHere, 0)
  const ranges = collectRevisions(moved.state.doc).filter((r) => r.from <= at && r.to >= at)
  expect(ranges.length).toBeGreaterThan(0)
  applyRevisions(moved, ranges, 'accept')
  setRevisionDisplay('original')
  expect(markers(moved)[3]).toEqual(['Item 2', '4.'])
  setRevisionDisplay('all')
  const one = await open(INSERTED)
  const inserted = collectRevisions(one.state.doc).filter((r) => r.kind !== 'del')
  expect(inserted.length).toBeGreaterThan(0)
  applyRevisions(one, inserted, 'accept')
  setRevisionDisplay('original')
  expect(markers(one)).toEqual([
    ['Item 1', '1.'],
    ['New', '2.'],
    ['Item 2', '3.'],
  ])
})

it('an accepted paragraph-mark insertion is saved, and the reopened item is numbered in Original', async () => {
  const cell = (inner: string) =>
    '<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>' +
    `<w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>${inner}</w:tc></w:tr></w:tbl>`
  for (const [label, body] of [
    ['inserted item', item('One') + item('New', 'w:ins', 'w:ins') + item('Two')],
    // the mark is the document's only change: Accept All must still reach it
    ['mark only', item('One') + item('New', 'w:ins') + item('Two')],
    ['in a cell', cell(item('One') + item('New', 'w:ins') + item('Two'))],
  ] as const) {
    const parsed = await parseDocx(await buildDocx({ bodyXml: body, numberingXml: NUMBERING }))
    const editor = await open(body)
    expect(revisionCount(editor.state.doc), label).toBeGreaterThan(0)
    acceptAllRevisions(editor)
    expect(revisionCount(editor.state.doc), label).toBe(0)
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    const reopened = await parseDocx(await saveDocx(parsed, plan.saveBlocks))
    expect(reopened.internal.documentXml, label).not.toMatch(/<w:pPr>(?:(?!<\/w:pPr>).)*<w:ins /)
    const again = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: editorExtensions,
    })
    editors.push(again)
    again.storage.listNumbering.defs = reopened.numbering
    again.commands.setContent(blocksToPmDoc(reopened.blocks) as never)
    setRevisionDisplay('original')
    expect(
      markers(again).map(([, marker]) => marker),
      label,
    ).toEqual(['1.', '2.', '3.'])
    setRevisionDisplay('all')
  }
})

it('an edited plain paragraph keeps its inserted paragraph mark on save', async () => {
  const body =
    `<w:p><w:pPr><w:rPr><w:ins w:id="9" ${by}/></w:rPr></w:pPr><w:r><w:t>Plain</w:t></w:r></w:p>` +
    '<w:p><w:r><w:t>Next</w:t></w:r></w:p>'
  const parsed = await parseDocx(await buildDocx({ bodyXml: body, numberingXml: NUMBERING }))
  const editor = await open(body)
  editor.commands.insertContentAt(1, 'Edited ')
  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
  const reopened = await parseDocx(await saveDocx(parsed, plan.saveBlocks))
  expect(reopened.blocks[0].runs?.map((run) => run.text).join('')).toBe('Edited Plain')
  expect(reopened.blocks[0].paraMarkIns).toMatchObject({ author: 'A' })
})

it('a list item in a table cell whose mark is inserted has no number in Original view', async () => {
  const editor = await open(
    '<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>' +
      '<w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>' +
      item('One') +
      item('New', 'w:ins') +
      item('Two') +
      '</w:tc></w:tr></w:tbl>',
  )
  expect(markers(editor).map(([, marker]) => marker)).toEqual(['1.', '2.', '3.'])
  setRevisionDisplay('original')
  expect(markers(editor)).toEqual([
    ['One', '1.'],
    ['New', ''],
    ['Two', '2.'],
  ])
})

it('a table row the view hides takes no list number', async () => {
  const row = (text: string, trPr = '') =>
    `<w:tr>${trPr}<w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>${item(text)}</w:tc></w:tr>`
  const editor = await open(
    '<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>' +
      row('One') +
      row('Two', `<w:trPr><w:ins w:id="5" ${by}/></w:trPr>`) +
      row('Three') +
      '</w:tbl>',
  )
  expect(markers(editor).map(([, marker]) => marker)).toEqual(['1.', '2.', '3.'])
  setRevisionDisplay('original')
  expect(markers(editor)).toEqual([
    ['One', '1.'],
    ['Two', null],
    ['Three', '2.'],
  ])
})

it('the balloon view hides a deleted row, and the row takes no list number', async () => {
  const row = (text: string, trPr = '') =>
    `<w:tr>${trPr}<w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>${item(text)}</w:tc></w:tr>`
  const editor = await open(
    '<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>' +
      row('One') +
      row('Gone', `<w:trPr><w:del w:id="5" ${by}/></w:trPr>`) +
      row('Three') +
      '</w:tbl>',
  )
  expect(markers(editor).map(([, marker]) => marker)).toEqual(['1.', '2.', '3.'])
  setRevisionDisplay('all', true)
  expect(markers(editor)).toEqual([
    ['One', '1.'],
    ['Gone', null],
    ['Three', '2.'],
  ])
  setRevisionDisplay('all')
  expect(markers(editor).map(([, marker]) => marker)).toEqual(['1.', '2.', '3.'])
})

it('Original view restores the previous formatting of a tracked format change in a text box', async () => {
  const run =
    '<w:r><w:rPr><w:b/><w:rPrChange w:id="3" w:author="A"><w:rPr/></w:rPrChange></w:rPr>' +
    '<w:t>Boxed</w:t></w:r>'
  const editor = await open(`<w:p><w:r><w:t>Body</w:t></w:r></w:p>${TEXTBOX(`<w:p>${run}</w:p>`)}`)
  const boxed = () =>
    [...editor.view.dom.querySelectorAll<HTMLElement>('.doc-textbox-editor [style]')].find(
      (node) => node.textContent === 'Boxed' && node.style.fontWeight,
    )
  expect(boxed()).toBeUndefined()
  setRevisionDisplay('original')
  expect(boxed()?.style.fontWeight).toBe('400')
  setRevisionDisplay('all')
  expect(boxed()).toBeUndefined()
})

const REVISED_RUN = (text: string) =>
  '<w:r><w:rPr><w:b/><w:color w:val="FF0000"/><w:sz w:val="28"/>' +
  '<w:rPrChange w:id="3" w:author="A"><w:rPr><w:i/></w:rPr></w:rPrChange></w:rPr>' +
  `<w:t>${text}</w:t></w:r>`

it('Original view draws a text box holding a table in its previous formatting', async () => {
  const table =
    '<w:tbl><w:tblPr><w:tblW w:w="2000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>' +
    '<w:tr><w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>Cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
  const editor = await open(
    `<w:p><w:r><w:t>Body</w:t></w:r></w:p>${TEXTBOX(`<w:p>${REVISED_RUN('Static')}</w:p>${table}`)}`,
  )
  // the box keeps its static spec: no sub-editor is mounted for a table
  expect(editor.view.dom.querySelector('.doc-textbox-editor')).toBeNull()
  const statics = () =>
    [...editor.view.dom.querySelectorAll<HTMLElement>('span[style]')].filter(
      (node) => node.textContent === 'Static',
    )
  expect(statics().length).toBeGreaterThan(0)
  expect(statics().every((node) => node.style.fontWeight === '700')).toBe(true)
  setRevisionDisplay('original')
  expect(statics().length).toBeGreaterThan(0)
  for (const node of statics()) {
    expect(node.style.fontWeight).toBe('')
    expect(node.style.fontStyle).toBe('italic')
    expect(node.style.color).toBe('')
    expect(node.style.fontSize).toBe('')
  }
  setRevisionDisplay('all')
  expect(statics().every((node) => node.style.fontWeight === '700')).toBe(true)
})

it('Original view draws a nested table in its previous formatting', async () => {
  const tbl = (inner: string) =>
    '<w:tbl><w:tblPr><w:tblW w:w="3000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid>' +
    `<w:tr><w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr>${inner}<w:p/></w:tc></w:tr></w:tbl>`
  const editor = await open(tbl(tbl(`<w:p>${REVISED_RUN('Nested')}</w:p>`)))
  expect(editor.view.dom.querySelector('.doc-nested-table')).not.toBeNull()
  const nested = () =>
    [...editor.view.dom.querySelectorAll<HTMLElement>('.doc-nested-table span[style]')].find(
      (node) => node.textContent === 'Nested',
    )!
  expect(nested().style.fontWeight).toBe('700')
  setRevisionDisplay('original')
  expect(nested().style.fontWeight).toBe('')
  expect(nested().style.fontStyle).toBe('italic')
  setRevisionDisplay('all')
  expect(nested().style.fontWeight).toBe('700')
})

it('Original view takes the inherited size and colour where the old run properties name none', async () => {
  const editor = await open(`<w:p>${REVISED_RUN('Body')}</w:p>`)
  const decorated = () =>
    [...editor.view.dom.querySelectorAll<HTMLElement>('.doc-rev-original')].find(
      (node) => node.textContent === 'Body',
    )
  expect(decorated()).toBeUndefined()
  setRevisionDisplay('original')
  const node = decorated()!
  expect(node.style.fontStyle).toBe('italic')
  // the run's own size and colour give way to the paragraph's (styles.css, Original view)
  expect(node.classList.contains('doc-rev-inherit-size')).toBe(true)
  expect(node.classList.contains('doc-rev-inherit-color')).toBe(true)
  expect(node.classList.contains('doc-rev-inherit-font')).toBe(true)
})
