// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
// What the editor neither shows nor edits is written back when its paragraph is edited
// (docs/spec/docs-source-roundtrip.md, Documents from Word keep their markup).
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '../src/editor/convert'

/** opens the paragraph, edits it in the editor's model and returns its saved XML */
async function edited(paragraph: string, edit: (node: PmNode) => void): Promise<string> {
  const parsed = await parseDocx(await buildDocx({ bodyXml: paragraph }))
  const doc = blocksToPmDoc(parsed.blocks) as { content: PmNode[] }
  edit(doc.content[0]!)
  const { saveBlocks } = pmDocToSavePlan(doc as PmNode, parsed.blocks)
  const zip = await JSZip.loadAsync(await saveDocx(parsed, saveBlocks))
  const xml = await zip.file('word/document.xml')!.async('string')
  return /<w:body>([\s\S]*?)<w:sectPr/.exec(xml)![1]!
}

const typeInto = (text: string, more: string) => (node: PmNode) => {
  const run = node.content!.find((n) => n.text === text)!
  run.text = text + more
}

const complexField = (code: string, result?: string) =>
  '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
  `<w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r>` +
  (result === undefined
    ? ''
    : `<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>${result}</w:t></w:r>`) +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r>'

it('a new alignment leaves the paragraph settings the editor does not offer', async () => {
  const settings =
    '<w:suppressAutoHyphens/><w:kinsoku w:val="0"/><w:wordWrap w:val="0"/><w:overflowPunct w:val="0"/>' +
    '<w:topLinePunct/><w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/><w:adjustRightInd w:val="0"/>' +
    '<w:snapToGrid w:val="0"/><w:mirrorIndents/>'
  const xml = await edited(
    `<w:p><w:pPr>${settings}<w:textAlignment w:val="center"/></w:pPr><w:r><w:t>Text</w:t></w:r></w:p>`,
    (node) => (node.attrs!.align = 'center'),
  )
  expect(xml).toContain(
    `<w:pPr>${settings.replace('<w:mirrorIndents/>', '')}<w:mirrorIndents/><w:jc w:val="center"/><w:textAlignment w:val="center"/></w:pPr>`,
  )
})

it('a new alignment keeps a shading pattern and its colour', async () => {
  const shd = '<w:shd w:val="pct20" w:color="FF0000" w:fill="FFFF00"/>'
  const xml = await edited(
    `<w:p><w:pPr>${shd}</w:pPr><w:r><w:t>Text</w:t></w:r></w:p>`,
    (node) => (node.attrs!.align = 'right'),
  )
  expect(xml).toContain(`<w:pPr>${shd}<w:jc w:val="right"/></w:pPr>`)
})

it('typing beside an authority entry, a contents entry and a SET field keeps their codes', async () => {
  const codes = ['TA \\l "Smith v. Jones" \\c 1', 'TC "Chapter" \\l 2', 'SET Total 99']
  const xml = await edited(
    '<w:p><w:r><w:t xml:space="preserve">Text </w:t></w:r>' +
      complexField(codes[0]!) +
      complexField(codes[1]!) +
      complexField(codes[2]!, '99') +
      '</w:p>',
    typeInto('Text ', 'more '),
  )
  expect(xml).toContain('Text more ')
  for (const code of codes) expect(xml).toContain(code.replaceAll('"', '&quot;').slice(0, 2))
  expect(xml).toContain('Smith v. Jones')
  expect(xml).toContain('Chapter')
  expect(xml).toContain('SET Total 99')
  expect(xml).toMatch(/<w:t[^>]*>99<\/w:t>/)
})
