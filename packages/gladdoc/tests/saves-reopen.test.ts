// SPDX-License-Identifier: Apache-2.0
// Every document the codec writes reopens, and what it keeps reads back the same (the codec
// review of 2026-12-15: separators in text, the ZIP limits, media bytes, style file names,
// tracked moves, resolved comments).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  checkGladdoc,
  docxToGladdoc,
  gladdocToDocx,
  packGladdoc,
  unpackGladdoc,
} from '../src/index'

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const CT = 'application/vnd.openxmlformats-officedocument.wordprocessingml'

/** a docx with this body, more parts (`files`) and relationships of the document (`rels`) */
function docx(
  body: string,
  opts: { rels?: string; types?: string; files?: Record<string, string> } = {},
): Uint8Array {
  const files: Record<string, string> = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="txt" ContentType="text/plain"/><Override PartName="/word/document.xml" ContentType="${CT}.document.main+xml"/>${opts.types ?? ''}</Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${opts.rels ?? ''}</Relationships>`,
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${W}" xmlns:r="${REL}" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"><w:body>${body}</w:body></w:document>`,
    ...opts.files,
  }
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])))
}
const part = (d: Uint8Array, name: string) => strFromU8(unzipSync(d)[name]!)
const errors = (f: Map<string, Uint8Array>) => checkGladdoc(f).filter((i) => i.severity === 'error')

/** the line and paragraph separators, which JavaScript's `.` does not match */
const LS = String.fromCharCode(0x2028)
const PS = String.fromCharCode(0x2029)

describe('a saved document reopens', () => {
  it('a paragraph with U+2028 and U+2029 is saved and reopens', () => {
    const text = `one${LS}two${PS}three`
    const f = unpackGladdoc(
      packGladdoc(docxToGladdoc(docx(`<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`))),
    )
    expect(errors(f)).toEqual([])
    expect(part(gladdocToDocx(f), 'word/document.xml')).toContain(text)
  })

  it('a document with more entries than a reader opens is not packed', () => {
    const f = docxToGladdoc(docx('<w:p><w:r><w:t>x</w:t></w:r></w:p>'))
    for (let i = 0; i < 10000; i++) f.set(`parts/extra/${i}.bin`, new Uint8Array(1))
    expect(() => packGladdoc(f)).toThrowError(/not saved/)
  })

  it('a .txt medium with CRLF line ends keeps its bytes and its hash', () => {
    const chunk = 'line one\r\nline two\r\n'
    const d = docx('<w:p><w:r><w:t>x</w:t></w:r></w:p><w:altChunk r:id="rId9"/>', {
      rels: `<Relationship Id="rId9" Type="${REL}/aFChunk" Target="chunk.txt"/>`,
      files: { 'word/chunk.txt': chunk },
    })
    const f = docxToGladdoc(d)
    expect(errors(f)).toEqual([])
    const back = unzipSync(gladdocToDocx(f))
    const name = Object.keys(back).find((n) => n.endsWith('.txt'))!
    expect(strFromU8(back[name]!)).toBe(chunk)
  })
})

describe('what the codec keeps', () => {
  it('two style ids whose escaped names once met (С1 and B11) both survive', () => {
    const ids = ['С1', 'B11']
    const styles = ids
      .map(
        (id) =>
          `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="s${id}"/><w:rPr><w:b/></w:rPr></w:style>`,
      )
      .join('')
    const d = docx('<w:p><w:pPr><w:pStyle w:val="B11"/></w:pPr><w:r><w:t>x</w:t></w:r></w:p>', {
      rels: `<Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/>`,
      types: `<Override PartName="/word/styles.xml" ContentType="${CT}.styles+xml"/>`,
      files: { 'word/styles.xml': `<w:styles xmlns:w="${W}">${styles}</w:styles>` },
    })
    const f = docxToGladdoc(d)
    expect([...f.keys()].filter((k) => k.startsWith('styles/')).sort()).toEqual([
      'styles/_4211.xml',
      'styles/_d0_a11.xml',
    ])
    const out = part(gladdocToDocx(f), 'word/styles.xml')
    for (const id of ids) expect(out).toContain(`w:styleId="${id}"`)
  })

  it('two charts that embed the same workbook bytes each get their own copy back', () => {
    const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart'
    const chart = `<c:chartSpace xmlns:c="${C}" xmlns:r="${REL}"><c:externalData r:id="rId1"/></c:chartSpace>`
    const chartRels = (book: string) =>
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/package" Target="../embeddings/${book}"/></Relationships>`
    const d = docx('<w:p><w:r><w:t>x</w:t></w:r></w:p>', {
      rels:
        `<Relationship Id="rId5" Type="${REL}/chart" Target="charts/chart1.xml"/>` +
        `<Relationship Id="rId6" Type="${REL}/chart" Target="charts/chart2.xml"/>`,
      // an Override per workbook, as GladOffice's own chart writer gives them
      types: ['Book1', 'Book2']
        .map(
          (b) =>
            `<Override PartName="/word/embeddings/${b}.xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/>`,
        )
        .join(''),
      files: {
        'word/charts/chart1.xml': chart,
        'word/charts/chart2.xml': chart,
        'word/charts/_rels/chart1.xml.rels': chartRels('Book1.xlsx'),
        'word/charts/_rels/chart2.xml.rels': chartRels('Book2.xlsx'),
        'word/embeddings/Book1.xlsx': 'same bytes',
        'word/embeddings/Book2.xlsx': 'same bytes',
      },
    })
    const out = gladdocToDocx(docxToGladdoc(d))
    const target = (n: number) =>
      /Target="([^"]+)"/.exec(part(out, `word/charts/_rels/chart${n}.xml.rels`))![1]
    expect(target(1)).not.toBe(target(2))
    const z = unzipSync(out)
    for (const n of [1, 2]) expect(z[target(n)!.replace(/^\.\.\//, 'word/')]).toBeDefined()
    const books = Object.keys(z).filter((k) => k.endsWith('.xlsx'))
    expect(books).toHaveLength(2)
    for (const b of books) expect(strFromU8(z[b]!)).toBe('same bytes')
    const types = part(out, '[Content_Types].xml')
    for (const b of books) expect(types).toContain(`PartName="/${b}"`)
  })

  it('a picture no relationship names (a removed watermark) is not kept', () => {
    const d = docx('<w:p><w:r><w:t>x</w:t></w:r></w:p>', {
      files: { 'word/media/image1.png': 'confidential' },
    })
    const f = docxToGladdoc(d)
    expect([...f.keys()].some((k) => k.includes('image1') || k.startsWith('media/'))).toBe(false)
    expect(Object.keys(unzipSync(gladdocToDocx(f)))).not.toContain('word/media/image1.png')
  })

  it('a tracked move keeps each range start paired with its end', () => {
    const d = docx(
      '<w:p><w:moveFromRangeStart w:id="5" w:author="A" w:name="move1"/><w:moveFrom w:id="6" w:author="A"><w:r><w:t>moved</w:t></w:r></w:moveFrom><w:moveFromRangeEnd w:id="5"/></w:p>' +
        '<w:p><w:r><w:t>between</w:t></w:r></w:p>' +
        '<w:p><w:moveToRangeStart w:id="7" w:author="A" w:name="move1"/><w:moveTo w:id="8" w:author="A"><w:r><w:t>moved</w:t></w:r></w:moveTo><w:moveToRangeEnd w:id="7"/></w:p>',
    )
    const xml = part(gladdocToDocx(docxToGladdoc(d)), 'word/document.xml')
    for (const kind of ['moveFrom', 'moveTo']) {
      const start = new RegExp(`<w:${kind}RangeStart w:id="(\\d+)"`).exec(xml)?.[1]
      const end = new RegExp(`<w:${kind}RangeEnd w:id="(\\d+)"`).exec(xml)?.[1]
      expect(start).toBeDefined()
      expect(end).toBe(start)
      expect(xml).not.toMatch(new RegExp(`<w:${kind}RangeEnd[^>]*w:name`))
    }
  })

  it('a comment resolved with w15:done="true" stays resolved', () => {
    const W15 = 'http://schemas.microsoft.com/office/word/2012/wordml'
    const W14 = 'http://schemas.microsoft.com/office/word/2010/wordml'
    const d = docx(
      '<w:p><w:commentRangeStart w:id="0"/><w:r><w:t>text</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r></w:p>',
      {
        rels:
          `<Relationship Id="rId3" Type="${REL}/comments" Target="comments.xml"/>` +
          `<Relationship Id="rId4" Type="http://schemas.microsoft.com/office/2011/relationships/commentsExtended" Target="commentsExtended.xml"/>`,
        types:
          `<Override PartName="/word/comments.xml" ContentType="${CT}.comments+xml"/>` +
          `<Override PartName="/word/commentsExtended.xml" ContentType="${CT}.commentsExtended+xml"/>`,
        files: {
          'word/comments.xml': `<w:comments xmlns:w="${W}" xmlns:w14="${W14}"><w:comment w:id="0" w:author="A"><w:p w14:paraId="1A2B3C4D"><w:r><w:t>done</w:t></w:r></w:p></w:comment></w:comments>`,
          'word/commentsExtended.xml': `<w15:commentsEx xmlns:w15="${W15}"><w15:commentEx w15:paraId="1A2B3C4D" w15:done="true"/></w15:commentsEx>`,
        },
      },
    )
    const out = part(gladdocToDocx(docxToGladdoc(d)), 'word/commentsExtended.xml')
    expect(out).toMatch(/w15:done="1"/)
  })
})
