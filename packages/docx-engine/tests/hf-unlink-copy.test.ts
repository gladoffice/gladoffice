// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-shared-agent.md, Sections: Link to Previous switched off copies the
// inherited part whole, with its relationships, as Word does.
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { parseDocx, readSections, saveDocx, type HeaderFooter } from '../src/index'
import { buildLetterheadSectionsDocx, TINY_PNG_BASE64 } from './helpers/build-docx'

it("a section unlinked from a header with a logo gets a copy with the picture's relationship", async () => {
  const parsed = await parseDocx(await buildLetterheadSectionsDocx())
  const sections = readSections(parsed)
  const part = parsed.hfParts!.rId20!
  const copy = (text: string): HeaderFooter => ({
    text,
    sourcePart: 'rId20',
    paras: part.paras.map((p) =>
      p.runs.some((r) => r.text === 'Letterhead') ? { ...p, runs: [{ text }] } : p,
    ),
  })
  // section 1 through sectionHf, the last one through the trailing options
  const saved = await saveDocx(
    parsed,
    parsed.blocks.map((b) => ({ kind: 'original' as const, docxIndex: b.docxIndex! })),
    {
      sectionHf: [{ lastBlockIndex: sections[1]!.lastBlockIndex, kind: 'header', hf: copy('Two') }],
      header: copy('Three'),
    },
  )
  const zip = await JSZip.loadAsync(saved)
  const reparsed = await parseDocx(saved)
  const parts = Object.values(reparsed.hfParts!)
  for (const text of ['Two', 'Three']) {
    const own = parts.find((p) => p.paras.some((q) => q.runs.some((r) => r.text === text)))!
    // the logo is a picture line (a run), its relationship resolved in the copy
    const logos = own.paras.flatMap((p) =>
      p.runs.filter((r) => r.image?.dataUrl.startsWith('data:image/png')),
    )
    expect(logos, text).toHaveLength(1)
    expect(
      own.paras.some((p) => p.cells),
      text,
    ).toBe(true)
  }
  const names = Object.keys(zip.files).filter((f) => /^word\/_rels\/header\d+\.xml\.rels$/.test(f))
  expect(names).toHaveLength(3)
  expect(await zip.file('word/header1.xml')!.async('string')).toContain('Letterhead')
})

const WATERMARK_PARAGRAPH =
  '<w:p><w:r><w:pict><v:shape id="WordPictureWatermark1" type="#_x0000_t75"' +
  ' style="position:absolute;margin-left:0;margin-top:0;width:200pt;height:100pt;z-index:-251658240;' +
  'mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;' +
  'mso-position-vertical-relative:margin"><v:imagedata r:id="rId2" o:title="mark" gain="19661f" blacklevel="22938f"/>' +
  '</v:shape></w:pict></w:r></w:p>'

/** the letterhead of `buildLetterheadSectionsDocx` with a picture watermark (`rId2`, wm.png) */
async function letterheadWithWatermark(): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(await buildLetterheadSectionsDocx())
  const header = await zip.file('word/header1.xml')!.async('string')
  zip.file(
    'word/header1.xml',
    header.replace(
      /<w:hdr ([^>]*)>/,
      `<w:hdr xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" $1>${WATERMARK_PARAGRAPH}`,
    ),
  )
  const rels = await zip.file('word/_rels/header1.xml.rels')!.async('string')
  zip.file(
    'word/_rels/header1.xml.rels',
    rels.replace(
      '</Relationships>',
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/wm.png"/></Relationships>',
    ),
  )
  zip.file('word/media/wm.png', TINY_PNG_BASE64, { base64: true })
  return zip.generateAsync({ type: 'uint8array' })
}

/**
 * The letterhead document with sections B and C sharing their own `header2.xml` (`rId21`, the
 * line "Shared" under a picture watermark), as when B was relinked and then unlinked.
 */
async function sharedSecondHeader(): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(await letterheadWithWatermark())
  const own = '<w:headerReference w:type="default" r:id="rId21"/>'
  const doc = await zip.file('word/document.xml')!.async('string')
  zip.file(
    'word/document.xml',
    doc
      .replace('<w:sectPr></w:sectPr>', `<w:sectPr>${own}</w:sectPr>`)
      .replace(/<w:sectPr>(<w:pgSz)/, `<w:sectPr>${own}$1`),
  )
  const header = await zip.file('word/header1.xml')!.async('string')
  zip.file(
    'word/header2.xml',
    header.replace(
      /(<\/w:p>)[\s\S]*<\/w:hdr>$/,
      '$1<w:p><w:r><w:t>Shared</w:t></w:r></w:p></w:hdr>',
    ),
  )
  zip.file(
    'word/_rels/header2.xml.rels',
    (await zip.file('word/_rels/header1.xml.rels')!.async('string')).replace(
      /<Relationship Id="rId1"[^>]*\/>/,
      '',
    ),
  )
  // the letterhead itself without the watermark, so only header2 has one
  const plain = await JSZip.loadAsync(await buildLetterheadSectionsDocx())
  for (const name of ['word/header1.xml', 'word/_rels/header1.xml.rels'])
    zip.file(name, await plain.file(name)!.async('string'))
  const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
  zip.file(
    'word/_rels/document.xml.rels',
    rels.replace(
      '</Relationships>',
      '<Relationship Id="rId21" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header2.xml"/></Relationships>',
    ),
  )
  const types = await zip.file('[Content_Types].xml')!.async('string')
  zip.file(
    '[Content_Types].xml',
    types.replace(
      '</Types>',
      '<Override PartName="/word/header2.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>',
    ),
  )
  return zip.generateAsync({ type: 'uint8array' })
}

it('a copy unlinked again goes to a new part and leaves the part another section shares', async () => {
  const bytes = await sharedSecondHeader()
  for (const unlinked of ['B', 'C'] as const) {
    const parsed = await parseDocx(bytes)
    const sections = readSections(parsed)
    expect(sections.map((s) => s.headerRefs.default)).toEqual(['rId20', 'rId21', 'rId21'])
    const part = parsed.hfParts!.rId20!
    const copy: HeaderFooter = { text: part.text, sourcePart: 'rId20', paras: part.paras }
    // B through sectionHf, C (the last section) through the trailing options
    // the trailing sectPr is written by the save itself, as the editor's blocks leave it out
    const saved = await saveDocx(
      parsed,
      parsed.blocks
        .filter((b) => !b.hidden)
        .map((b) => ({ kind: 'original' as const, docxIndex: b.docxIndex! })),
      unlinked === 'B'
        ? { sectionHf: [{ lastBlockIndex: sections[1]!.lastBlockIndex, kind: 'header', hf: copy }] }
        : { header: copy },
    )
    const zip = await JSZip.loadAsync(saved)
    const reparsed = await parseDocx(saved)
    const refs = readSections(reparsed).map((s) => s.headerRefs.default!)
    const [mine, other] = unlinked === 'B' ? [refs[1]!, refs[2]!] : [refs[2]!, refs[1]!]
    expect(refs[0], unlinked).toBe('rId20')
    expect(other, unlinked).toBe('rId21')
    expect(mine, unlinked).not.toMatch(/^rId2[01]$/)
    // the copy has the letterhead and not the shared part's watermark; the shared part is as it was
    expect(reparsed.hfParts![mine]!.text, unlinked).toContain('Letterhead')
    expect(
      reparsed.hfParts![mine]!.images?.some((i) => i.watermark),
      unlinked,
    ).toBeFalsy()
    expect(await zip.file('word/header2.xml')!.async('string'), unlinked).toBe(
      await (await JSZip.loadAsync(bytes)).file('word/header2.xml')!.async('string'),
    )
  }
})

it('a section unlinked from a header with a picture watermark keeps, drops or replaces it in both parts', async () => {
  const bytes = await letterheadWithWatermark()
  const image = { base64: TINY_PNG_BASE64, mime: 'image/png' as const, widthPx: 96, heightPx: 48 }
  for (const watermark of [undefined, null, { image }]) {
    const label = watermark === undefined ? 'kept' : watermark === null ? 'removed' : 'replaced'
    const parsed = await parseDocx(bytes)
    const part = parsed.hfParts!.rId20!
    // the final section unlinked, its text unchanged: the trailing options carry the copy
    const saved = await saveDocx(
      parsed,
      parsed.blocks.map((b) => ({ kind: 'original' as const, docxIndex: b.docxIndex! })),
      {
        header: { text: part.text, sourcePart: 'rId20', paras: part.paras },
        ...(watermark === undefined ? {} : { watermark }),
      },
    )
    const zip = await JSZip.loadAsync(saved)
    // a watermark change is one for the whole document, so the part it was copied from has it too
    const source = await zip.file('word/header1.xml')!.async('string')
    const sourceRels = await zip.file('word/_rels/header1.xml.rels')!.async('string')
    expect(source.match(/<v:imagedata/g)?.length ?? 0, label).toBe(watermark === null ? 0 : 1)
    expect(sourceRels.includes('Target="media/wm.png"'), label).toBe(watermark === undefined)
    expect(source, label).toContain('Letterhead')
    const [copyName] = Object.keys(zip.files).filter((f) => /^word\/header([2-9])\.xml$/.test(f))
    const copy = await zip.file(copyName!)!.async('string')
    const copyRels = await zip
      .file(copyName!.replace('word/', 'word/_rels/') + '.rels')!
      .async('string')
    expect(copy, label).toContain('Letterhead')
    const target = (rId: string) =>
      new RegExp(`Id="${rId}"[^>]*Target="([^"]+)"`).exec(copyRels)?.[1]
    const marks = [...copy.matchAll(/<v:imagedata r:id="([^"]+)"/g)].map((m) => target(m[1]!))
    if (watermark === undefined) expect(marks, label).toEqual(['media/wm.png'])
    else if (watermark === null) expect(marks, label).toEqual([])
    else expect(marks, label).toEqual([expect.stringMatching(/^media\/image-[0-9a-f]{12}\.png$/)])
    // the logo's relationship stays in the copy whatever the watermark does
    expect(copyRels, label).toContain('Target="media/image1.png"')
    if (watermark !== undefined) expect(copyRels, label).not.toContain('media/wm.png')
  }
})
