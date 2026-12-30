// SPDX-License-Identifier: Apache-2.0
// docs/spec/conversions.md, 9: what a book takes from a Word document beside its words.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const fixture = (name: string) => join(__dirname, '../../../fixtures/docs', name)

/** a fixture with its body's XML changed */
function changed(name: string, change: (xml: string) => string): string {
  const zip = unzipSync(readFileSync(fixture(name)))
  const xml = strFromU8(zip['word/document.xml']!)
  const next = change(xml)
  expect(next).not.toBe(xml)
  zip['word/document.xml'] = strToU8(next)
  const path = join(tempDir(), name)
  writeFileSync(path, zipSync(zip))
  return path
}

async function book(input: string) {
  const out = join(tempDir(), 'out.epub')
  const result = await run(['convert', input, '--to', 'epub', '--out', out, '--json'])
  expect(result.code, result.stdout + result.stderr).toBe(0)
  const zip = unzipSync(readFileSync(out))
  const part = (name: string) => strFromU8(zip[`OEBPS/${name}`] ?? new Uint8Array())
  const warnings = ((result.json().warnings ?? []) as { message: string }[]).map((w) => w.message)
  return { part, opf: part('content.opf'), warnings: warnings.join('\n') }
}

it('Word to EPUB takes the title and authors of Info, and says that headers are left out', async () => {
  const { opf, part, warnings } = await book(fixture('25-rtl-arabic-hebrew.docx'))
  expect(opf).toContain('<dc:title>Right-to-left: Arabic and Hebrew</dc:title>')
  expect(opf).toContain('<dc:creator>GladOffice test corpus</dc:creator>')
  expect(part('chapter-2.xhtml')).toContain('dir="rtl"')
  expect(warnings).not.toContain('headers')
  expect((await book(fixture('11-headers-footers.docx'))).warnings).toContain(
    'headers and footers are left out',
  )
})

it('a vertical Word document is a vertical book read from the right', async () => {
  const direction = '<w:textDirection w:val="tbRl"/>'
  const all = changed('23-chinese-vertical.docx', (xml) =>
    xml.replace(/<w:sectPr\b[^]*?<\/w:sectPr>/g, (section) =>
      section.replace(direction, '').replace('<w:docGrid', `${direction}<w:docGrid`),
    ),
  )
  const vertical = await book(all)
  expect(vertical.opf).toContain('page-progression-direction="rtl"')
  expect(vertical.part('style.css')).toContain('writing-mode:vertical-rl')
  expect(vertical.warnings).not.toContain('vertical')
  // of a document with both, the book has the way most of it is read, and says so
  const mixed = await book(fixture('23-chinese-vertical.docx'))
  expect(mixed.opf).not.toContain('page-progression-direction')
  expect(mixed.warnings).toContain('vertical text is written in horizontal lines')
})

it('the authors are left out when Word removes personal information, a lost picture is told', async () => {
  const zip = unzipSync(readFileSync(fixture('06-images-inline.docx')))
  const settings = strFromU8(zip['word/settings.xml']!)
  zip['word/settings.xml'] = strToU8(
    settings.replace(/<w:settings\b[^>]*>/, (open) => `${open}<w:removePersonalInformation/>`),
  )
  const media = Object.keys(zip).find((name) => /^word\/media\/.*\.png$/.test(name))!
  zip[media] = strToU8('BM no picture')
  const path = join(tempDir(), 'private.docx')
  writeFileSync(path, zipSync(zip))
  const { opf, warnings } = await book(path)
  expect(opf).not.toContain('dc:creator')
  expect(warnings).toContain('1 picture could not be read')
})

it('a vertical section made longer decides the book', async () => {
  const input = changed('23-chinese-vertical.docx', (xml) => {
    const sections = [...xml.matchAll(/<w:p\b(?:(?!<\/w:p>)[^])*<w:sectPr\b[^]*?<\/w:p>/g)]
    const first = sections[0]!
    const at = first.index + first[0].length
    return `${xml.slice(0, at)}<w:p><w:r><w:t>${'縦'.repeat(1800)}</w:t></w:r></w:p>${xml.slice(at)}`
  })
  expect((await book(input)).opf).toContain('page-progression-direction="rtl"')
})

it('a cover page of Word’s gallery is a page of its own, its picture the cover', async () => {
  const input = changed('06-images-inline.docx', (xml) => {
    const picture = /<w:drawing>[^]*?<\/w:drawing>/.exec(xml)![0]
    return xml.replace(
      '<w:body>',
      '<w:body><w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Cover Pages"/><w:docPartUnique/></w:docPartObj></w:sdtPr><w:sdtContent>' +
        `<w:p><w:r><w:t>The Yearly Report</w:t></w:r></w:p><w:p><w:r>${picture}</w:r></w:p>` +
        '<w:p><w:r><w:br w:type="page"/></w:r></w:p></w:sdtContent></w:sdt><w:p><w:r><w:t>A word before.</w:t></w:r></w:p>',
    )
  })
  const { opf, part } = await book(input)
  expect(opf).toContain('properties="cover-image"')
  const cover = part('chapter-1.xhtml')
  expect(cover).toContain('<section epub:type="titlepage">')
  expect(cover).toContain('The Yearly Report')
  expect(cover).toMatch(/src="images\/cover\.\w+"/)
  expect(cover).not.toContain('A word before.')
  expect(part('chapter-2.xhtml')).toContain('A word before.')
})
