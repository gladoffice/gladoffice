// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md, 10: the Original view shows the document as if every
// change were rejected, list numbers and text boxes included (corpus tdf149711, Comment042).
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions, setRevisionDisplay } from '@gladoffice/docs-core/editor/extensions'
import { acceptAllRevisions } from '@gladoffice/docs-core/editor/revisions'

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
  // once the move is accepted, Original numbers the item where it now is
  acceptAllRevisions(editor)
  setRevisionDisplay('original')
  expect(markers(editor).map(([text, marker]) => `${marker} ${text}`)).toEqual([
    '1. Item 1',
    '2. Item 3',
    '3. Item 2',
    '4. Item 4',
    '5. Item 5',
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
