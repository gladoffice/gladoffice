// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  paragraphRevisionXml,
  readParagraphRevision,
  readTableRevision,
  setMarkRevisions,
  splitSdtShell,
  tableRevisionXml,
  unwrapBlockRevision,
} from '../src/glad/block-revision-xml'
import { generateTableModelXml, parseDocx, saveDocx } from '../src/index'
import { buildDocx, IMAGE_PARAGRAPH_XML } from './helpers/build-docx'

const mark = { kind: 'del' as const, author: 'Ann & Co', date: '2026-10-28T00:00:00Z' }

describe('the tracked changes of a paragraph mark', () => {
  const ann = { author: 'Ann', date: '2026-10-28T00:00:00Z', id: '7' }
  const held = '<w:ins w:id="7" w:author="Ann" w:date="2026-10-28T00:00:00Z" w16du:dateUtc="x"/>'
  const pPr = `<w:pPr><w:jc w:val="center"/><w:rPr>${held}<w:b/></w:rPr><w:sectPr/></w:pPr>`

  it('one that is there keeps its bytes, a new one goes after it, in schema order', () => {
    expect(setMarkRevisions(pPr, {})).toBe(pPr)
    expect(setMarkRevisions(pPr, { ins: ann, del: null })).toBe(pPr)
    expect(setMarkRevisions(pPr, { ins: ann, del: { author: 'Bo', id: '8' } })).toBe(
      pPr.replace(held, `${held}<w:del w:id="8" w:author="Bo"/>`),
    )
  })

  it('one that is settled goes, a move too, and leaves no empty properties', () => {
    expect(setMarkRevisions(pPr, { ins: null })).toBe(pPr.replace(held, ''))
    const moved = '<w:pPr><w:rPr><w:moveFrom w:id="1" w:author="Ann"/></w:rPr></w:pPr>'
    expect(setMarkRevisions(moved, { del: null })).toBe('')
    expect(setMarkRevisions('', { del: { author: 'Bo', id: '8' } })).toBe(
      '<w:pPr><w:rPr><w:del w:id="8" w:author="Bo"/></w:rPr></w:pPr>',
    )
  })

  it('the old properties of a format change keep theirs', () => {
    const old = `<w:pPrChange w:id="2" w:author="Ann"><w:pPr>${pPr.slice(7)}</w:pPrChange>`
    const changed = `<w:pPr><w:rPr>${held}</w:rPr>${old}</w:pPr>`
    expect(setMarkRevisions(changed, { ins: null })).toBe(`<w:pPr>${old}</w:pPr>`)
  })
})

describe('whole-paragraph revisions in Word form', () => {
  it('a picture deleted with the words beside it is a deleted run, as they are', async () => {
    const del = '<w:del w:id="1" w:author="Ann">'
    const picture = IMAGE_PARAGRAPH_XML.replace(/^<w:p>|<\/w:p>$/g, '')
    const bytes = await buildDocx({
      withImage: true,
      bodyXml:
        `<w:p><w:pPr><w:rPr>${del.replace('>', '/>')}</w:rPr></w:pPr>${del}` +
        `<w:r><w:delText>words</w:delText></w:r>${picture}</w:del></w:p><w:p/>`,
    })
    const [block] = (await parseDocx(bytes)).blocks
    expect(block!.type).toBe('paragraph')
    expect(block!.runs!.map((run) => [run.text, !!run.image, run.del?.author])).toEqual([
      ['words', false, 'Ann'],
      ['', true, 'Ann'],
    ])
  })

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

  it('marks the runs of an inline content control, and reads them back', () => {
    const control = (content: string) =>
      '<w:sdt><w:sdtPr><w:rPr><w:b/></w:rPr><w:citation/></w:sdtPr><w:sdtEndPr><w:rPr/></w:sdtEndPr>' +
      `<w:sdtContent>${content}</w:sdtContent></w:sdt>`
    const plain = `<w:p><w:r><w:t>See </w:t></w:r>${control('<w:r><w:t>(Smith)</w:t></w:r>')}</w:p>`
    const deleted = paragraphRevisionXml(plain, mark)!
    expect(deleted).toContain('<w:sdtContent><w:del ')
    expect(deleted).toContain('<w:delText>(Smith)</w:delText>')
    expect(deleted).not.toMatch(/<w:t[\s>]/)
    expect(deleted).toContain('<w:sdtPr><w:rPr><w:b/></w:rPr><w:citation/></w:sdtPr>')
    expect(readParagraphRevision(deleted)?.plainXml).toBe(plain)
    const inserted = paragraphRevisionXml(plain, { kind: 'ins', author: 'Bo' })!
    expect(inserted).toContain('<w:sdtContent><w:ins w:id="0" w:author="Bo"><w:r>')
    expect(readParagraphRevision(inserted)?.plainXml).toBe(plain)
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
  if (block.type !== 'paragraph' || !block.paraMarkIns) throw new Error('expected a revision')
  const runs = block.runs!.map((r) => ({ ...r, text: `${r.text}x` }))
  const saved = await saveDocx(parsed, [
    {
      kind: 'generated',
      block: { type: 'paragraph', runs, paraMarkIns: JSON.stringify(block.paraMarkIns) },
    },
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

  it('a rewritten whole-paragraph revision keeps the ids of its runs and its paragraph mark', async () => {
    const xml = await typeOneCharAndSave()
    const ids = [...xml.matchAll(/<w:(?:ins|del)\b[^>]*\bw:id="([^"]*)"/g)].map((m) => m[1])
    expect(ids).toEqual(['7', '8'])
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

/** parse `bodyXml`, append "x" to the first paragraph's runs, save; document.xml */
async function editFirstAndSave(
  bodyXml: string,
  extra: (blocks: unknown[]) => unknown[] = () => [],
) {
  const parsed = await parseDocx(await buildDocx({ bodyXml }))
  const block = parsed.blocks[0]
  if (block.type !== 'paragraph') throw new Error('expected a paragraph')
  const runs = block.runs!.map((r) => ({ ...r, text: `${r.text}x` }))
  const saved = await saveDocx(parsed, [
    {
      kind: 'generated',
      block: { type: 'paragraph', runs },
      ...(block.blockRevision ? { revision: block.blockRevision } : {}),
    },
    ...(extra(parsed.blocks) as never[]),
  ])
  return (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
}

const idsOf = (xml: string) =>
  [...xml.matchAll(/<w:(?:ins|del)\b[^>]*\bw:id=["']([^"']*)["']/g)].map((m) => m[1])

describe('splitSdtShell', () => {
  it('peels a content control’s open and close tags off the block inside', () => {
    const open = '<w:sdt><w:sdtPr><w:alias w:val="A"/></w:sdtPr><w:sdtContent>'
    const close = '</w:sdtContent></w:sdt>'
    const p = '<w:p><w:r><w:t>x</w:t></w:r></w:p>'
    expect(splitSdtShell(open + p)).toEqual({ head: open, inner: p, tail: '' })
    expect(splitSdtShell(p + close)).toEqual({ head: '', inner: p, tail: close })
    expect(splitSdtShell(open + p + close)).toEqual({ head: open, inner: p, tail: close })
    // a whole control inside the block is not a tail
    const nested = `<w:p>${open}<w:r/>${close}</w:p>`
    expect(splitSdtShell(nested).inner).toBe(nested)
  })

  it('a bookmark beside the paragraph in a content control stays outside the revision', () => {
    const open = '<w:sdt><w:sdtPr><w:alias w:val="A"/></w:sdtPr><w:sdtContent>'
    const mark = '<w:bookmarkStart w:id="1" w:name="here"/>'
    const end = '<w:bookmarkEnd w:id="1"/>'
    const p = '<w:p><w:r><w:t>x</w:t></w:r></w:p>'
    expect(splitSdtShell(open + mark + p + end)).toEqual({
      head: open + mark,
      inner: p,
      tail: end,
    })
    // without a control's tags the block is left whole
    expect(splitSdtShell(mark + p).inner).toBe(mark + p)
    // a marker spelled as an open and a close tag is one too
    const paired = '<w:bookmarkEnd w:id="1"></w:bookmarkEnd>'
    expect(splitSdtShell(open + p + paired)).toEqual({ head: open, inner: p, tail: paired })
  })

  it('takes the tags of custom XML around the paragraph for the shell too', () => {
    const open =
      '<w:sdt><w:sdtContent><w:customXml w:element="x"><w:customXmlPr><w:attr w:name="a" w:val="b"/></w:customXmlPr>'
    const close = '</w:customXml></w:sdtContent></w:sdt>'
    const p = '<w:p><w:r><w:t>x</w:t></w:r></w:p>'
    expect(splitSdtShell(open + p + close)).toEqual({ head: open, inner: p, tail: close })
  })

  it('takes whitespace and comments between the closing tags into the tail', () => {
    const p = '<w:p><w:r><w:t>x</w:t></w:r></w:p>'
    const close = '</w:sdtContent>\n  <!-- end --></w:sdt>\r\n'
    expect(splitSdtShell(p + close)).toEqual({ head: '', inner: p, tail: close })
    const two = '</w:sdtContent>\n</w:sdt></w:sdtContent> </w:sdt>'
    expect(splitSdtShell(p + two)).toEqual({ head: '', inner: p, tail: two })
    // a quoted '>' and a comment holding a close tag do not end the block early
    const tricky = '<w:p w:x="a>b"><!-- </w:p></w:sdtContent> --><w:r/></w:p>'
    expect(splitSdtShell(tricky + close)).toEqual({ head: '', inner: tricky, tail: close })
  })

  it('a block between two nested controls: closes of one and opens of the next stay outside', () => {
    const p = '<w:p><w:r><w:t>x</w:t></w:r></w:p>'
    const head =
      '<w:sdt><w:sdtPr><w:alias w:val="Outer"/></w:sdtPr>\n<w:sdtContent>\n' +
      '<w:sdt><w:sdtPr><w:alias w:val="One"/></w:sdtPr><w:sdtContent>\n  '
    const tail =
      '\n</w:sdtContent></w:sdt><!-- next -->' +
      '<w:sdt><w:sdtPr><w:alias w:val="Two"/></w:sdtPr><w:sdtEndPr/><w:sdtContent>'
    expect(splitSdtShell(head + p + tail)).toEqual({ head, inner: p, tail })
    // two blocks in one slice are not split
    expect(splitSdtShell(head + p + p).inner).toBe(head + p + p)
  })
})

describe('whole-paragraph revision metadata', () => {
  it('a paragraph mark and runs by different authors stay separate revisions', async () => {
    const p =
      '<w:p><w:pPr><w:rPr><w:ins w:id="7" w:author="Alice"/></w:rPr></w:pPr>' +
      '<w:ins w:id="8" w:author="Bob"><w:r><w:t>Bob text</w:t></w:r></w:ins></w:p>'
    expect(readParagraphRevision(p)).toBeNull()
    const xml = await editFirstAndSave(p)
    expect(xml).toContain('Bob textx')
    expect(xml).not.toMatch(/w:author="Alice"[^>]*>(?:<[^>]*>)*?<w:t>Bob textx/)
  })

  it('reads single-quoted revision attributes', () => {
    const p =
      "<w:p><w:pPr><w:rPr><w:ins w:id='7' w:author='Anne' w:date='2024-01-01T00:00:00Z'/></w:rPr></w:pPr>" +
      "<w:ins w:id='8' w:author='Anne'><w:r><w:t>t</w:t></w:r></w:ins></w:p>"
    expect(readParagraphRevision(p)?.mark).toEqual({
      kind: 'ins',
      author: 'Anne',
      date: '2024-01-01T00:00:00Z',
      id: '7',
    })
  })

  it('decodes a revision author once: &#38;lt; stays a literal &lt;', () => {
    const p =
      '<w:p><w:pPr><w:rPr><w:ins w:id="7" w:author="R &#38;lt; D"/></w:rPr></w:pPr>' +
      '<w:ins w:id="8" w:author="R &#38;lt; D"><w:r><w:t>t</w:t></w:r></w:ins></w:p>'
    expect(readParagraphRevision(p)?.mark.author).toBe('R &lt; D')
  })

  it('new run ids skip single-quoted ids already in the part', async () => {
    const tracked =
      '<w:p><w:pPr><w:rPr><w:ins w:id="7" w:author="A"/></w:rPr></w:pPr>' +
      '<w:ins w:id="8" w:author="A"><w:r><w:t>one</w:t></w:r></w:ins></w:p>'
    const other = "<w:p><w:ins w:id='9' w:author='B'><w:r><w:t>two</w:t></w:r></w:ins></w:p>"
    const xml = await editFirstAndSave(tracked + other, (blocks) => [
      { kind: 'original', docxIndex: (blocks[1] as { docxIndex: number }).docxIndex },
    ])
    const ids = idsOf(xml)
    expect(ids).toContain('9')
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('a newly tracked paragraph with an inserted run keeps its ids apart from the run', async () => {
    const parsed = await parseDocx(
      await buildDocx({
        bodyXml: '<w:p><w:ins w:id="9000" w:author="A"><w:r><w:t>old</w:t></w:r></w:ins></w:p>',
      }),
    )
    const saved = await saveDocx(parsed, [
      { kind: 'original', docxIndex: (parsed.blocks[0] as { docxIndex: number }).docxIndex },
      {
        kind: 'generated',
        block: {
          type: 'paragraph',
          runs: [{ text: 'a', ins: { author: 'Bob' } }, { text: 'b' }],
        },
        revision: { kind: 'ins', author: 'New' },
      },
    ] as never)
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    const ids = idsOf(xml)
    expect(ids.length).toBeGreaterThan(2)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('new revision ids in a save are clear of the ids its planned blocks carry', async () => {
    const parsed = await parseDocx(
      await buildDocx({
        bodyXml: '<w:p><w:ins w:id="70000" w:author="A"><w:r><w:t>old</w:t></w:r></w:ins></w:p>',
      }),
    )
    // a cell patch planned on the page took the id after the document's highest from its own
    // copy of the sequence: the one this save would take next
    const planned = '<w:p><w:ins w:id="70001" w:author="N"><w:r><w:t>x</w:t></w:r></w:ins></w:p>'
    const saved = await saveDocx(parsed, [
      { kind: 'original', docxIndex: (parsed.blocks[0] as { docxIndex: number }).docxIndex },
      { kind: 'xml', xml: planned },
      {
        kind: 'generated',
        block: { type: 'paragraph', runs: [{ text: 'a' }] },
        revision: { kind: 'ins', author: 'New' },
      },
    ] as never)
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    const ids = idsOf(xml)
    expect(ids).toContain('70001')
    expect(ids.length).toBeGreaterThan(2)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('two newly tracked paragraphs get distinct paragraph-mark ids', async () => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: '<w:p/>' }))
    const revision = { kind: 'ins' as const, author: 'New' }
    const para = (text: string) => ({
      kind: 'generated' as const,
      block: { type: 'paragraph' as const, runs: [{ text }] },
      revision,
    })
    const saved = await saveDocx(parsed, [para('a'), para('b')] as never)
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    const ids = idsOf(xml)
    expect(ids.length).toBe(4)
    expect(new Set(ids).size).toBe(4)
  })

  it('new tracked runs in two paragraphs take ids apart from each other and from the part', async () => {
    // 9001 is where the runs' own ids used to start, in each paragraph again
    const parsed = await parseDocx(
      await buildDocx({
        bodyXml: '<w:p><w:ins w:id="9001" w:author="A"><w:r><w:t>old</w:t></w:r></w:ins></w:p>',
      }),
    )
    const tracked = (text: string) => ({
      kind: 'generated' as const,
      block: {
        type: 'paragraph' as const,
        runs: [
          { text, ins: { author: 'Bob' } },
          { text: ' kept' },
          { text, del: { author: 'Bob' } },
        ],
      },
    })
    const saved = await saveDocx(parsed, [
      { kind: 'original', docxIndex: (parsed.blocks[0] as { docxIndex: number }).docxIndex },
      tracked('a'),
      tracked('b'),
      { ...tracked('c'), revision: { kind: 'del', author: 'New' } },
    ] as never)
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    const ids = idsOf(xml)
    expect(ids.length).toBeGreaterThan(6)
    expect(ids.filter((id) => id === '9001')).toHaveLength(1)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('a tracked insertion split into two paragraphs, new format changes and tracked rows take ids of their own', async () => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: '<w:p/>' }))
    const inserted = { author: 'A', id: '5' }
    const formatted = { author: 'B', old: { bold: true } }
    const para = (text: string) => ({
      kind: 'generated' as const,
      block: {
        type: 'paragraph' as const,
        runs: [
          { text, ins: inserted },
          { text: ' bold', rPrChange: formatted },
        ],
        pPrChange: JSON.stringify({ author: 'B', old: { align: 'left' } }),
      },
    })
    const saved = await saveDocx(parsed, [para('one'), para('two')] as never)
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    const ids = [...xml.matchAll(/<w:(?:ins|del|rPrChange|pPrChange)\b[^>]*\bw:id="([^"]*)"/g)].map(
      (m) => m[1],
    )
    expect(ids).toHaveLength(6)
    expect(ids).toContain('5')
    expect(new Set(ids).size).toBe(ids.length)
    // a row the editor tracked (docs-core writes its trPr with an empty id)
    const row = '<w:trPr><w:ins w:id="" w:author="A" w:date="2026-12-16T00:00:00Z"/></w:trPr>'
    const table = generateTableModelXml({
      colWidthsTwips: [2000],
      rows: [[{ paras: ['a'] }], [{ paras: ['b'] }]],
      rawTrPrs: [row, row],
    })
    const withRows = await saveDocx(parsed, [{ kind: 'xml', xml: table }] as never)
    const rowsXml = await (
      await JSZip.loadAsync(withRows)
    )
      .file('word/document.xml')!
      .async('string')
    const rowIds = [...rowsXml.matchAll(/<w:ins\b[^>]*\bw:id="(\d+)"/g)].map((m) => m[1])
    expect(rowIds).toHaveLength(2)
    expect(new Set(rowIds).size).toBe(2)
  })
})

describe('namespaces of written markup', () => {
  it('the first hyperlink in a document without xmlns:r declares it', async () => {
    const zip = await JSZip.loadAsync(await buildDocx({ bodyXml: '<w:p/>' }))
    const doc = await zip.file('word/document.xml')!.async('string')
    zip.file('word/document.xml', doc.replace(/\sxmlns:r="[^"]*"/, ''))
    const parsed = await parseDocx(await zip.generateAsync({ type: 'uint8array' }))
    const saved = await saveDocx(parsed, [
      {
        kind: 'generated',
        block: {
          type: 'paragraph',
          runs: [{ text: 'site', link: { href: 'https://example.com/' } }],
        },
      },
    ] as never)
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    expect(xml).toMatch(/<w:hyperlink\b[^>]*\br:id="/)
    expect(xml).toMatch(
      /<w:document\b[^>]*\sxmlns:r="http:\/\/schemas\.openxmlformats\.org\/officeDocument\/2006\/relationships"/,
    )
  })
})

describe('whole-table revisions in Word form', () => {
  const para = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`
  const row = (cell: string, trPr = '') => `<w:tr>${trPr}<w:tc><w:tcPr/>${cell}</w:tc></w:tr>`
  const header = '<w:trPr><w:cantSplit/></w:trPr>'
  const table = (...rows: string[]) => `<w:tbl><w:tblPr/><w:tblGrid/>${rows.join('')}</w:tbl>`
  let id = 0
  const nextId = () => String(++id)

  it('marks every row and the paragraphs in it, nested tables too, and reads it back', () => {
    const plain = table(row(para('a'), header), row(table(row(para('in'))) + '<w:p/>'))
    const revised = tableRevisionXml(plain, mark, nextId)
    expect(revised).toContain('<w:trPr><w:cantSplit/><w:del w:id=')
    expect(revised.match(/<w:trPr>/g)).toHaveLength(3)
    expect(revised).toMatch(/<w:del [^>]*><w:r><w:delText>in<\/w:delText><\/w:r><\/w:del>/)
    expect(revised).not.toMatch(/<w:t[\s>]|<w:del [^>]*><w:(?:tbl|p)[\s>]/)
    const ids = [...revised.matchAll(/w:id="(\d+)"/g)].map((m) => m[1])
    expect(new Set(ids).size).toBe(ids.length)
    expect(readTableRevision(revised)?.mark).toMatchObject({ kind: 'del', author: 'Ann & Co' })
    // the empty paragraph and the bare row come back spelled out
    expect(unwrapBlockRevision(revised)).toBe(plain.replace('<w:p/>', '<w:p></w:p>'))
  })

  it("keeps another reviewer's revisions in the table apart from its own", () => {
    const theirs = (kind: string, tag: string) =>
      `<w:${kind} w:id="90" w:author="Bo"><w:r><w:${tag}>x</w:${tag}></w:r></w:${kind}>`
    const plain = table(row(`<w:p>${theirs('ins', 't')}${theirs('del', 'delText')}</w:p>`))
    expect(unwrapBlockRevision(tableRevisionXml(plain, mark, nextId))).toBe(plain)
  })

  it('reads a table with one row left unmarked, or marked by another, as row revisions', () => {
    const marked = (author: string) =>
      row(para('a'), `<w:trPr><w:ins w:id="1" w:author="${author}"/></w:trPr>`)
    expect(readTableRevision(table(marked('A'), row(para('b'))))).toBeNull()
    expect(readTableRevision(table(marked('A'), marked('B')))).toBeNull()
    expect(readTableRevision(table(marked('A'), marked('A')))?.mark.author).toBe('A')
  })

  it('editing elsewhere turns an old table wrapper into a tracked table Word can read', async () => {
    const bodyXml = `<w:ins w:id="7" w:author="Bo">${table(row(para('one')))}</w:ins>`
    const bytes = await buildDocx({ bodyXml })
    const parsed = await parseDocx(bytes)
    const original = { kind: 'original' as const, docxIndex: 0 }
    expect(await saveDocx(parsed, [original])).toEqual(bytes)
    const saved = await saveDocx(parsed, [original, { kind: 'xml', xml: para('After') }])
    const [block] = (await parseDocx(saved)).blocks
    expect(block!.originalXml).toMatch(/^<w:tbl>.*<w:trPr><w:ins /)
    expect(block!.blockRevision).toMatchObject({ kind: 'ins', author: 'Bo' })
    expect(block!.table!.rows[0]![0]!.paras).toEqual(['one'])
  })

  it.each(['ins', 'del'] as const)(
    'an embedded document has no tracked form: a tracked %s keeps it as it is',
    async (kind) => {
      const chunk = '<w:altChunk r:id="rIdChunk"/>'
      const type = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/aFChunk'
      const bytes = await buildDocx({
        bodyXml: chunk + para('After'),
        extraRels: `<Relationship Id="rIdChunk" Type="${type}" Target="/word/chunk.rtf"/>`,
        extraParts: [{ path: 'word/chunk.rtf', xml: '{\\rtf1 x}', contentType: 'application/rtf' }],
      })
      const saved = await saveDocx(await parseDocx(bytes), [
        { kind: 'original', docxIndex: 0, revision: { kind, author: 'Bo' } },
        { kind: 'original', docxIndex: 1 },
      ])
      const zip = await JSZip.loadAsync(saved)
      const body = await zip.file('word/document.xml')!.async('string')
      expect(body).toContain(`<w:body>${chunk}<w:p>`)
      expect(body).not.toMatch(/<w:(?:ins|del)[\s>]/)
      expect(zip.file('word/chunk.rtf')).not.toBeNull()
    },
  )

  it('a tracked deletion of a content control marks the paragraphs inside it', async () => {
    const control = (content: string) =>
      `<w:sdt><w:sdtPr><w:id w:val="5"/></w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`
    const bytes = await buildDocx({
      bodyXml: control(para('one') + para('two')) + para('After'),
    })
    const parsed = await parseDocx(bytes)
    const xml = control(para('one') + para('two'))
    const saved = await saveDocx(parsed, [
      { kind: 'xml', xml, revision: { kind: 'del', author: 'Bo' } },
    ])
    const body = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    expect(body).not.toMatch(/<w:del [^>]*><w:(?:sdt|p)[\s>]/)
    expect(body.match(/<w:delText/g)).toHaveLength(2)
    expect(body).toMatch(/<w:sdtContent><w:p>.*<\/w:p><\/w:sdtContent>/)
  })

  it('a save writes a tracked table as marked rows, which reopen as one block revision', async () => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: para('x') }))
    const xml = generateTableModelXml({ rows: [[{ paras: ['one'] }], [{ paras: ['two'] }]] })
    const saved = await saveDocx(parsed, [
      { kind: 'xml', xml, revision: { kind: 'ins', author: 'Bo' } },
    ])
    const body = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    expect(body).not.toMatch(/<w:ins [^>]*><w:tbl/)
    expect(body.match(/<w:trPr><w:ins /g)).toHaveLength(2)
    const [block] = (await parseDocx(saved)).blocks
    expect(block).toMatchObject({ type: 'table', blockRevision: { kind: 'ins', author: 'Bo' } })
    expect(block!.table?.rowRevisions).toBeUndefined()
    expect(block!.table?.rows[0]![0]!.paras).toEqual(['one'])
  })
})
