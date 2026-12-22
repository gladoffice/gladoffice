// SPDX-License-Identifier: Apache-2.0
// Editing a header or footer with block content controls (docs/spec/docs-source-roundtrip.md):
// Word's Insert › Page Number puts the number's paragraph in one.
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { PAGE_MARK, parseDocx, saveDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

const paragraph = (inner: string) => `<w:p>${inner}</w:p>`
const text = (value: string) => `<w:r><w:t xml:space="preserve">${value}</w:t></w:r>`
const control = (content: string) =>
  '<w:sdt><w:sdtPr><w:id w:val="9"/><w:docPartObj><w:docPartGallery w:val="Page Numbers (Bottom of Page)"/>' +
  `</w:docPartObj></w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`
const PAGE = '<w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple>'
const PICTURE =
  '<w:r><w:drawing><wp:inline><wp:extent cx="9525" cy="9525"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rId1"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'
const TABLE =
  '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="900"/></w:tblGrid><w:tr><w:tc><w:tcPr/><w:p><w:r><w:t>Cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'

/** the footer part of `inner` after " Ltd" was typed at the end of its last paragraph, and its text read back */
async function edited(inner: string) {
  const ns =
    'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'
  const parsed = await parseDocx(
    await buildDocx({
      bodyXml: '<w:p><w:r><w:t>body</w:t></w:r></w:p>',
      extraRels:
        '<Relationship Id="rId62" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>',
      extraParts: [
        {
          path: 'word/footer1.xml',
          xml: `<w:ftr ${ns}>${inner}</w:ftr>`,
          contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml',
        },
      ],
      sectPrExtra: '<w:footerReference w:type="default" r:id="rId62"/>',
    }),
  )
  const paras = parsed.footerParas!.map((p) => ({ ...p, runs: [...p.runs] }))
  paras.at(-1)!.runs.push({ text: ' Ltd' })
  const saved = await saveDocx(parsed, [{ kind: 'original', docxIndex: 0 }], {
    footer: { text: parsed.footerText ?? '', paras },
  })
  const xml = await (await JSZip.loadAsync(saved)).file('word/footer1.xml')!.async('string')
  const back = (await parseDocx(saved)).footerParas!
  return { xml, lines: back.map((p) => p.runs.map((r) => r.text).join('')) }
}

it('a footer edit writes the page number of a content control once', async () => {
  const { xml, lines } = await edited(control(paragraph(PAGE)) + paragraph(text('Acme')))
  expect(lines).toEqual([PAGE_MARK, 'Acme Ltd'])
  expect(xml.match(/ PAGE /g)).toHaveLength(1)
  const nested = await edited(control(control(paragraph(PAGE)) + paragraph(text('Acme'))))
  expect(nested.lines).toEqual([PAGE_MARK, 'Acme Ltd'])
})

it('a footer edit keeps the pictures and tables of a content control, once', async () => {
  const { xml, lines } = await edited(
    control(paragraph(PICTURE) + TABLE + paragraph(PAGE)) + paragraph(text('Acme')),
  )
  expect(xml.match(/<w:drawing>/g)).toHaveLength(1)
  expect(xml.match(/<w:tbl>/g)).toHaveLength(1)
  expect(lines.filter((l) => l === PAGE_MARK)).toHaveLength(1)
  expect(lines.at(-1)).toBe('Acme Ltd')
})

it('a footer edit keeps a content control without text as it was', async () => {
  for (const kept of [control(paragraph(PICTURE)), control(TABLE)]) {
    const { xml } = await edited(kept + paragraph(text('Acme')))
    expect(xml.split(kept)).toHaveLength(2)
    expect(xml).toContain(' Ltd')
  }
})
