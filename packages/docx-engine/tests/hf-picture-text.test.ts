// SPDX-License-Identifier: Apache-2.0
// Editing a header with a picture and text in one paragraph (docs/spec/docs-source-roundtrip.md):
// the text is in the model, the picture is not.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { PAGE_MARK, parseDocx, saveDocx, type HfParagraph } from '../src/index'
import { buildDocx } from './helpers/build-docx'

type ParsedDoc = Awaited<ReturnType<typeof parseDocx>>

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'
const text = (value: string, rPr = '') =>
  `<w:r>${rPr}<w:t xml:space="preserve">${value}</w:t></w:r>`
const drawing = (id: number) =>
  `<w:drawing><wp:inline><wp:extent cx="9525" cy="9525"/><wp:docPr id="${id}" name="P${id}"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rId${id}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`
const picture = (id = 1) => `<w:r><w:rPr><w:noProof/></w:rPr>${drawing(id)}</w:r>`
const paragraph = (inner: string, pPr = '') => `<w:p>${pPr}${inner}</w:p>`
const control = (content: string) =>
  `<w:sdt><w:sdtPr><w:id w:val="9"/><w:picture/></w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`
const TEL = paragraph(text('Tel 1'))

const open = async (inner: string) =>
  parseDocx(
    await buildDocx({
      bodyXml: '<w:p><w:r><w:t>body</w:t></w:r></w:p>',
      extraRels:
        '<Relationship Id="rId62" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>',
      extraParts: [
        {
          path: 'word/header1.xml',
          xml: `<w:hdr ${NS}>${inner}</w:hdr>`,
          contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml',
        },
      ],
      sectPrExtra: '<w:headerReference w:type="default" r:id="rId62"/>',
    }),
  )

type Edit = (paras: HfParagraph[]) => HfParagraph[]
/** paragraph `index` with `value` as its only run */
const type =
  (index: number, value: string): Edit =>
  (paras) =>
    paras.map((p, i) => (i === index ? { ...p, runs: [{ ...p.runs[0], text: value }] } : p))

async function save(parsed: ParsedDoc, edit: Edit) {
  const saved = await saveDocx(parsed, [{ kind: 'original', docxIndex: 0 }], {
    header: { text: parsed.headerText ?? '', paras: edit(parsed.headerParas!) },
  })
  const xml = await (await JSZip.loadAsync(saved)).file('word/header1.xml')!.async('string')
  return {
    xml,
    inner: xml.replace(/^[\s\S]*?<w:hdr[^>]*>|<\/w:hdr>$/g, ''),
    doc: await parseDocx(saved),
  }
}
const lines = (doc: ParsedDoc) => doc.headerParas!.map((p) => p.runs.map((r) => r.text).join(''))
/** the part's texts and pictures in order: "[1] Acme / Tel 1" */
const flow = (inner: string) =>
  inner
    .replace(/<w:drawing>[\s\S]*?<wp:docPr id="(\d+)"[\s\S]*?<\/w:drawing>/g, '[$1]')
    .replace(/<\/w:p>(?=.)/g, ' / ')
    .replace(/<w:sdtPr>[\s\S]*?<\/w:sdtPr>|<[^>]*>/g, '')

describe('a header paragraph with a picture and text', () => {
  const LOGO = paragraph(
    picture() + text(' Acme', '<w:rPr><w:b/></w:rPr>'),
    '<w:pPr><w:pStyle w:val="Header"/><w:jc w:val="right"/></w:pPr>',
  )

  it('left alone keeps its bytes when another line is edited, twice', async () => {
    const first = await save(await open(LOGO + TEL), type(1, 'Tel 2'))
    expect(first.inner.startsWith(LOGO)).toBe(true)
    expect(lines(first.doc)).toEqual([' Acme', 'Tel 2'])
    const second = await save(first.doc, type(1, 'Tel 3'))
    expect(second.inner.startsWith(LOGO)).toBe(true)
    expect(lines(second.doc)).toEqual([' Acme', 'Tel 3'])
  })

  it('keeps each picture at its place in the edited text', async () => {
    const cases: [original: string, typed: string, result: string][] = [
      [picture() + text(' Acme'), ' Acme Ltd', '[1] Acme Ltd'],
      [text('Acme ') + picture(), 'Acme Ltd ', 'Acme Ltd [1]'],
      [text('Acme ') + picture() + text(' Ltd'), 'Acme  Limited', 'Acme [1] Limited'],
      [text('Acme ') + picture() + text(' Ltd'), 'The Acme  Ltd', 'The Acme [1] Ltd'],
      [picture(1) + text('Acme') + picture(2), 'Beta', '[1]Beta[2]'],
      [`<w:r>${drawing(1)}<w:t>Acme</w:t></w:r>`, 'Beta', '[1]Beta'],
    ]
    for (const [original, typed, result] of cases) {
      const { inner, doc } = await save(await open(paragraph(original) + TEL), type(0, typed))
      expect(flow(inner)).toBe(`${result} / Tel 1`)
      expect(lines(doc)).toEqual([typed, 'Tel 1'])
      const again = await save(doc, type(0, `${typed}!`))
      expect(lines(again.doc)).toEqual([`${typed}!`, 'Tel 1'])
      expect(again.inner.match(/<w:drawing>/g)).toHaveLength(result.match(/\[/g)!.length)
    }
  })

  it('keeps its paragraph properties, bookmarks and page number when edited', async () => {
    const pPr = '<w:pPr><w:keepNext/><w:jc w:val="right"/></w:pPr>'
    const page = '<w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple>'
    const mark = '<w:bookmarkStart w:id="4" w:name="top"/>'
    const { inner, doc } = await save(
      await open(
        paragraph(`${mark}${picture()}${text('Page ')}${page}<w:bookmarkEnd w:id="4"/>`, pPr) + TEL,
      ),
      type(0, `No. ${PAGE_MARK}`),
    )
    expect(inner).toContain('<w:keepNext/>')
    expect(inner).toContain(mark)
    expect(inner.match(/ PAGE /g)).toHaveLength(1)
    expect(lines(doc)).toEqual([`No. ${PAGE_MARK}`, 'Tel 1'])
  })

  it('a picture in a content control keeps the control, in a line or around it', async () => {
    const inline = await save(
      await open(paragraph(control(picture()) + text(' Acme')) + TEL),
      type(0, ' Beta'),
    )
    expect(inline.inner).toMatch(/<w:sdtContent><w:r>.*<w:drawing>.*<\/w:sdtContent><\/w:sdt>/)
    expect(flow(inline.inner)).toBe('[1] Beta / Tel 1')

    const around = await save(await open(control(LOGO) + TEL), type(1, 'Tel 2'))
    expect(around.inner).toContain(LOGO)
    expect(lines(around.doc)).toEqual([' Acme', 'Tel 2'])
  })

  it('deleted, emptied or split, it keeps its picture once', async () => {
    const deleted = await save(await open(LOGO + TEL), (paras) => paras.slice(1))
    expect(flow(deleted.inner)).toBe('[1] / Tel 1')
    const emptied = await save(await open(LOGO + TEL), (paras) => [
      { ...paras[0]!, runs: [] },
      paras[1]!,
    ])
    expect(flow(emptied.inner)).toBe('[1] / Tel 1')
    const split = await save(await open(LOGO + TEL), (paras) => [
      { ...paras[0]!, runs: [{ text: 'Ac' }] },
      { ...paras[0]!, runs: [{ text: 'me' }] },
      paras[1]!,
    ])
    expect(flow(split.inner)).toBe('[1]Ac / me / Tel 1')
  })

  it('stays on its side of a table, and text after the table stays after it', async () => {
    const table =
      '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="900"/></w:tblGrid><w:tr><w:tc><w:tcPr/><w:p><w:r><w:t>Cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
    const { inner } = await save(await open(LOGO + table + TEL), type(2, 'Tel 2'))
    expect(inner.startsWith(LOGO + table)).toBe(true)
    expect(inner.endsWith('Tel 2</w:t></w:r></w:p>')).toBe(true)
  })

  it('a text box beside text and a picture with a VML copy are kept once', async () => {
    const box =
      '<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><a:graphic><a:graphicData><wps:wsp><wps:txbx><w:txbxContent><w:p><w:r><w:t>Box</w:t></w:r></w:p></w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape><v:textbox><w:txbxContent><w:p><w:r><w:t>Box</w:t></w:r></w:p></w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>'
    const parsed = await open(paragraph(box + text('Acme')) + TEL)
    const acme = lines(parsed).indexOf('Acme')
    const { inner } = await save(parsed, type(acme, 'Beta'))
    expect(inner).toContain(box.slice('<w:r>'.length, -'</w:r>'.length))
    expect(inner.match(/>Box</g)).toHaveLength(2)
    expect(inner).not.toContain('Acme')
  })

  it('a replaced or removed watermark leaves the text of its paragraph', async () => {
    const mark =
      '<w:r><w:pict><v:shape id="PowerPlusWaterMarkObject1"><v:textpath string="DRAFT"/></v:shape></w:pict></w:r>'
    const parsed = await open(paragraph(mark + text('Acme')) + TEL)
    const kept = await save(parsed, type(1, 'Tel 2'))
    expect(kept.inner.startsWith(paragraph(mark + text('Acme')))).toBe(true)
    const saved = await saveDocx(parsed, [{ kind: 'original', docxIndex: 0 }], {
      header: { text: '', paras: type(1, 'Tel 2')(parsed.headerParas!) },
      watermark: null,
    })
    const back = await parseDocx(saved)
    expect(lines(back)).toEqual(['Acme', 'Tel 2'])
    expect(back.watermarkText ?? null).toBeNull()
  })
})
