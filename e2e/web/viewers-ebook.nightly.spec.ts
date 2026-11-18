// SPDX-License-Identifier: Apache-2.0
// The e-book viewer's Save As PDF read back (docs/spec/viewers.md, E-book › Save As): A5
// pages, each chapter starting a page, and real text under the page picture.
import { expect, test } from '@playwright/test'
import { PDFDocument, PDFDict, PDFName } from 'pdf-lib'
import { writeEpub } from '../../packages/ebook/src/epub-write'
import { sampleBook } from '../../packages/ebook/tests/fixtures'
import { dropFile, fallbackFileApis, saveDownload } from './helpers'

test.setTimeout(120_000)
test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('Save As PDF writes A5 pages with each chapter on its own and a text layer', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  // the text layer is drawn in Carlito, the layout's font; a text node holding a character
  // Carlito lacks (the sample's Japanese and emoji) stays in the page picture
  // (packages/pdf-text, readWords), so this book keeps to the characters Carlito has
  const sample = sampleBook()
  const book = {
    ...sample,
    chapters: sample.chapters.map((chapter) => ({
      ...chapter,
      xhtml: chapter.xhtml.replace(/ 日本語の文, emoji 📚/g, ''),
    })),
  }
  expect(book.chapters.map((chapter) => chapter.xhtml).join('')).not.toMatch(
    /\p{Script=Han}|\p{Script=Hiragana}|\p{Extended_Pictographic}/u,
  )
  await dropFile(page, 'test-book.epub', Buffer.from(writeEpub(book)), 'application/epub+zip')
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="ebook"]')
  await expect(root.getByRole('slider', { name: 'Reading progress' })).toBeVisible({
    timeout: 30_000,
  })
  const { bytes } = await saveDownload(page, testInfo, 'test-book.pdf', 'pdf')
  const pdf = await PDFDocument.load(bytes)
  // at least a page per chapter
  expect(pdf.getPageCount()).toBeGreaterThanOrEqual(book.chapters.length)
  for (const sheet of pdf.getPages()) {
    const { width, height } = sheet.getSize()
    // A5: 148 × 210 mm
    expect(width).toBeCloseTo((148 / 25.4) * 72, 0)
    expect(height).toBeCloseTo((210 / 25.4) * 72, 0)
    // the real text sits under the picture: every page has a font
    const resources = sheet.node.Resources()
    const fonts = resources?.lookupMaybe(PDFName.of('Font'), PDFDict)
    expect(fonts?.keys().length ?? 0).toBeGreaterThan(0)
  }
  // the tab stays on the book
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('test-book.epub')
})
