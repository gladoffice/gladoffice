// SPDX-License-Identifier: Apache-2.0
// A citation in a footnote keeps its field code when the note's text is edited
// (docs/spec/docs-citation-fields.md, Notes).
import { describe, expect, it } from 'vitest'
import { buildNotesXml, parseNotesXml } from '../src/notes'

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const CODE =
  '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
  '<w:r><w:instrText xml:space="preserve"> ADDIN ZOTERO_ITEM CSL_CITATION {"citationID":"a1","properties":{"noteIndex":1}} </w:instrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="separate"/></w:r>'
const NOTES =
  `<w:footnotes xmlns:w="${W}">` +
  '<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>' +
  '<w:footnote w:id="1"><w:p><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>' +
  '<w:r><w:t xml:space="preserve"> </w:t></w:r>' +
  CODE +
  '<w:r><w:t>Jane Doe, Fields (2020), 12.</w:t></w:r>' +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:footnote></w:footnotes>'

describe('citations in notes', () => {
  it('editing the text of a note with a citation keeps its field code', () => {
    const notes = parseNotesXml(NOTES, 'footnote')
    const edited = notes.map((n) => ({ ...n, text: n.text.replace('12.', '12-14.') }))
    const xml = buildNotesXml('footnote', edited, NOTES)
    expect(xml).toContain(CODE)
    expect(xml).toContain('12-14.')
    expect(xml).toContain('<w:fldChar w:fldCharType="end"/>')
  })
})
