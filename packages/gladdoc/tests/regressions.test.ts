// SPDX-License-Identifier: Apache-2.0
// Small synthetic documents for what the Word corpus sweep found (tools/word-corpus.ts): each
// test is one fix, without a corpus file.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { parseDocx } from '@gladoffice/docx-engine'
import { checkGladdoc, docxToGladdoc, gladdocToDocx, type GladdocFiles } from '../src/index'
import { GladdocError } from '../src/errors'
import { parseBlocks } from '../src/gdt'
import { MIMETYPE } from '../src/known'
import { compareDocx } from './compare'

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const STRICT_R = 'http://purl.oclc.org/ooxml/officeDocument/relationships'
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'

/** a docx with this body; `rootNs` are extra declarations on w:document */
function docx(
  body: string,
  opts: { rootNs?: string; rels?: string; relNs?: string; files?: Record<string, Uint8Array> } = {},
): Uint8Array {
  const relNs = opts.relNs ?? R
  return zipSync({
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ),
    '_rels/.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${relNs}/officeDocument" Target="word/document.xml"/></Relationships>`,
    ),
    'word/_rels/document.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${opts.rels ?? ''}</Relationships>`,
    ),
    'word/document.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${W}"${opts.rootNs ?? ''}><w:body>${body}</w:body></w:document>`,
    ),
    ...opts.files,
  })
}
const roundTrip = (d: Uint8Array) => gladdocToDocx(docxToGladdoc(d))
const documentXml = (d: Uint8Array) => strFromU8(unzipSync(d)['word/document.xml']!)
const relsXml = (d: Uint8Array) => strFromU8(unzipSync(d)['word/_rels/document.xml.rels']!)

describe('found by the Word corpus', () => {
  it('the runs after a comment reference without a range keep their boundaries', () => {
    // the engine anchors such a comment on the run next to its reference (LibreOffice and
    // Word review files): merging that run with the next would lengthen the comment's span
    const d = docx(
      '<w:p><w:r><w:commentReference w:id="1"/></w:r><w:r><w:t xml:space="preserve">Notice within </w:t></w:r><w:r><w:t>30 days</w:t></w:r></w:p>',
    )
    const runs = documentXml(roundTrip(d)).match(/<w:t[ >][^<]*<\/w:t>/g)
    expect(runs).toEqual(['<w:t xml:space="preserve">Notice within </w:t>', '<w:t>30 days</w:t>'])
  })

  it('a relationships namespace declared on an inner element still has its ids carried', () => {
    const pic = `<w:p><w:r><w:drawing><a:blip xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${R}" r:embed="rId7"/></w:drawing></w:r></w:p>`
    const d = docx(pic, {
      rels: `<Relationship Id="rId7" Type="${R}/image" Target="media/image1.png"/>`,
      files: { 'word/media/image1.png': Uint8Array.from(Buffer.from(PNG, 'base64')) },
    })
    const back = roundTrip(d)
    const id = /r:embed="([^"]+)"/.exec(documentXml(back))![1]!
    expect(relsXml(back)).toMatch(new RegExp(`Id="${id}"[^>]*Target="media/[0-9a-f]{16}\\.png"`))
    expect(compareDocx(d, back).diffs).toEqual([])
  })

  it('a Strict document keeps its relationships', () => {
    const d = docx('<w:p><w:hyperlink r:id="rId9"><w:r><w:t>site</w:t></w:r></w:hyperlink></w:p>', {
      rootNs: ` xmlns:r="${STRICT_R}"`,
      relNs: STRICT_R,
      rels: `<Relationship Id="rId9" Type="${STRICT_R}/hyperlink" Target="https://example.org/" TargetMode="External"/>`,
    })
    const back = roundTrip(d)
    const id = /r:id="([^"]+)"/.exec(documentXml(back))![1]!
    expect(relsXml(back)).toMatch(new RegExp(`Id="${id}"[^>]*Target="https://example.org/"`))
    expect(compareDocx(d, back).diffs).toEqual([])
  })

  it('symbol-font characters keep their runs (an editor draws them run by run)', () => {
    const run = (c: string) =>
      `<w:r><w:rPr><w:rFonts w:ascii="Wingdings" w:hAnsi="Wingdings"/></w:rPr><w:t>${c}</w:t></w:r>`
    const d = docx(`<w:p>${run('')}${run('')}</w:p>`)
    expect(documentXml(roundTrip(d)).match(/<w:r>/g)).toHaveLength(2)
  })

  it('a line break in an attribute is written as Word writes it', () => {
    const d = docx(
      '<w:tbl><w:tblPr><w:tblCaption w:val="one&#xA;two"/></w:tblPr><w:tblGrid><w:gridCol w:w="100"/></w:tblGrid><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl><w:p/>',
    )
    expect(documentXml(roundTrip(d))).toContain('w:val="one&#xA;two"')
  })

  it('spaces at the ends of a text without xml:space="preserve" are not content', () => {
    const d = docx('<w:p><w:r><w:t>2012 </w:t></w:r><w:r><w:t> The end</w:t></w:r></w:p>')
    const files = docxToGladdoc(d)
    expect(strFromU8(files.get('text/document.gdt')!)).toContain('| 2012The end')
    expect(compareDocx(d, gladdocToDocx(files)).diffs).toEqual([])
  })
})

/** a hand-written .gladdoc: the root declares only what its author thought of */
function handWritten(
  gdt: string,
  extra: Record<string, string> = {},
  rootAttrs = '',
): GladdocFiles {
  const json = JSON.stringify({
    format: 'gladdoc',
    schema: 1,
    parts: [
      {
        part: 'word/document.xml',
        kind: 'text',
        file: 'text/document.gdt',
        root: { name: 'w:document', attrs: [['xmlns:w', W], ...JSON.parse(`[${rootAttrs}]`)] },
      },
    ],
  })
  return new Map(
    Object.entries({
      mimetype: MIMETYPE,
      'document.json': json,
      'text/document.gdt': `#gdt 1\n#part word/document.xml\n#body\n${gdt}\n`,
      ...extra,
    }).map(([k, v]) => [k, strToU8(v)]),
  )
}

describe('a hand-written file is decoded to a package Word can open', () => {
  // docs/format/gladdoc.md, Namespaces: the reader declares what the markup uses
  const LINK = '00000001 p | Hello [link](https://example.com) and **bold**.'

  it('a root that declares only w gets r, and the hyperlink its relationship', async () => {
    const files = handWritten(LINK)
    expect(checkGladdoc(files)).toEqual([])
    const docx = gladdocToDocx(files)
    const xml = documentXml(docx)
    expect(xml).toContain(`xmlns:r="${R}"`)
    const id = /<w:hyperlink r:id="([^"]+)"/.exec(xml)![1]!
    expect(id).toMatch(/^rId\d+$/)
    expect(relsXml(docx)).toMatch(
      new RegExp(`Id="${id}"[^>]*Target="https://example.com"[^>]*TargetMode="External"`),
    )
    expect((await parseDocx(docx)).blocks.map((b) => JSON.stringify(b)).join()).toContain('link')
  })

  it('every prefix the part uses is declared, from the table the reader knows', () => {
    const raw = '<w:r><w:rPr><w14:glow w14:rad="1"/></w:rPr><w:t>x</w:t></w:r>'
    const files = handWritten('00000001 p | ⟦x:0123456789abcdef⟧', {
      'raw/0123456789abcdef.xml': raw,
    })
    expect(checkGladdoc(files)).toEqual([])
    expect(documentXml(gladdocToDocx(files))).toContain(
      'xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"',
    )
  })

  it('a prefix with no known namespace is an error that names it, for check and for decoding', () => {
    const files = handWritten('00000001 p | ⟦x:0123456789abcdef⟧', {
      'raw/0123456789abcdef.xml': '<w:r><foo:mark/></w:r>',
    })
    const issues = checkGladdoc(files)
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ code: 'xml', severity: 'error', path: 'document.json' })
    expect(issues[0]!.message).toContain('"foo"')
    expect(() => gladdocToDocx(files)).toThrowError(/"foo"/)
  })

  it('a prefix the root declares itself is left as it is', () => {
    const files = handWritten(
      '00000001 p | ⟦x:0123456789abcdef⟧',
      { 'raw/0123456789abcdef.xml': '<w:r><foo:mark/></w:r>' },
      '["xmlns:foo", "urn:example:foo"]',
    )
    expect(checkGladdoc(files)).toEqual([])
    expect(documentXml(gladdocToDocx(files))).toContain('xmlns:foo="urn:example:foo"')
  })

  it('a block indented under one that holds no blocks is refused, not dropped', () => {
    // a merge that indents the second paragraph one level made it a child the decoder ignored
    const ok = ['00000001 p | one', '00000002 p | two']
    expect(() => parseBlocks(ok, 'body/a.gdt')).not.toThrow()
    for (const parent of ['00000001 p | one', '00000001 h1 | one', '00000001 raw x=r1'])
      expect(() => parseBlocks([parent, '  00000002 p | two'], 'body/a.gdt')).toThrow(GladdocError)
    // a table holds rows, a row cells, a cell blocks
    expect(() => parseBlocks(['00000001 tbl', '  00000002 p | stray'], 'body/a.gdt')).toThrow(
      GladdocError,
    )
    expect(() =>
      parseBlocks(
        ['00000001 tbl', '  00000002 row', '    00000003 cell', '      00000004 p | in'],
        'body/a.gdt',
      ),
    ).not.toThrow()
  })
})
