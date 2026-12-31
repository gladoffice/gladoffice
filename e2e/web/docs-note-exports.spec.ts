// SPDX-License-Identifier: Apache-2.0
// What Docs' HTML and EPUB exports leave out and append (docs/spec/docs-export-lifecycle.md,
// What an export leaves out): tracked deletions, hidden text, headers and the notes at a page's
// foot stay out, and the notes follow the text, linked with their marks.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { openRibbonTab } from './docs-ribbon-helpers'
import { confirmHtmlExport, dropFile, editor, fallbackFileApis, repoRoot } from './helpers'

/** File > Export > `format`, as its bytes */
async function exported(page: Page, frame: FrameLocator, format: string): Promise<Buffer> {
  const next = page.waitForEvent('download', { timeout: 60_000 })
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: 'Export', exact: true }).click()
  await frame.getByRole('menuitem', { name: format, exact: true }).click()
  if (format.startsWith('HTML')) await confirmHtmlExport(frame)
  return readFile((await (await next).path())!)
}

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const occurrences = (text: string, part: string) => text.split(part).length - 1

/**
 * the notes fixture with note 1's mark deleted by Track Changes, hidden text in the body and in
 * note 2, notes marked in a caption and a text box, and a link to one of Word's own bookmarks
 */
async function reviewed(): Promise<Buffer> {
  const zip = unzipSync(
    await readFile(resolve(repoRoot, 'fixtures/docs/12-footnotes-endnotes.docx')),
  )
  const mark =
    '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="1"/></w:r>'
  const xml = strFromU8(zip['word/document.xml']!)
  expect(xml).toContain(mark)
  const hidden = '<w:r><w:rPr><w:vanish/></w:rPr><w:t>HIDDENTEXT</w:t></w:r>'
  const char = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
  const caption =
    `<w:p>${char('begin')}<w:r><w:instrText> SEQ Figure </w:instrText></w:r>${char('separate')}` +
    `<w:r><w:t>7</w:t></w:r>${char('end')}<w:r><w:t xml:space="preserve"> Caption</w:t></w:r>` +
    '<w:r><w:footnoteReference w:id="5"/></w:r></w:p>'
  const box =
    '<w:p><w:r><w:pict xmlns:v="urn:schemas-microsoft-com:vml"><v:shape style="width:120pt;height:60pt">' +
    '<v:textbox><w:txbxContent><w:p><w:r><w:t>Boxed words</w:t></w:r>' +
    '<w:r><w:footnoteReference w:id="4"/></w:r></w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>'
  const link =
    '<w:p><w:hyperlink w:anchor="_Ref77"><w:r><w:t>To the target</w:t></w:r></w:hyperlink></w:p>' +
    '<w:p><w:bookmarkStart w:id="977" w:name="_Ref77"/><w:r><w:t>Target</w:t></w:r><w:bookmarkEnd w:id="977"/></w:p>'
  zip['word/document.xml'] = strToU8(
    xml
      .replace(
        mark,
        `<w:del w:id="950" w:author="Ann">${mark}<w:r><w:delText>DELETEDTEXT</w:delText></w:r></w:del>` +
          hidden,
      )
      .replace('<w:tbl>', `${caption}${box}${link}<w:tbl>`),
  )
  const notes = strFromU8(zip['word/footnotes.xml']!)
  const words = 'supplier’s calorific value.</w:t></w:r>'
  expect(notes).toContain(words)
  zip['word/footnotes.xml'] = strToU8(notes.replace(words, words + hidden))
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
    // the page, not the text box on it
    await expect(frame.locator('.editor-scroll .doc-page.tiptap')).toContainText(
      'Notes and Sources',
    )
    const bytes = await exported(page, frame, format)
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
    // each mark leads to its note and back, one in a table cell, a caption or a text box too
    for (const anchor of ['footnote-2', 'footnote-4', 'footnote-5', 'footnote-6', 'endnote-1'])
      for (const part of [`id="ref-${anchor}"`, `id="note-${anchor}"`])
        expect(occurrences(text, part), part).toBe(1)
    // in the text and in the caption
    const mark = format.startsWith('HTML')
      ? /<sup[^>]*><a href="#note-footnote-5">\d+<\/a><\/sup>/g
      : /<sup[^>]*><a href="[^"]*#note-footnote-5" epub:type="noteref">\d+<\/a><\/sup>/g
    expect(text.match(mark)).toHaveLength(2)
    expect(text).toContain('Boxed words')
    expect(occurrences(text, 'id="_Ref77"')).toBe(1)
    expect(text).toMatch(/href="[^"]*#_Ref77"/)
  })

test('Docs Export HTML from Outline view has all the text, floating pictures and their paragraphs too', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await readFile(resolve(repoRoot, 'fixtures/docs/07-images-floating.docx'))
  await dropFile(page, 'Floating.docx', bytes, DOCX)
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.editor-scroll .tiptap')).toContainText('Floating Pictures')
  await openRibbonTab(frame, 'view')
  await frame.locator('.ribbon-body').getByRole('button', { name: 'Outline', exact: true }).click()
  await expect(frame.locator('.doc-zoom')).toHaveClass(/view-outline/)
  const html = (await exported(page, frame, 'HTML (single file)')).toString('utf8')
  for (const words of [
    'Safety performance improved across the network',
    'Capital requests for these projects total',
    'Training hours per employee rose to twenty-six',
  ])
    expect(occurrences(html, words), words).toBe(1)
  expect(occurrences(html, '<img ')).toBe(6)
  expect(html).not.toMatch(/display:none|visibility:hidden/)
})
