// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { paragraphRevisionXml, readParagraphRevision } from '../src/block-revision-xml'

const mark = { kind: 'del' as const, author: 'Ann & Co', date: '2026-10-28T00:00:00Z' }

describe('whole-paragraph revisions in Word form', () => {
  it('marks every run (also inside a hyperlink) and the paragraph mark, and reads it back', () => {
    const plain =
      '<w:p><w:pPr><w:jc w:val="center"/><w:rPr><w:b/></w:rPr></w:pPr>' +
      '<w:r><w:t xml:space="preserve">one </w:t></w:r>' +
      '<w:hyperlink r:id="rId3"><w:r><w:t>two</w:t></w:r></w:hyperlink></w:p>'
    const revised = paragraphRevisionXml(plain, mark)!
    expect(revised).toContain(
      '<w:rPr><w:del w:id="0" w:author="Ann &amp; Co" w:date="2026-10-28T00:00:00Z"/><w:b/></w:rPr>',
    )
    expect(revised).toContain('<w:delText xml:space="preserve">one </w:delText>')
    expect(revised).toContain('<w:hyperlink r:id="rId3"><w:del ')
    expect(revised).not.toMatch(/<w:t[\s>]/)
    const read = readParagraphRevision(revised)!
    expect(read.mark).toMatchObject({ kind: 'del', author: 'Ann &amp; Co' })
    expect(read.plainXml).toBe(plain)
  })

  it('adds a pPr to a bare paragraph for an insertion and leaves w:t alone', () => {
    const revised = paragraphRevisionXml('<w:p><w:r><w:t>new</w:t></w:r></w:p>', {
      kind: 'ins',
      author: 'Bo',
    })!
    expect(revised).toBe(
      '<w:p><w:pPr><w:rPr><w:ins w:id="0" w:author="Bo"/></w:rPr></w:pPr>' +
        '<w:ins w:id="0" w:author="Bo"><w:r><w:t>new</w:t></w:r></w:ins></w:p>',
    )
    expect(readParagraphRevision(revised)?.plainXml).toBe('<w:p><w:r><w:t>new</w:t></w:r></w:p>')
  })

  it('does not read a paragraph whose live runs remain as a whole-paragraph revision', () => {
    const partly =
      '<w:p><w:pPr><w:rPr><w:del w:id="1" w:author="A"/></w:rPr></w:pPr>' +
      '<w:r><w:t>kept</w:t></w:r><w:del w:id="2" w:author="A"><w:r><w:delText>gone</w:delText></w:r></w:del></w:p>'
    expect(readParagraphRevision(partly)).toBeNull()
    expect(paragraphRevisionXml('<w:tbl></w:tbl>', mark)).toBeNull()
  })
})
