// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { paragraphRevisionXml, readParagraphRevision } from '../src/block-revision-xml'
import { parseDocx, saveDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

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
    expect(read.mark).toMatchObject({ kind: 'del', author: 'Ann & Co' })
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

/** Word's form: paragraph mark id 7, run wrapper id 8, references in the author. */
const REFERENCED_AUTHOR_P =
  '<w:p><w:pPr><w:rPr><w:ins w:id="7" w:author="R &amp; D &#233;"/></w:rPr></w:pPr>' +
  '<w:ins w:id="8" w:author="R &amp; D &#233;"><w:r><w:t>P5whole</w:t></w:r></w:ins></w:p>'

async function typeOneCharAndSave(): Promise<string> {
  const parsed = await parseDocx(await buildDocx({ bodyXml: REFERENCED_AUTHOR_P }))
  const block = parsed.blocks[0]
  if (block.type !== 'paragraph' || !block.blockRevision) throw new Error('expected a revision')
  const runs = block.runs!.map((r) => ({ ...r, text: `${r.text}x` }))
  const saved = await saveDocx(parsed, [
    { kind: 'generated', block: { type: 'paragraph', runs }, revision: block.blockRevision },
  ])
  return (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
}

describe('whole-paragraph revision attributes on save', () => {
  it('a whole-paragraph revision author with references is escaped once on save', async () => {
    expect(readParagraphRevision(REFERENCED_AUTHOR_P)?.mark).toEqual({
      kind: 'ins',
      author: 'R & D é',
      id: '7',
    })
    const xml = await typeOneCharAndSave()
    expect(xml).toContain('P5wholex')
    expect(xml).toContain('w:author="R &amp; D é"')
    expect(xml).not.toContain('&amp;amp;')
    expect(xml).not.toContain('&amp;#233;')
  })

  it('a rewritten whole-paragraph revision gives its runs ids apart from the paragraph mark', async () => {
    const xml = await typeOneCharAndSave()
    const ids = [...xml.matchAll(/<w:(?:ins|del)\b[^>]*\bw:id="([^"]*)"/g)].map((m) => m[1])
    expect(ids.length).toBeGreaterThanOrEqual(2)
    expect(ids[0]).toBe('7')
    expect(new Set(ids).size).toBe(ids.length)
    expect(Number(ids[1])).toBeGreaterThan(8)
  })

  it('a rewritten deleted paragraph with comments keeps one deletion around its runs', () => {
    const del = '<w:del w:id="8" w:author="A">'
    const xml = paragraphRevisionXml(
      '<w:p><w:r><w:t>one </w:t></w:r><w:commentRangeStart w:id="1"/><w:r><w:t>two</w:t></w:r>' +
        '<w:commentRangeEnd w:id="1"/><w:r><w:commentReference w:id="1"/></w:r>' +
        `<w:ins w:id="3" w:author="B">${del}<w:r><w:delText>three</w:delText></w:r></w:del></w:ins>` +
        '<w:r><w:t> four</w:t></w:r></w:p>',
      { kind: 'del', author: 'A', id: '7' },
      (() => {
        let n = 20
        return () => String(n++)
      })(),
    )!
    // the paragraph mark, the runs before the insertion with the comment markers between
    // them, the deletion inside the insertion, the last run
    expect(xml.match(/<w:del\b/g)).toHaveLength(4)
    expect(xml).toMatch(
      /<w:del [^>]*><w:r><w:delText>one <[^]*commentReference w:id="1"\/><\/w:r><\/w:del><w:ins/,
    )
  })
})
