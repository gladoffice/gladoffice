// SPDX-License-Identifier: Apache-2.0
// Editing a header with a picture and text in one paragraph (docs/spec/docs-source-roundtrip.md):
// the text is in the model, the picture is not.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { PAGE_MARK, parseDocx, saveDocx, type HfParagraph, type Run } from '../src/index'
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
const PICTURE_RELS = {
  path: 'word/_rels/header1.xml.rels',
  xml: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/></Relationships>',
  contentType: 'application/vnd.openxmlformats-package.relationships+xml',
}

/** `shown`: with the bytes of picture 1, so that the line shows it */
const open = async (inner: string, shown = false) =>
  parseDocx(
    await buildDocx({
      withImage: shown,
      bodyXml: '<w:p><w:r><w:t>body</w:t></w:r></w:p>',
      extraRels:
        '<Relationship Id="rId62" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>',
      extraParts: [
        {
          path: 'word/header1.xml',
          xml: `<w:hdr ${NS}>${inner}</w:hdr>`,
          contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml',
        },
        ...(shown ? [PICTURE_RELS] : []),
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
      // the line does not show it, so text deleted round it does not take it along
      [text('Acme') + picture() + text('Ltd'), 'Bo', 'Bo[1]'],
      [`<w:r><w:t>Ac</w:t>${drawing(1)}<w:t>me</w:t></w:r>`, '', '[1]'],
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

  it('is edited beside a picture it shows, in one run with it and with an older copy of it', async () => {
    const older = `<mc:AlternateContent><mc:Choice Requires="wps">${drawing(1)}</mc:Choice><mc:Fallback><w:pict/></mc:Fallback></mc:AlternateContent>`
    const [one, two] = ['one ', ' two'].map((t) => `<w:t xml:space="preserve">${t}</w:t>`)
    for (const line of [
      `<w:r>${one}${drawing(1)}${two}</w:r>`,
      `<w:r>${one}</w:r><w:r>${older}</w:r><w:r>${two}</w:r>`,
    ]) {
      const parsed = await open(paragraph(line) + TEL, true)
      const [first] = parsed.headerParas!
      expect(first!.locked).toBeUndefined()
      expect(first!.runs.map((run) => (run.image ? '[1]' : run.text)).join('')).toBe('one [1] two')
      const { inner } = await save(parsed, (paras) =>
        paras.map((p) => ({
          ...p,
          runs: p.runs.map((run) => ({ ...run, text: run.text.replace('two', 'three') })),
        })),
      )
      const plain = (xml: string) =>
        xml.replaceAll('</w:r><w:r>', '').replace(/<\/w:t><w:t[^>]*>/g, '')
      expect(plain(inner)).toBe(plain(paragraph(line.replace('two', 'three')) + TEL))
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

  it('an edited line keeps its original XML, and what is deleted goes', async () => {
    const run = (value: string) =>
      `<w:r w:rsidR="00AA0002"><w:rPr><w:rStyle w:val="Strong"/></w:rPr><w:t>${value}</w:t></w:r>`
    const line = (first: string, second: string) =>
      `<w:p w:rsidR="00AA0001"><w:pPr><w:jc w:val="right"/></w:pPr><w:proofErr w:type="spellStart"/>${first && run(first)}${run(second)}<w:proofErr w:type="spellEnd"/>` +
      `<w:fldSimple w:instr=" PAGE  \\* ROMAN ">${run('7')}</w:fldSimple></w:p>`
    const parsed = await open(line('One', 'Two') + TEL)
    const typed = await save(parsed, type(0, `OneTwoX${PAGE_MARK}`))
    expect(typed.inner).toBe(line('One', 'TwoX') + TEL)
    const deleted = await save(parsed, type(0, `Two${PAGE_MARK}`))
    expect(deleted.inner).toBe(line('', 'Two') + TEL)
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
    // a picture control that holds text has no picture to keep
    const none = await open(paragraph(control(text('Acme'))) + TEL)
    expect((await save(none, (paras) => paras.slice(1))).inner).toBe(TEL)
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

  it('a simple picture field keeps its instruction and picture once', async () => {
    const field = `<w:fldSimple w:instr=" INCLUDEPICTURE logo.png ">${picture()}</w:fldSimple>`
    const line = paragraph(field + text('Name'))
    const parsed = await open(line + TEL, true)
    expect((await save(parsed, type(0, 'Edited'))).inner).toBe(line + TEL)
  })

  it('a picture in a field shifts no line, and its own line keeps its bytes when edited', async () => {
    const field = (inner: string) =>
      `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> INCLUDEPICTURE "a.png" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${inner}<w:r><w:fldChar w:fldCharType="end"/></w:r>`
    const parts = [
      paragraph(field(picture(1))),
      paragraph(picture(2) + text('Acme')),
      paragraph(picture(3) + text('Beta')),
      paragraph(field(picture(4)) + text('Name')),
      TEL,
    ]
    const parsed = await open(parts.join(''))
    for (const [line, changed] of [
      ['Acme', '[2]Acme!'],
      ['Beta', '[3]Beta!'],
    ] as const) {
      const { inner } = await save(parsed, type(lines(parsed).indexOf(line), `${line}!`))
      const expected = parts.map((p) => (p.includes(`>${line}<`) ? changed : flow(p)))
      expect(flow(inner)).toBe(expected.join(' / '))
      expect(inner).toContain(parts[0])
      expect(inner).toContain(parts[3])
    }
    const name = lines(parsed).indexOf('Name')
    expect(parsed.headerParas![name]!.locked).toBe(true)
    expect((await save(parsed, type(name, 'Lost'))).inner).toBe(parts.join(''))
  })

  it('an emoji beside a picture stays valid and in place when its line is edited', async () => {
    const emoji =
      '<mc:AlternateContent><mc:Choice Requires="w16se"><w16se:symEx xmlns:w16se="urn:x" w16se:font="Segoe UI Emoji" w16se:char="260E"/></mc:Choice><mc:Fallback><w:t>\u260E</w:t></mc:Fallback></mc:AlternateContent>'
    const font =
      '<w:rPr><mc:AlternateContent><mc:Choice Requires="w16se"/><mc:Fallback><w:rFonts w:ascii="Segoe UI Emoji"/></mc:Fallback></mc:AlternateContent></w:rPr>'
    const parsed = await open(
      paragraph(`${picture()}<w:r>${font}${emoji}</w:r>${text(' 555')}`) + TEL,
    )
    const { inner } = await save(parsed, type(0, ' 555!'))
    expect(inner).not.toMatch(/<w:rPr>(?:(?!<\/w:rPr>).)*<w:t>/)
    expect(inner.split(emoji)).toHaveLength(2)
    expect(flow(inner)).toBe('[1]\u260E 555! / Tel 1')
  })

  it('header text beside the watermark of a gallery control is written once', async () => {
    const mark =
      '<w:r><w:pict><v:shape id="PowerPlusWaterMarkObject1"><v:textpath string="DRAFT"/></v:shape></w:pict></w:r>'
    const parsed = await open(control(paragraph(mark + text('Acme'))) + TEL)
    const first = await save(parsed, type(0, 'Beta'))
    const { inner, doc } = await save(first.doc, type(0, 'Gamma'))
    expect(lines(doc)).toEqual(['Gamma', 'Tel 1'])
    expect(inner.match(/<v:textpath/g)).toHaveLength(1)
    expect(inner).toMatch(/^<w:sdt>/)
  })

  it('text in an inline shape is edited in the shape', async () => {
    const shape = (value: string) =>
      paragraph(
        `<w:r><w:drawing><wp:inline><a:graphic><a:graphicData><wps:wsp><wps:txbx><w:txbxContent>${paragraph(text(value))}</w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`,
      )
    // a box is written from its text only, so one with a picture keeps its bytes
    const pictured = shape('Box').replace(text('Box'), picture() + text('Box'))
    const locked = await open(pictured + TEL)
    expect(locked.headerParas![0]!.locked).toBe(true)
    expect((await save(locked, type(0, 'Lost'))).inner).toBe(pictured + TEL)

    const parsed = await open(shape('Box') + TEL)
    expect(lines(parsed)).toEqual(['Box', 'Tel 1'])
    const other = await save(parsed, type(1, 'Tel 2'))
    expect(other.inner.startsWith(shape('Box'))).toBe(true)
    const own = await save(parsed, type(0, 'Changed'))
    expect(lines(own.doc)).toEqual(['Changed', 'Tel 1'])
    expect(own.inner).not.toContain('Box')
    expect(own.inner.endsWith(TEL)).toBe(true)
  })

  it('a picture is never put inside an emoji', async () => {
    const parsed = await open(paragraph(text('\u{1F600}') + picture()) + TEL)
    const { inner } = await save(parsed, type(0, '\u{1F601}'))
    expect(inner).toContain('\u{1F601}')
  })

  it('a line in a bound content control loses the binding when edited, not before', async () => {
    const bound = control(TEL).replace('<w:picture/>', '<w:dataBinding w:xpath="/a"/>')
    const parsed = await open(bound + paragraph(text('Acme')))
    expect((await save(parsed, type(1, 'Beta'))).inner.startsWith(bound)).toBe(true)
    const { inner } = await save(parsed, type(0, 'Tel 2'))
    expect(inner).toMatch(/^<w:sdt><w:sdtPr><w:id w:val="9"\/><\/w:sdtPr>.*Tel 2/)
  })

  it('a bound control in a line loses the binding when its own text changes, not the text beside it', async () => {
    const binding = '<w:dataBinding w:xpath="/a"/>'
    const bound = control(text('Title')).replace('<w:picture/>', binding)
    const parsed = await open(paragraph(bound + text(' v1')) + TEL)
    const edit = (change: (title: Run, rest: Run) => Run[]) =>
      save(parsed, ([line, tel]) => [
        { ...line!, runs: change(line!.runs[0]!, line!.runs[1]!) },
        tel!,
      ])

    const beside = await edit((title, rest) => [title, { ...rest, text: ' v2' }])
    expect(beside.inner).toContain(binding)
    expect(lines(beside.doc)).toEqual(['Title v2', 'Tel 1'])

    // set_header_footer writes the whole line with its first run's formatting and control
    const whole = await save(parsed, type(0, 'Title v1!'))
    // a field put in the middle leaves the control's own characters as they were
    const cut = await edit((title, rest) => [
      { ...title, text: 'Ti' },
      { text: PAGE_MARK },
      { ...title, text: 'tle' },
      rest,
    ])
    for (const { inner } of [whole, cut]) {
      expect(inner).toContain('<w:sdtPr><w:id w:val="9"/></w:sdtPr>')
      expect(inner).not.toContain('<w:dataBinding')
    }
    expect(lines(whole.doc)).toEqual(['Title v1!', 'Tel 1'])
  })

  it('moved and new lines go in the order of the model', async () => {
    const parsed = await open(LOGO + paragraph(text('Mid')) + TEL)
    const { inner } = await save(parsed, ([a, b, c]) => [{ runs: [{ text: 'Top' }] }, c!, b!, a!])
    expect(flow(inner)).toBe('Top / Tel 1 / Mid / [1] Acme')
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
