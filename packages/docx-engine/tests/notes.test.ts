// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  generateCaptionXml,
  generateIndexFieldXml,
  nextNoteId,
  parseDocx,
  saveDocx,
  type SaveBlock,
} from '../src/index'
import { buildDocx } from './helpers/build-docx'
import { withLeftOut } from '../src/glad/notes'
import { buildNotesXml, parseNoteSeparator, parseNotesXml } from '../src/notes'
import { standaloneNoteParagraphReader } from '../src/parse'

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'

const FOOTNOTES_XML =
  XML_DECL +
  '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  '<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>' +
  '<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>' +
  '<w:footnote w:id="2"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t>这是脚注正文</w:t></w:r></w:p></w:footnote>' +
  '</w:footnotes>'

const FOOTNOTE_P =
  '<w:p><w:r><w:t>正文</w:t></w:r>' +
  '<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="2"/></w:r>' +
  '<w:r><w:t>继续</w:t></w:r></w:p>'

const FOOTNOTES_REL =
  '<Relationship Id="rId40" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>'

async function buildFootnoteDocx(): Promise<Uint8Array> {
  return buildDocx({
    bodyXml: FOOTNOTE_P,
    extraRels: FOOTNOTES_REL,
    extraParts: [
      {
        path: 'word/footnotes.xml',
        xml: FOOTNOTES_XML,
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
      },
    ],
  })
}

const originalOrder = (doc: Awaited<ReturnType<typeof parseDocx>>): SaveBlock[] =>
  doc.blocks
    .filter((b) => !b.hidden && b.docxIndex !== null)
    .map((b) => ({ kind: 'original', docxIndex: b.docxIndex! }))

describe('single-quoted note attributes', () => {
  it('skips single-quoted separators and reads single-quoted ids', () => {
    const xml =
      XML_DECL +
      '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      "<w:footnote w:type='separator' w:id='-1'><w:p><w:r><w:separator/></w:r></w:p></w:footnote>" +
      "<w:footnote w:id='2'><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t>detail</w:t></w:r></w:p></w:footnote>" +
      '</w:footnotes>'
    const notes = parseNotesXml(xml, 'footnote', standaloneNoteParagraphReader())
    expect(notes.map((n) => [n.id, n.text])).toEqual([['2', 'detail']])
  })
})

describe('bookmarks inside notes', () => {
  it('joining footnote paragraphs closes a bookmark at its surviving start', () => {
    const start = '<w:bookmarkStart w:id="4" w:name="Noted"/>'
    const end = '<w:bookmarkEnd w:id="4"/>'
    const xml = FOOTNOTES_XML.replace(
      '这是脚注正文</w:t></w:r>',
      `A</w:t></w:r>${start}</w:p><w:p><w:r><w:t>B</w:t></w:r>${end}`,
    )
    expect(buildNotesXml('footnote', [{ id: '2', text: 'AB' }], xml)).toContain(start + end)
  })

  it('names the bookmarks that open in a note, and none on a note without one', () => {
    const xml =
      XML_DECL +
      '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:footnote w:id="2"><w:p><w:r><w:footnoteRef/></w:r><w:bookmarkStart w:id="4" w:name="Noted"/><w:r><w:t>first</w:t></w:r><w:bookmarkEnd w:id="4"/></w:p>' +
      "<w:p><w:bookmarkStart w:name='A&amp;B' w:id='5'/><w:bookmarkEnd w:id='5'/></w:p></w:footnote>" +
      '<w:footnote w:id="3"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t>second</w:t></w:r></w:p></w:footnote>' +
      '</w:footnotes>'
    const notes = parseNotesXml(xml, 'footnote', standaloneNoteParagraphReader())
    expect(notes.map((n) => n.bookmarks)).toEqual([['Noted', 'A&B'], undefined])
  })
})

describe('self-closing note entries', () => {
  it('does not swallow the next entry when an empty note is written as <w:footnote w:id="1"/>', () => {
    const xml =
      XML_DECL +
      '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:footnote w:id="1"/>' +
      '<w:footnote w:id="2"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t>second</w:t></w:r></w:p></w:footnote>' +
      '</w:footnotes>'
    const notes = parseNotesXml(xml, 'footnote', standaloneNoteParagraphReader())
    expect(notes.map((n) => [n.id, n.text])).toEqual([['2', 'second']])
  })
})

describe('Zotero fields inside notes', () => {
  it('flags notes whose body carries a Zotero citation field', () => {
    const zoteroNote =
      '<w:footnote w:id="3"><w:p><w:r><w:footnoteRef/></w:r>' +
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
      '<w:r><w:instrText xml:space="preserve"> ADDIN ZOTERO_ITEM CSL_CITATION {} </w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>(Doe 2020)</w:t></w:r>' +
      '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:footnote>'
    const cslNote = zoteroNote
      .replace('w:id="3"', 'w:id="4"')
      .replace('ADDIN ZOTERO_ITEM CSL_CITATION', 'ADDIN CSL_CITATION')
    const notes = parseNotesXml(
      FOOTNOTES_XML.replace('</w:footnotes>', zoteroNote + cslNote + '</w:footnotes>'),
      'footnote',
      standaloneNoteParagraphReader(),
    )
    expect(notes.map((note) => [note.id, note.zoteroField ?? false])).toEqual([
      ['2', false],
      ['3', true],
      ['4', true],
    ])
  })
})

it('a note lists the hidden and moved-away pieces of its text, which keeps them', () => {
  const run = (text: string, rPr = '') =>
    `<w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`
  const hidden = '<w:vanish/>'
  const xml = FOOTNOTES_XML.replace(
    '</w:footnotes>',
    `<w:footnote w:id="3"><w:p><w:r><w:footnoteRef/></w:r>${run(' FIRST', hidden)}${run(' Kept ')}` +
      `<w:moveFrom w:id="9" w:author="Ann">${run('MOVED')}</w:moveFrom></w:p>` +
      `<w:p>${run('Kept', hidden)}${run('Kept &amp; end')}</w:p>` +
      `<w:p><w:pPr><w:pStyle w:val="Secret"/></w:pPr>${run('STYLED')}</w:p></w:footnote></w:footnotes>`,
  )
  const styles = new Map([['Secret', { display: { vanish: true } }]])
  const [plain, mixed] = withLeftOut(parseNotesXml(xml, 'footnote'), xml, 'footnote', styles)
  expect(plain).not.toHaveProperty('leftOut')
  expect(mixed!.text).toBe('FIRST Kept MOVED\nKeptKept & end\nSTYLED')
  expect(mixed!.leftOut).toEqual([
    { text: 'FIRST', before: '', hidden: true },
    { text: 'MOVED', before: ' Kept ', hidden: false },
    { text: 'Kept', before: '\n', hidden: true },
    { text: 'STYLED', before: 't & end\n', hidden: true },
  ])
})

describe('footnotes / endnotes', () => {
  it('parses word/footnotes.xml and keeps the reference paragraph editable', async () => {
    const doc = await parseDocx(await buildFootnoteDocx())
    expect(doc.footnotes).toMatchObject([{ id: '2', text: '\u8fd9\u662f\u811a\u6ce8\u6b63\u6587' }])
    expect(doc.endnotes).toEqual([])
    const p = doc.blocks[0]
    expect(p.type).toBe('paragraph')
    expect(p.runs).toEqual([
      { text: '正文' },
      {
        text: '1',
        noteRef: { kind: 'footnote', id: '2' },
        rawRPr: '<w:rPr><w:vertAlign w:val="superscript"/></w:rPr>',
      },
      { text: '继续' },
    ])
  })

  it('an edit to the paragraph keeps the reference run its own rPr', async () => {
    // genoffice#2005: a rebuilt paragraph used to emit the marker as a bare superscript
    const STYLED_REF_P =
      '<w:p><w:r><w:t xml:space="preserve">The court held so. </w:t></w:r>' +
      '<w:r><w:t>.</w:t></w:r>' +
      '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/>' +
      '<w:rFonts w:ascii="Palatino Linotype" w:hAnsi="Palatino Linotype"/>' +
      '<w:color w:val="000000"/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr>' +
      '<w:footnoteReference w:id="2"/></w:r></w:p>'
    const bytes = await buildDocx({
      bodyXml: STYLED_REF_P,
      extraRels: FOOTNOTES_REL,
      extraParts: [
        {
          path: 'word/footnotes.xml',
          xml: FOOTNOTES_XML,
          contentType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
        },
      ],
    })
    const doc = await parseDocx(bytes)
    const p = doc.blocks[0]
    const runs = p.runs ?? []
    const refRun = runs.find((r) => r.noteRef)
    expect(refRun?.rawRPr).toContain('w:rStyle w:val="FootnoteReference"')
    // now rebuild the paragraph: the first run's text changes, the marker must not
    runs[0] = { ...runs[0], text: 'The court held that. ' }
    const out = await saveDocx(doc, [{ kind: 'generated', block: { type: 'paragraph', runs } }])
    const xml = await (await JSZip.loadAsync(out)).file('word/document.xml')!.async('string')
    const at = xml.indexOf('<w:footnoteReference')
    const refRunXml = xml.slice(xml.lastIndexOf('<w:r>', at), xml.indexOf('</w:r>', at) + 6)
    expect(refRunXml).toContain('<w:footnoteReference')
    expect(refRunXml).toContain('<w:rStyle w:val="FootnoteReference"/>')
    expect(refRunXml).toContain('w:ascii="Palatino Linotype"')
    expect(refRunXml).toContain('<w:color w:val="000000"/>')
    expect(refRunXml).toContain('<w:sz w:val="26"/>')
  })

  it('adding a note keeps the untouched rich footnote entry byte-identical (surgical rebuild)', async () => {
    // Existing footnote with rich formatting (bold run): after adding a new footnote and
    // regenerating the part, the original entry keeps its bytes
    const RICH_FOOTNOTES =
      XML_DECL +
      '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>' +
      '<w:footnote w:id="2"><w:p><w:r><w:footnoteRef/></w:r>' +
      '<w:r><w:rPr><w:b/><w:color w:val="C00000"/></w:rPr><w:t>加粗红字脚注</w:t></w:r></w:p></w:footnote>' +
      '</w:footnotes>'
    const bytes = await buildDocx({
      bodyXml: FOOTNOTE_P + '<w:p><w:r><w:footnoteReference w:id="3"/></w:r></w:p>',
      extraRels: FOOTNOTES_REL,
      extraParts: [
        {
          path: 'word/footnotes.xml',
          xml: RICH_FOOTNOTES,
          contentType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
        },
      ],
    })
    const doc = await parseDocx(bytes)
    const out = await saveDocx(doc, originalOrder(doc), {
      footnotes: [...doc.footnotes, { id: '3', text: '新脚注' }],
    })
    const fnXml = await (await JSZip.loadAsync(out)).file('word/footnotes.xml')!.async('string')
    // Before the surgical fix: the original entry was rebuilt as plain text, losing
    // <w:b/> and the color
    expect(fnXml).toContain(
      '<w:footnote w:id="2"><w:p><w:r><w:footnoteRef/></w:r>' +
        '<w:r><w:rPr><w:b/><w:color w:val="C00000"/></w:rPr><w:t>加粗红字脚注</w:t></w:r></w:p></w:footnote>',
    )
    expect(fnXml).toContain('新脚注')
  })

  it('a hidden note mark stays hidden when its paragraph is edited', async () => {
    const doc = await parseDocx(await buildFootnoteDocx())
    const noteRef = { kind: 'footnote' as const, id: '2', hidden: true as const }
    const runs = [{ text: 'Edited' }, { text: '1', noteRef }]
    const out = await saveDocx(doc, [{ kind: 'generated', block: { type: 'paragraph', runs } }], {})
    const rawRPr = '<w:rPr><w:vanish/><w:vertAlign w:val="superscript"/></w:rPr>'
    expect((await parseDocx(out)).blocks[0]!.runs).toEqual([runs[0], { ...runs[1], rawRPr }])
  })

  it('untouched footnote paragraphs still save byte-identical', async () => {
    const bytes = await buildFootnoteDocx()
    const doc = await parseDocx(bytes)
    const out = await saveDocx(doc, originalOrder(doc))
    expect(out).toBe(doc.internal.originalBytes)
  })

  it('regenerates footnotes.xml preserving separators, and round-trips a new note', async () => {
    const doc = await parseDocx(await buildFootnoteDocx())
    const newId = nextNoteId(doc.footnotes)
    expect(newId).toBe('3')
    const notes = [...doc.footnotes, { id: newId, text: '新脚注' }]
    const out = await saveDocx(
      doc,
      [
        ...originalOrder(doc),
        {
          kind: 'generated',
          block: {
            type: 'paragraph',
            runs: [{ text: '新段落' }, { text: '2', noteRef: { kind: 'footnote', id: newId } }],
          },
        },
      ],
      { footnotes: notes },
    )
    const zip = await JSZip.loadAsync(out)
    const fnXml = await zip.file('word/footnotes.xml')!.async('string')
    expect(fnXml).toContain('w:type="separator"')
    expect(fnXml).toContain('新脚注')

    const reparsed = await parseDocx(out)
    expect(reparsed.footnotes).toMatchObject([
      { id: '2', text: '这是脚注正文' },
      { id: '3', text: '新脚注' },
    ])
    const last = reparsed.blocks.filter((b) => !b.hidden).at(-1)!
    expect(last.runs).toEqual([
      { text: '新段落' },
      {
        text: '2',
        noteRef: { kind: 'footnote', id: '3' },
        rawRPr: '<w:rPr><w:vertAlign w:val="superscript"/></w:rPr>',
      },
    ])
  })

  it('creates word/endnotes.xml with rel + content type when the part is missing', async () => {
    const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>正文</w:t></w:r></w:p>' })
    const doc = await parseDocx(bytes)
    const out = await saveDocx(
      doc,
      [
        {
          kind: 'generated',
          block: {
            type: 'paragraph',
            runs: [{ text: '正文' }, { text: '1', noteRef: { kind: 'endnote', id: '2' } }],
          },
        },
      ],
      { endnotes: [{ id: '2', text: '尾注内容' }] },
    )
    const zip = await JSZip.loadAsync(out)
    const enXml = await zip.file('word/endnotes.xml')!.async('string')
    expect(enXml).toContain('尾注内容')
    expect(enXml).toContain('w:type="separator"')
    const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
    expect(rels).toContain('endnotes.xml')
    const ct = await zip.file('[Content_Types].xml')!.async('string')
    expect(ct).toContain('/word/endnotes.xml')

    const reparsed = await parseDocx(out)
    expect(reparsed.endnotes).toMatchObject([{ id: '2', text: '\u5c3e\u6ce8\u5185\u5bb9' }])
    expect(reparsed.blocks[0].runs).toEqual([
      { text: '正文' },
      {
        text: '1',
        noteRef: { kind: 'endnote', id: '2' },
        rawRPr: '<w:rPr><w:vertAlign w:val="superscript"/></w:rPr>',
      },
    ])
  })
})

describe('note ids on save (docs-source-roundtrip.md, Writer hygiene)', () => {
  const NOTES_XML =
    XML_DECL +
    '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>' +
    '<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>' +
    '<w:footnote w:id="1"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t>first written</w:t></w:r></w:p></w:footnote>' +
    '<w:footnote w:id="2"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t>second written</w:t></w:r></w:p></w:footnote>' +
    '</w:footnotes>'
  const ref = (id: string) =>
    `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="${id}"/></w:r>`
  const build = (body: string) =>
    buildDocx({
      bodyXml: body,
      extraRels: FOOTNOTES_REL,
      extraParts: [
        {
          path: 'word/footnotes.xml',
          xml: NOTES_XML,
          contentType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
        },
      ],
    })
  const refIds = (xml: string) =>
    [...xml.matchAll(/<w:footnoteReference w:id="(-?\d+)"/g)].map((m) => m[1])

  const separators = NOTES_XML.slice(0, NOTES_XML.indexOf('<w:footnote w:id="1"'))
    .replace('w:id="0"', 'w:id="1"')
    .replace('w:id="-1"', 'w:id="0"')

  for (const kind of ['footnote', 'endnote'] as const) {
    it('new notes follow both separators', async () => {
      const key = `${kind}s` as const
      const path = `word/${key}.xml`
      const doc = await parseDocx(
        await buildDocx({
          bodyXml: '<w:p/>',
          extraRels: FOOTNOTES_REL.replaceAll('footnote', kind),
          extraParts: [
            {
              path,
              xml: (separators + '</w:footnotes>').replaceAll('footnote', kind),
              contentType: `application/vnd.openxmlformats-officedocument.wordprocessingml.${key}+xml`,
            },
          ],
        }),
      )
      const id = nextNoteId(doc[key], doc.separatorIds?.[kind])
      const out = await saveDocx(
        doc,
        [
          {
            kind: 'generated',
            block: { type: 'paragraph', runs: [{ text: '1', noteRef: { kind, id } }] },
          },
        ],
        { [key]: [{ id, text: 'Source' }] },
      )
      const zip = await JSZip.loadAsync(out)
      expect(await zip.file(path)!.async('string')).toContain(`<w:${kind} w:id="2">`)
      expect(await zip.file('word/document.xml')!.async('string')).toContain(
        `<w:${kind}Reference w:id="2"`,
      )
      expect(id).toBe('2')
    })
  }
  it('saving repairs a separator collision and its reference', async () => {
    const zip = await JSZip.loadAsync(await build(`<w:p>${ref('1')}${ref('2')}</w:p>`))
    zip.file(
      'word/footnotes.xml',
      separators + NOTES_XML.slice(NOTES_XML.indexOf('<w:footnote w:id="1"')),
    )
    const doc = await parseDocx(await zip.generateAsync({ type: 'uint8array' }))
    const out = await saveDocx(doc, originalOrder(doc))
    const saved = await JSZip.loadAsync(out)
    expect(refIds(await saved.file('word/document.xml')!.async('string'))).toEqual(['2', '3'])
    expect((await parseDocx(out)).footnotes).toMatchObject([
      { id: '2', text: 'first written' },
      { id: '3', text: 'second written' },
    ])
  })

  it('notes are numbered in reference order on save', async () => {
    // the note with id 2 is referenced first, as after inserting a note before an older one
    const doc = await parseDocx(
      await build(
        `<w:p><w:r><w:t>a</w:t></w:r>${ref('2')}</w:p><w:p><w:r><w:t>b</w:t></w:r>${ref('1')}</w:p>`,
      ),
    )
    const out = await saveDocx(doc, originalOrder(doc), { footnotes: [...doc.footnotes] })
    const zip = await JSZip.loadAsync(out)
    const body = await zip.file('word/document.xml')!.async('string')
    expect(refIds(body)).toEqual(['1', '2'])
    const reparsed = await parseDocx(out)
    expect(reparsed.footnotes.map((n) => [n.id, n.text])).toEqual([
      ['1', 'second written'],
      ['2', 'first written'],
    ])
    const part = await zip.file('word/footnotes.xml')!.async('string')
    expect(part).toContain('<w:footnote w:type="separator" w:id="-1">')
    expect(part).toContain('<w:footnote w:type="continuationSeparator" w:id="0">')
    // the entries keep their own markup, only the id changes
    expect(part).toContain(
      '<w:footnote w:id="1"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t>second written</w:t></w:r></w:p></w:footnote>',
    )
  })

  it('notes already in reference order keep their ids and the part its bytes', async () => {
    const bytes = await build(
      `<w:p><w:r><w:t>a</w:t></w:r>${ref('1')}</w:p><w:p><w:r><w:t>b</w:t></w:r>${ref('2')}</w:p>`,
    )
    const doc = await parseDocx(bytes)
    const out = await saveDocx(
      doc,
      [
        ...originalOrder(doc),
        { kind: 'generated', block: { type: 'paragraph', runs: [{ text: 'new' }] } },
      ],
      { footnotes: [...doc.footnotes] },
    )
    const zip = await JSZip.loadAsync(out)
    expect(await zip.file('word/footnotes.xml')!.async('string')).toBe(NOTES_XML)
    expect(refIds(await zip.file('word/document.xml')!.async('string'))).toEqual(['1', '2'])
  })
})

describe('index entries (XE)', () => {
  const XE_P =
    '<w:p><w:r><w:t>人工智能是研究热点</w:t></w:r>' +
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
    '<w:r><w:instrText xml:space="preserve"> XE "人工智能" </w:instrText></w:r>' +
    '<w:r><w:fldChar w:fldCharType="end"/></w:r>' +
    '<w:r><w:t>,继续。</w:t></w:r></w:p>'

  it('keeps XE-only field paragraphs editable and parses the term', async () => {
    const doc = await parseDocx(await buildDocx({ bodyXml: XE_P }))
    const p = doc.blocks[0]
    expect(p.type).toBe('paragraph')
    expect(p.runs).toEqual([
      { text: '人工智能是研究热点' },
      { text: '', xeTerm: '人工智能' },
      { text: ',继续。' },
    ])
  })

  it('regenerates the XE field when the paragraph is edited', async () => {
    const bytes = await buildDocx({ bodyXml: XE_P })
    const doc = await parseDocx(bytes)
    const out = await saveDocx(doc, [
      {
        kind: 'generated',
        block: {
          type: 'paragraph',
          runs: [{ text: '改过的文本' }, { text: '', xeTerm: '人工智能' }],
        },
      },
    ])
    const reparsed = await parseDocx(out)
    expect(reparsed.blocks[0].runs).toEqual([
      { text: '改过的文本' },
      { text: '', xeTerm: '人工智能' },
    ])
  })

  it('PAGE field paragraphs collapse into an editable inline field (no longer whole-paragraph protected)', async () => {
    const doc = await parseDocx(
      await buildDocx({
        bodyXml:
          '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r>' +
          '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>',
      }),
    )
    expect(doc.blocks[0].type).toBe('paragraph')
    expect(doc.blocks[0].runs?.[0]?.instrField).toBe('PAGE')
  })

  it('generateIndexFieldXml sorts, dedupes and wraps in one INDEX field, dirty for want of pages', () => {
    const paras = generateIndexFieldXml(['术语B', '术语A', '术语A'])
    expect(paras).toHaveLength(2)
    expect(paras[0]).toContain('fldCharType="begin" w:dirty="true"')
    expect(paras[0]).toContain('INDEX')
    expect(paras[0]).toContain('术语A')
    expect(paras[1]).toContain('术语B')
    expect(paras[1]).toContain('fldCharType="end"')
  })
})

describe('captions', () => {
  it('generateCaptionXml emits a SEQ field with its number as the result, unmarked', () => {
    const xml = generateCaptionXml('图', 3, '系统架构')
    expect(xml).toContain(' SEQ 图 \\* ARABIC ')
    expect(xml).not.toContain('w:dirty')
    expect(xml).toContain('<w:t>3</w:t>')
    // a number that is only a guess is left for Word to renumber
    expect(generateCaptionXml('Figure', 3, '', { dirty: true })).toContain(
      '<w:fldChar w:fldCharType="begin" w:dirty="true"/>',
    )
    expect(xml).toContain('系统架构')
  })

  it('caption paragraphs parse as protected SEQ field blocks with visible text', async () => {
    const doc = await parseDocx(await buildDocx({ bodyXml: generateCaptionXml('图', 1, '测试') }))
    const p = doc.blocks[0]
    expect(p.type).toBe('passthrough')
    expect(p.fieldDisplay).toEqual({
      kind: 'text',
      left: '图 1 测试',
      szHalfPoints: 18,
      align: 'center',
      // the SEQ result is its own (field) run
      runs: ['图 ', '1', ' 测试'].map((text) => ({ text, color: '44546A', sizeHalfPoints: 18 })),
      spaceBeforeTwips: 80,
      spaceAfterTwips: 200,
    })
  })
})

describe('rich-text footnote display runs', () => {
  it('parses bold/italic/color/size runs; plain-text footnotes resolve to bare runs', async () => {
    const footnotesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>' +
      '<w:footnote w:id="1"><w:p>' +
      '<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>' +
      '<w:r><w:t xml:space="preserve"> 见</w:t></w:r>' +
      '<w:r><w:rPr><w:b/><w:color w:val="c00000"/></w:rPr><w:t>重要文献</w:t></w:r>' +
      '<w:r><w:rPr><w:i/><w:sz w:val="16"/></w:rPr><w:t>(斜体小字)</w:t></w:r>' +
      '</w:p></w:footnote>' +
      '<w:footnote w:id="2"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t>纯文本</w:t></w:r></w:p></w:footnote>' +
      '</w:footnotes>'
    const { parseNotesXml } = await import('../src/notes')
    const { standaloneNoteParagraphReader } = await import('../src/parse')
    const notes = parseNotesXml(footnotesXml, 'footnote', standaloneNoteParagraphReader())
    expect(notes).toHaveLength(2)
    const rich = notes[0]
    expect(rich.richParas?.[0]).toEqual([
      { text: '见' },
      { text: '重要文献', bold: true, color: 'C00000' },
      { text: '(斜体小字)', italic: true, sizeHalfPoints: 16 },
    ])
    expect(notes[1].richParas).toEqual([[{ text: '\u7eaf\u6587\u672c' }]])
    expect(notes[1].text).toBe('纯文本')
  })

  it('recovers the direct Latin font of a run (w:ascii only, a lone w:hAnsi inherits); font alone makes the note rich', async () => {
    const footnotesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:footnote w:id="1"><w:p>' +
      '<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="18"/></w:rPr><w:footnoteRef/></w:r>' +
      '<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve"> Source ANSD</w:t></w:r>' +
      '<w:r><w:rPr><w:rFonts w:hAnsi="Garamond" w:eastAsia="MS Mincho"/></w:rPr><w:t>, 2023</w:t></w:r>' +
      '</w:p></w:footnote>' +
      '<w:footnote w:id="2"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:rPr><w:rFonts w:ascii="Arial"/></w:rPr><w:t>font only</w:t></w:r></w:p></w:footnote>' +
      '</w:footnotes>'
    const { parseNotesXml } = await import('../src/notes')
    const { standaloneNoteParagraphReader } = await import('../src/parse')
    const notes = parseNotesXml(footnotesXml, 'footnote', standaloneNoteParagraphReader())
    expect(notes[0].richParas?.[0]).toEqual([
      { text: 'Source ANSD', sizeHalfPoints: 18, fontAscii: 'Times New Roman' },
      { text: ', 2023' },
    ])
    expect(notes[1].richParas?.[0]).toEqual([{ text: 'font only', fontAscii: 'Arial' }])
  })

  it('does not bold runs whose b/i carry off, uppercase, or single-quoted falsy vals', async () => {
    const footnotesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:footnote w:id="1"><w:p>' +
      '<w:r><w:rPr><w:b w:val="off"/></w:rPr><w:t>plain1</w:t></w:r>' +
      '<w:r><w:rPr><w:b w:val="OFF"/></w:rPr><w:t>plain2</w:t></w:r>' +
      `<w:r><w:rPr><w:b w:val='false'/></w:rPr><w:t>plain3</w:t></w:r>` +
      '<w:r><w:rPr><w:b/></w:rPr><w:t>bold</w:t></w:r>' +
      '</w:p></w:footnote>' +
      '</w:footnotes>'
    const { parseNotesXml } = await import('../src/notes')
    const { standaloneNoteParagraphReader } = await import('../src/parse')
    const notes = parseNotesXml(footnotesXml, 'footnote', standaloneNoteParagraphReader())
    expect(notes[0].richParas?.[0]).toEqual([
      { text: 'plain1' },
      { text: 'plain2' },
      { text: 'plain3' },
      { text: 'bold', bold: true },
    ])
  })

  it('flags notes without a self-reference mark run (Word renders those entries numberless)', async () => {
    const endnotesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:endnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:endnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:endnote>' +
      '<w:endnote w:id="1"><w:p><w:pPr><w:pStyle w:val="ad"/></w:pPr></w:p></w:endnote>' +
      '<w:endnote w:id="2"><w:p><w:r><w:t>text without ref mark</w:t></w:r></w:p></w:endnote>' +
      '<w:endnote w:id="3"><w:p><w:r><w:endnoteRef/></w:r><w:r><w:t>normal</w:t></w:r></w:p></w:endnote>' +
      '</w:endnotes>'
    const { parseNotesXml } = await import('../src/notes')
    const { standaloneNoteParagraphReader } = await import('../src/parse')
    const notes = parseNotesXml(endnotesXml, 'endnote', standaloneNoteParagraphReader())
    expect(notes.map((n) => n.noRefMark)).toEqual([true, true, undefined])
  })

  it('recognises the spaced / paired ref-mark forms other producers write', async () => {
    // Open XML SDK & .NET XmlWriter emit "<w:footnoteRef />"; some writers pair the tag.
    const footnotesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:footnote w:id="1"><w:p><w:r><w:footnoteRef /></w:r><w:r><w:t>spaced</w:t></w:r></w:p></w:footnote>' +
      '<w:footnote w:id="2"><w:p><w:r><w:footnoteRef></w:footnoteRef></w:r><w:r><w:t>paired</w:t></w:r></w:p></w:footnote>' +
      '<w:footnote w:id="3"><w:p><w:r><w:footnoteReference w:id="1"/></w:r><w:r><w:t>only a cross-ref</w:t></w:r></w:p></w:footnote>' +
      '</w:footnotes>'
    const { parseNotesXml } = await import('../src/notes')
    const { standaloneNoteParagraphReader } = await import('../src/parse')
    const notes = parseNotesXml(footnotesXml, 'footnote', standaloneNoteParagraphReader())
    expect(notes.map((n) => n.noRefMark)).toEqual([undefined, undefined, true])
    // the ref-mark run is still dropped from the display text
    expect(notes.map((n) => n.text)).toEqual(['spaced', 'paired', 'only a cross-ref'])
  })

  it('keeps a spaced self-closing <w:p/> as its own (empty) paragraph', () => {
    // the same producers write an empty note paragraph as <w:p w:rsidR="..."/>
    const footnotesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:footnote w:id="1">' +
      '<w:p w:rsidR="00AB1234" w:rsidRDefault="00AB1234"/>' +
      '<w:p><w:r><w:footnoteRef/></w:r>' +
      '<w:r><w:rPr><w:b/></w:rPr><w:t>bold tail</w:t></w:r></w:p>' +
      '</w:footnote>' +
      '</w:footnotes>'
    const notes = parseNotesXml(footnotesXml, 'footnote', standaloneNoteParagraphReader())
    expect(notes[0].richParas).toEqual([[], [{ text: 'bold tail', bold: true }]])
  })

  it('serializes richParas runs with size/font formatting for fresh notes (P17)', async () => {
    const { buildNotesXml, parseNotesXml } = await import('../src/notes')
    const xml = buildNotesXml(
      'footnote',
      [
        {
          id: '201',
          text: 'small note tail',
          richParas: [
            [
              { text: 'small note', sizeHalfPoints: 16, fontAscii: 'Arial', bold: true },
              { text: ' tail', sizeHalfPoints: 16, color: '1F4E79' },
            ],
          ],
        },
      ],
      null,
    )
    expect(xml).toContain('<w:sz w:val="16"/>')
    expect(xml).toContain('w:ascii="Arial"')
    expect(xml).toContain('<w:b/>')
    expect(xml).toContain('<w:color w:val="1F4E79"/>')
    // the self-reference mark + spacer shrink to the note's own size
    expect(xml).toContain('<w:vertAlign w:val="superscript"/><w:sz w:val="16"/>')
    // rich rebuilds pin single spacing so template docDefaults cannot inflate the area
    expect(xml).toContain('<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>')
    const notes = parseNotesXml(xml, 'footnote', standaloneNoteParagraphReader())
    expect(notes[0]!.text).toBe('small note tail')
    expect(notes[0]!.richParas?.[0]).toEqual([
      { text: 'small note', bold: true, sizeHalfPoints: 16, fontAscii: 'Arial' },
      { text: ' tail', color: '1F4E79', sizeHalfPoints: 16 },
    ])
  })

  it('decodes numeric char refs in note display text like the body path does', async () => {
    const footnotesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:footnote w:id="1"><w:p><w:r><w:footnoteRef/></w:r>' +
      '<w:r><w:t>A &#8212; B</w:t></w:r></w:p></w:footnote>' +
      '</w:footnotes>'
    const { parseNotesXml } = await import('../src/notes')
    const { standaloneNoteParagraphReader } = await import('../src/parse')
    const notes = parseNotesXml(footnotesXml, 'footnote', standaloneNoteParagraphReader())
    expect(notes).toHaveLength(1)
    expect(notes[0]!.text).toBe('A — B')
  })
})

describe('separator paragraph', () => {
  const part = (sep: string) =>
    XML_DECL +
    '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:footnote w:type="separator" w:id="-1"><w:p>${sep}<w:r><w:separator/></w:r></w:p></w:footnote>` +
    '<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:pPr><w:spacing w:before="900"/></w:pPr><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>' +
    '<w:footnote w:id="1"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t>note</w:t></w:r></w:p></w:footnote>' +
    '</w:footnotes>'

  it('reads the separator entry\u2019s own paragraph spacing, not the continuation separator\u2019s', () => {
    const sep = parseNoteSeparator(
      part('<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>'),
      'footnote',
      standaloneNoteParagraphReader(),
    )
    expect(sep![0].spacing).toMatchObject({ afterTwips: 0, lineRule: 'auto', lineRawTwips: 240 })
    expect(sep![0].styleId).toBeUndefined()
  })

  it('a bare separator paragraph resolves through the defaults like any note paragraph', () => {
    const sep = parseNoteSeparator(part(''), 'footnote', standaloneNoteParagraphReader())
    expect(sep).toHaveLength(1)
    expect(sep![0].spacing?.lineRawTwips).toBeUndefined()
  })

  it('does not read a self-closing separator entry as the opener of the next entry', () => {
    const xml =
      XML_DECL +
      '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:footnote w:type="separator" w:id="-1"/>' +
      '<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:pPr><w:spacing w:before="900"/></w:pPr><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>' +
      '</w:footnotes>'
    expect(parseNoteSeparator(xml, 'footnote', standaloneNoteParagraphReader())).toBeUndefined()
  })

  it('is absent when the part has no separator entry', () => {
    const xml =
      XML_DECL +
      '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:footnote w:id="1"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t>note</w:t></w:r></w:p></w:footnote>' +
      '</w:footnotes>'
    expect(parseNoteSeparator(xml, 'footnote', standaloneNoteParagraphReader())).toBeUndefined()
  })
})

describe('a note whose number sits inside its text', () => {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
  const ref = '<w:rPr><w:vertAlign w:val="superscript"/></w:rPr>'
  const note = (pPr: string, body: string) =>
    `<w:footnotes ${W}><w:footnote w:id="2"><w:p><w:pPr>${pPr}</w:pPr>${body}</w:p></w:footnote></w:footnotes>`
  const bracketed =
    `<w:r>${ref}<w:t>(</w:t></w:r><w:r>${ref}<w:footnoteRef/></w:r>` +
    `<w:r>${ref}<w:t>)</w:t></w:r><w:r><w:t xml:space="preserve"> text</w:t></w:r>`

  it('keeps the number between its brackets and the brackets superscript', () => {
    const [parsed] = parseNotesXml(
      note('<w:bidi/>', bracketed),
      'footnote',
      standaloneNoteParagraphReader(),
    )
    expect(parsed.bidi).toBe(true)
    expect(parsed.richParas?.[0]).toEqual([
      { text: '(', vertAlign: 'superscript' },
      { text: '', refMark: true },
      { text: ')', vertAlign: 'superscript' },
      { text: ' text' },
    ])
  })

  it('leaves a note that opens with its number as it was', () => {
    const [parsed] = parseNotesXml(
      note('', `<w:r>${ref}<w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> text</w:t></w:r>`),
      'footnote',
      standaloneNoteParagraphReader(),
    )
    expect(parsed.bidi).toBeUndefined()
    expect(parsed.richParas?.[0]).toEqual([{ text: 'text' }])
  })
})
