// SPDX-License-Identifier: Apache-2.0
// Small synthetic documents for what the Word corpus sweep found (tools/word-corpus.ts): each
// test is one fix, without a corpus file.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { docxToGladdoc, gladdocToDocx } from '../src/index'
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
