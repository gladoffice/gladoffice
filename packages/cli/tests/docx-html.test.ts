// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { jpegMetadata } from '@gladoffice/ooxml-repair/jpeg'
import { dataUrlBytes } from '@gladoffice/platform/base64'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

it('links Word endnotes to their lowercase Roman labels in HTML', async () => {
  const input = join(__dirname, '../../../fixtures/docs/12-footnotes-endnotes.docx')
  const out = join(tempDir(), 'notes.html')
  const result = await run(['convert', input, '--to', 'html', '--out', out, '--json'])
  expect(result.code).toBe(0)
  const html = readFileSync(out, 'utf8')
  for (const label of ['i', 'ii', 'iii']) {
    expect(html).toContain(`<sup id="ref-${label}"><a href="#note-${label}">${label}</a></sup>`)
    expect(html).toContain(`<li id="note-${label}">`)
  }
  // the mark in a table cell stands in its cell
  expect(html).toContain('Cell with a footnote<sup id="ref-6"><a href="#note-6">6</a></sup>')
})

/** The notes fixture with note 1's mark deleted by Track Changes, note 3's hidden, and hidden text. */
function reviewed(): string {
  const zip = unzipSync(
    readFileSync(join(__dirname, '../../../fixtures/docs/12-footnotes-endnotes.docx')),
  )
  let xml = strFromU8(zip['word/document.xml']!)
  const mark = (id: number, rPr = '') =>
    `<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/>${rPr}</w:rPr><w:footnoteReference w:id="${id}"/></w:r>`
  const swap = (from: string, to: string) => {
    expect(xml).toContain(from)
    xml = xml.replace(from, to)
  }
  swap(mark(1), `<w:del w:id="950" w:author="Ann">${mark(1)}</w:del>`)
  swap(
    mark(3),
    mark(3, '<w:vanish/>') + '<w:r><w:rPr><w:vanish/></w:rPr><w:t>HIDDENTEXT</w:t></w:r>',
  )
  const field = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
  const nested =
    '<w:tbl><w:tblGrid><w:gridCol w:w="900"/></w:tblGrid><w:tr><w:tc><w:p><w:r><w:t>Nested cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
  swap(
    '<w:tbl>',
    `<w:p>${field('begin')}<w:r><w:instrText> SEQ Figure </w:instrText></w:r>${field('separate')}<w:r><w:t>7</w:t></w:r>${field('end')}<w:r><w:t> Caption kept</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t>HIDDENCAPTION</w:t></w:r><w:moveFrom w:id="951" w:author="Ann"><w:r><w:t>HIDDENMOVE</w:t></w:r></w:moveFrom></w:p><w:tbl>`,
  )
  const cellAt = xml.indexOf('>Plain cell</w:t>')
  const paraAt = Math.max(xml.lastIndexOf('<w:p>', cellAt), xml.lastIndexOf('<w:p ', cellAt))
  xml = xml.slice(0, paraAt) + nested + xml.slice(paraAt)
  swap(
    '>Plain cell</w:t></w:r>',
    '>Plain cell</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t>HIDDENCELL</w:t></w:r>',
  )
  zip['word/document.xml'] = strToU8(xml)
  xml = strFromU8(zip['word/footnotes.xml']!)
  swap(
    'supplier’s calorific value.</w:t></w:r>',
    'supplier’s calorific value.</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t>HIDDENNOTE</w:t></w:r>',
  )
  zip['word/footnotes.xml'] = strToU8(xml)
  const path = join(tempDir(), 'reviewed.docx')
  writeFileSync(path, zipSync(zip))
  return path
}

const plainText = async (docx: string): Promise<string> => {
  const out = join(tempDir(), 'out.txt')
  expect((await run(['convert', docx, '--to', 'txt', '--out', out])).code).toBe(0)
  return readFileSync(out, 'utf8')
}

it('Word to text keeps paragraphs with text boxes, captions, form lines and notes', async () => {
  const fixture = (name: string) => plainText(join(__dirname, '../../../fixtures/docs', name))
  const boxes = await fixture('08-textboxes-shapes.docx')
  for (const words of ['The regional operations review covers', 'New!', 'Sidebar', 'CONFIDENTIAL'])
    expect(boxes).toContain(words)
  const fields = await fixture('28-fields-captions.docx')
  for (const words of ['Figure 1. The Leeds site at dusk', 'Table 1. Cost breakdown'])
    expect(fields).toContain(words)
  const forms = await fixture('29-content-controls-forms.docx')
  for (const words of ['Anna Kowalski', 'REF-2026-0419']) expect(forms).toContain(words)
  const notes = await fixture('12-footnotes-endnotes.docx')
  expect(notes).toContain('Cell with a footnote[6]')
  expect(notes).toMatch(/^\[1\] .*Output figures are net of rejects/m)
  expect(notes).toMatch(/^\[i\] /m)
})

it('Word to text leaves out a table deleted with Track Changes', async () => {
  const input = join(__dirname, '../../../fixtures/docs/12-footnotes-endnotes.docx')
  expect(await plainText(input)).toContain('Plain cell')
  const ops = join(tempDir(), 'ops.json')
  const out = join(tempDir(), 'tracked.docx')
  writeFileSync(ops, JSON.stringify([{ op: 'deleteBlocks', target: { nodeType: 'table' } }]))
  const args = ['docs', 'apply', input, '--ops', ops, '--track', '--author', 'Ann', '--out', out]
  expect((await run(args)).code).toBe(0)
  const text = await plainText(out)
  expect(text).toContain('Energy includes electricity')
  expect(text).not.toContain('Plain cell')
})

it.each(['html', 'md', 'txt', 'epub'])(
  'Word to %s leaves out hidden text and the notes whose marks are deleted or hidden, and warns',
  async (to) => {
    const out = join(tempDir(), `reviewed.${to}`)
    const result = await run(['convert', reviewed(), '--to', to, '--out', out, '--json'])
    expect(result.code).toBe(0)
    const bytes = readFileSync(out)
    const text =
      to === 'epub'
        ? Object.entries(unzipSync(bytes))
            .filter(([name]) => name.endsWith('.xhtml'))
            .map(([, part]) => strFromU8(part))
            .join('')
        : bytes.toString('utf8')
    expect(text).toContain('Plain cell')
    expect(text).toContain('7 Caption kept')
    expect(text).toContain('Nested cell')
    expect(text).not.toContain('HIDDEN')
    expect(text).not.toContain('Output figures are net of rejects')
    expect(text).toContain('Energy includes electricity')
    expect(result.json().warnings).toContainEqual(
      expect.objectContaining({
        code: 'formatting_dropped',
        message: expect.stringContaining('hidden text'),
      }),
    )
  },
)

it('Word to EPUB writes its equations as MathML', async () => {
  const input = join(__dirname, '../../../fixtures/docs/16-equations.docx')
  const out = join(tempDir(), 'equations.epub')
  expect((await run(['convert', input, '--to', 'epub', '--out', out, '--json'])).code).toBe(0)
  const zip = unzipSync(readFileSync(out))
  // the text before the first Heading 1 is a chapter without equations
  expect(strFromU8(zip['OEBPS/chapter-2.xhtml']!)).toContain('<math')
  expect(strFromU8(zip['OEBPS/content.opf']!)).toMatch(/chapter-2\.xhtml"[^>]*properties="mathml"/)
})

it("a photo's camera data stays out of the HTML", async () => {
  const input = join(__dirname, '../../ooxml-repair/tests/fixtures/hidden-data.docx')
  const out = join(tempDir(), 'photo.html')
  const result = await run(['convert', input, '--to', 'html', '--out', out, '--json'])
  expect(result.code, result.stdout).toBe(0)
  const url = /data:image\/jpeg;base64,[\w+/=]+/.exec(readFileSync(out, 'utf8'))![0]
  expect(jpegMetadata(dataUrlBytes(url))).toBeNull()
})
