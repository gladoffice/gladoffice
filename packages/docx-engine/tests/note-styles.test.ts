// SPDX-License-Identifier: Apache-2.0
/**
 * Character styles and indents inside footnotes (docs/spec/docs-word-fidelity.md, section 5;
 * corpus footnote-hyperlink, footnote_spacing_hanging_para).
 */
import { describe, expect, it } from 'vitest'
import { parseDocx } from '../src/index'
import { buildNotesXml } from '../src/notes'
import { buildDocx } from './helpers/build-docx'

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'

function footnotesXml(entryBody: string): string {
  return (
    XML_DECL +
    '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>' +
    `<w:footnote w:id="1">${entryBody}</w:footnote>` +
    '</w:footnotes>'
  )
}

async function parseWithNote(entryBody: string) {
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:r><w:t>Body</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr>' +
      '<w:footnoteReference w:id="1"/></w:r></w:p>',
    extraStylesXml:
      '<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/>' +
      '<w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720" w:hanging="720"/></w:pPr>' +
      '<w:rPr><w:sz w:val="20"/></w:rPr></w:style>',
    extraRels:
      '<Relationship Id="rId40" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>' +
      '<Relationship Id="rId41" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/" TargetMode="External"/>',
    extraParts: [
      {
        path: 'word/footnotes.xml',
        xml: footnotesXml(entryBody),
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
      },
    ],
  })
  const doc = await parseDocx(bytes)
  return doc.footnotes!.find((n) => n.id === '1')!
}

const REF_RUN = '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r>'

describe('footnote character styles and indents', () => {
  it('a hidden run of a note is marked, and a rebuilt note keeps it hidden', async () => {
    const note = await parseWithNote(
      `<w:p>${REF_RUN}<w:r><w:t>Seen</w:t></w:r>` +
        '<w:r><w:rPr><w:vanish/></w:rPr><w:t>secret</w:t></w:r></w:p>',
    )
    expect(note.richParas![0]!.map(({ text, hidden }) => [text, hidden])).toEqual([
      ['Seen', undefined],
      ['secret', true],
    ])
    const xml = buildNotesXml('footnote', [note], null)
    expect(xml).toMatch(/<w:vanish\/>(?:(?!<w:t ).)*<w:t [^>]*>secret</)
  })

  it('a note run takes its character style (Hyperlink is underlined and blue)', async () => {
    const note = await parseWithNote(
      '<w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr>' +
        REF_RUN +
        '<w:r><w:t xml:space="preserve"> </w:t></w:r>' +
        '<w:hyperlink r:id="rId41"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/></w:rPr>' +
        '<w:t>Example</w:t></w:r></w:hyperlink></w:p>',
    )
    expect(note.text).toBe('Example')
    const run = note.richParas?.[0]?.find((r) => r.text === 'Example')
    expect(run?.underline).toBe(true)
    expect(run?.color).toBe('0563C1')
  })

  it("a run's own properties win over its character style", async () => {
    const note = await parseWithNote(
      '<w:p>' +
        REF_RUN +
        '<w:r><w:rPr><w:rStyle w:val="Hyperlink"/><w:color w:val="FF0000"/><w:u w:val="none"/></w:rPr>' +
        '<w:t>Plain</w:t></w:r></w:p>',
    )
    const run = note.richParas?.[0]?.find((r) => r.text === 'Plain')
    expect(run?.underline).toBeFalsy()
    expect(run?.color).toBe('FF0000')
  })

  it('a note keeps the direct indent of its paragraph', async () => {
    const note = await parseWithNote(
      '<w:p><w:pPr><w:pStyle w:val="FootnoteText"/><w:ind w:left="360" w:hanging="180"/></w:pPr>' +
        REF_RUN +
        '<w:r><w:t>Indented</w:t></w:r></w:p>',
    )
    expect(note.styleId).toBe('FootnoteText')
    expect(note.indent).toEqual({ leftTwips: 360, firstLineTwips: -180 })
  })

  it('a tracked-deleted note keeps its text, struck through', async () => {
    const note = await parseWithNote(
      '<w:p><w:del w:id="5" w:author="A">' +
        REF_RUN +
        '<w:r><w:delText xml:space="preserve"> </w:delText></w:r>' +
        '<w:r><w:delText>Aug.</w:delText></w:r></w:del></w:p>',
    )
    // the editable text holds live text only; the display runs show the deletion
    expect(note.text).toBe('')
    expect(note.richParas?.[0]).toEqual([
      expect.objectContaining({ text: 'Aug.', del: { id: '5', author: 'A' } }),
    ])
  })
})
