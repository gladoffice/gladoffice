// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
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
  swap(
    '>Plain cell</w:t></w:r>',
    '>Plain cell</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t>HIDDENCELL</w:t></w:r>',
  )
  zip['word/document.xml'] = strToU8(xml)
  const path = join(tempDir(), 'reviewed.docx')
  writeFileSync(path, zipSync(zip))
  return path
}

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
    expect(text).not.toContain('HIDDEN')
    if (to !== 'txt') {
      expect(text).not.toContain('Output figures are net of rejects')
      expect(text).toContain('Energy includes electricity')
    }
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
  expect(strFromU8(zip['OEBPS/chapter-1.xhtml']!)).toContain('<math')
  expect(strFromU8(zip['OEBPS/content.opf']!)).toContain('properties="mathml"')
})
