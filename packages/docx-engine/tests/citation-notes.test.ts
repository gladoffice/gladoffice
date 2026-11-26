// SPDX-License-Identifier: Apache-2.0
// A citation in a footnote keeps its field code when the note's text is edited
// (docs/spec/docs-citation-fields.md, Notes).
import { describe, expect, it } from 'vitest'
import { buildNotesXml, parseNotesXml } from '../src/notes'

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const ZOTERO =
  '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
  '<w:r><w:instrText xml:space="preserve"> ADDIN ZOTERO_ITEM CSL_CITATION {"citationID":"a1","properties":{"noteIndex":1}} </w:instrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
  '<w:r><w:t>Jane Doe, Fields (2020), 12.</w:t></w:r>' +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
const ENDNOTE =
  '<w:r><w:fldChar w:fldCharType="begin"><w:fldData xml:space="preserve">PEVuZE5vdGU+PC9FbmROb3RlPg==</w:fldData></w:fldChar></w:r>' +
  '<w:r><w:instrText xml:space="preserve"> ADDIN EN.CITE </w:instrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="begin"><w:fldData xml:space="preserve">PEVuZE5vdGU+PC9FbmROb3RlPg==</w:fldData></w:fldChar></w:r>' +
  '<w:r><w:instrText xml:space="preserve"> ADDIN EN.CITE.DATA </w:instrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r>' +
  '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
  '<w:r><w:t>Roe 2019</w:t></w:r>' +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
const REF =
  '<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>' +
  '<w:r><w:t xml:space="preserve"> </w:t></w:r>'
const NOTES =
  `<w:footnotes xmlns:w="${W}">` +
  '<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>' +
  `<w:footnote w:id="1"><w:p>${REF}${ZOTERO}</w:p>` +
  '<w:p><w:r><w:t>A comment between the sources.</w:t></w:r></w:p>' +
  `<w:p><w:r><w:t xml:space="preserve">See also </w:t></w:r>${ENDNOTE}<w:r><w:t>.</w:t></w:r></w:p>` +
  '</w:footnote></w:footnotes>'

/** the note's text after `edit`, saved and the citations checked byte for byte */
function save(edit: (text: string) => string): string {
  const notes = parseNotesXml(NOTES, 'footnote')
  const edited = notes.map((n) => ({ ...n, text: edit(n.text) }))
  return buildNotesXml('footnote', edited, NOTES)
}

describe('citations in notes', () => {
  it('editing the text of a note with a citation keeps its field code', () => {
    const xml = save((t) => t.replace('12.', '12-14.'))
    // the changed text is patched in its own w:t; the code around it is as it was
    expect(xml).toContain(ZOTERO.slice(0, ZOTERO.indexOf('<w:r><w:t>')))
    expect(xml).toContain('12-14.</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/>')
    expect(xml).toContain(ENDNOTE)
  })

  it('adding a paragraph to a note keeps its citations byte for byte', () => {
    const xml = save((t) => t.replace('\nA comment', '\nA new thought.\nA comment'))
    expect(xml).toContain(REF + ZOTERO)
    expect(xml).toContain(ENDNOTE)
    expect(xml).toContain('A new thought.')
    expect(parseNotesXml(xml, 'footnote')[0]!.text.split('\n')).toHaveLength(4)
  })

  it('deleting a paragraph of a note keeps its citations byte for byte', () => {
    const xml = save((t) => t.replace('\nA comment between the sources.', ''))
    expect(xml).toContain(REF + ZOTERO)
    expect(xml).toContain(ENDNOTE)
    expect(xml).not.toContain('A comment')
  })

  it('splitting a note paragraph after a citation keeps the citation', () => {
    const xml = save((t) => t.replace('Roe 2019.', 'Roe 2019\n.'))
    expect(xml).toContain(REF + ZOTERO)
    expect(xml).toContain(ENDNOTE)
    expect(parseNotesXml(xml, 'footnote')[0]!.text.split('\n')).toHaveLength(4)
  })
})
