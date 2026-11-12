// SPDX-License-Identifier: Apache-2.0
// The e-book viewer (docs/spec/viewers.md, E-book): an EPUB opening, turning pages and
// remembering its place, Save As AZW3 reading back as the same book, and Docs' EPUB export.
// The books are written in the test with the package's own writer; nothing is downloaded.
import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { writeEpub } from '../../packages/ebook/src/epub-write'
import { sampleBook } from '../../packages/ebook/tests/fixtures'
import { closeActive, dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** the open book's viewer, once its first page is shown */
async function viewer(page: Page): Promise<Locator> {
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="ebook"]')
  await expect(root.locator('.gladoffice-file-menu-trigger')).toBeVisible({ timeout: 30_000 })
  await expect(root.locator('foliate-view')).toBeAttached()
  await expect(root.getByRole('slider', { name: 'Reading progress' })).toBeVisible()
  return root
}

const progress = (root: Locator) =>
  root.getByRole('slider', { name: 'Reading progress' }).inputValue().then(Number)

test('an EPUB opens, turns pages and remembers its place', async ({ page }) => {
  await page.goto('/')
  const epub = Buffer.from(writeEpub(sampleBook()))
  await dropFile(page, 'test-book.epub', epub, 'application/epub+zip')
  let root = await viewer(page)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('test-book')
  // selecting a word in the book's sandboxed page offers Highlight and Add note
  await expect.poll(() => page.frames().some((f) => f.url().startsWith('blob:'))).toBe(true)
  const text = page
    .frames()
    .find((f) => f.url().startsWith('blob:'))!
    .locator('p')
    .first()
  await expect(text).toBeVisible()
  const word = (await text.boundingBox())!
  await page.mouse.dblclick(word.x + 20, word.y + word.height / 2)
  await expect(root.getByRole('button', { name: 'Highlight', exact: true })).toBeVisible()
  await expect(root.getByRole('button', { name: 'Add note', exact: true })).toBeVisible()
  const start = await progress(root)
  const next = root.getByRole('button', { name: 'Next page' })
  for (let i = 0; i < 4; i++) await next.click()
  await expect.poll(() => progress(root)).toBeGreaterThan(start)
  // the arrow keys turn pages too
  await root.locator('.eb').focus()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowRight')
  const place = await progress(root)
  // the place is kept a moment after the last turn
  await page.waitForTimeout(800)
  await closeActive(page)
  await dropFile(page, 'test-book.epub', epub, 'application/epub+zip')
  root = await viewer(page)
  await expect.poll(() => progress(root)).toBe(place)
  // the contents mark the chapter being read
  await root.getByRole('button', { name: 'Contents, bookmarks and notes' }).click()
  await expect(root.getByRole('tab', { name: 'Contents' })).toHaveAttribute('aria-selected', 'true')
  await expect(root.locator('.eb-panel')).toContainText('Chapter One')
})

test('Save As AZW3 writes a file that opens again as the same book', async ({ page }, testInfo) => {
  await page.goto('/')
  await dropFile(
    page,
    'test-book.epub',
    Buffer.from(writeEpub(sampleBook())),
    'application/epub+zip',
  )
  await viewer(page)
  const { bytes } = await saveDownload(page, testInfo, 'test-book.azw3', 'azw3')
  expect(bytes.subarray(60, 68).toString('latin1')).toBe('BOOKMOBI')
  // the viewer stays on the original file
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('test-book.epub')
  await dropFile(page, 'test-book.azw3', bytes, 'application/vnd.amazon.mobi8-ebook')
  const root = await viewer(page)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('test-book.azw3')
  await root.getByRole('button', { name: 'Contents, bookmarks and notes' }).click()
  await expect(root.locator('.eb-panel')).toContainText('Chapter One')
  await expect(root.locator('.eb-panel')).toContainText('Part B')
  await expect(root.locator('.eb-panel')).toContainText('Chapter Two')
})

test('a Docs document exports to EPUB', async ({ page }) => {
  await page.goto('/#/new/docs')
  const docs = await editor(page, 'docs')
  const body = docs.locator('.ProseMirror').first()
  await body.click()
  await page.keyboard.type('A short book')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Its first paragraph.')
  const next = page.waitForEvent('download')
  await docs.locator('.gladoffice-file-menu-trigger').click()
  await docs.getByRole('menuitem', { name: 'Export', exact: true }).click()
  await docs.getByRole('menuitem', { name: 'EPUB (.epub)' }).click()
  const download = await next
  expect(download.suggestedFilename()).toMatch(/\.epub$/)
  const bytes = await readFile(await download.path())
  expect(bytes.subarray(30, 58).toString('latin1')).toBe('mimetypeapplication/epub+zip')
  expect(bytes.toString('latin1')).toContain('OEBPS/chapter-1.xhtml')
})
