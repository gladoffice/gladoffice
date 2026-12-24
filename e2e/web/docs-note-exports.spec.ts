// SPDX-License-Identifier: Apache-2.0
// What Docs' HTML and EPUB exports leave out and append (docs/spec/docs-export-lifecycle.md,
// What an export leaves out): tracked deletions, hidden text, headers and the notes at a page's
// foot stay out, and the notes follow the text, linked with their marks.
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { confirmHtmlExport, dropFile, editor, fallbackFileApis, repoRoot } from './helpers'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const occurrences = (text: string, part: string) => text.split(part).length - 1

/** the notes fixture with note 1's mark deleted by Track Changes, and hidden text */
async function reviewed(): Promise<Buffer> {
  const zip = unzipSync(
    await readFile(resolve(repoRoot, 'fixtures/docs/12-footnotes-endnotes.docx')),
  )
  const mark =
    '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="1"/></w:r>'
  const xml = strFromU8(zip['word/document.xml']!)
  expect(xml).toContain(mark)
  zip['word/document.xml'] = strToU8(
    xml.replace(
      mark,
      `<w:del w:id="950" w:author="Ann">${mark}<w:r><w:delText>DELETEDTEXT</w:delText></w:r></w:del>` +
        '<w:r><w:rPr><w:vanish/></w:rPr><w:t>HIDDENTEXT</w:t></w:r>',
    ),
  )
  return Buffer.from(zipSync(zip))
}

for (const format of ['HTML (single file)', 'EPUB (.epub)'])
  test(`Docs Export ${format} has the notes once, after the text, and nothing deleted or hidden`, async ({
    page,
  }) => {
    await fallbackFileApis(page)
    await page.goto('/')
    await dropFile(page, 'Reviewed.docx', await reviewed(), DOCX)
    const frame = await editor(page, 'docs')
    await expect(frame.locator('.editor-scroll .tiptap')).toContainText('Notes and Sources')
    const next = page.waitForEvent('download', { timeout: 60_000 })
    await frame.locator('.gladoffice-file-menu-trigger').click()
    await frame.getByRole('menuitem', { name: 'Export', exact: true }).click()
    await frame.getByRole('menuitem', { name: format, exact: true }).click()
    if (format.startsWith('HTML')) await confirmHtmlExport(frame)
    const bytes = await readFile((await (await next).path())!)
    const text = format.startsWith('HTML')
      ? bytes.toString('utf8')
      : Object.entries(unzipSync(bytes))
          .filter(([name]) => /chapter-\d+\.xhtml$/.test(name))
          .map(([, part]) => strFromU8(part))
          .join('')
    expect(text).not.toMatch(/DELETEDTEXT|HIDDENTEXT|Output figures are net of rejects/)
    for (const note of ['Energy includes electricity', 'Methodology: plant figures'])
      expect(occurrences(text, note), note).toBe(1)
    expect(text.indexOf('Energy includes electricity')).toBeGreaterThan(
      text.indexOf('As noted in footnote'),
    )
    // each mark leads to its note and back, the one in a table cell too
    for (const anchor of ['footnote-2', 'footnote-6', 'endnote-1'])
      for (const part of [`id="ref-${anchor}"`, `#note-${anchor}"`, `id="note-${anchor}"`])
        expect(occurrences(text, part), part).toBe(1)
  })
