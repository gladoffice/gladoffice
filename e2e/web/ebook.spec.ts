// SPDX-License-Identifier: Apache-2.0
// The e-book viewer (docs/spec/viewers.md, E-book): an EPUB opening, turning pages and
// remembering its place, Save As AZW3 reading back as the same book, and Docs' EPUB export.
// The books are written in the test with the package's own writer; nothing is downloaded.
import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { xhtmlDocument } from '../../packages/ebook/src/book'
import { writeEpub } from '../../packages/ebook/src/epub-write'
import { sampleBook } from '../../packages/ebook/tests/fixtures'
import { closeActive, dropFile, editor, fallbackFileApis, saveDownload } from './helpers'
import { independentlyReadPdfText } from './pdf-helpers'

test.slow()

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** the open book's viewer, once its first page is shown */
async function viewer(page: Page): Promise<Locator> {
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="ebook"]')
  await expect(root.locator('.gladoffice-file-menu-trigger')).toBeVisible({ timeout: 120_000 })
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
  // one turn at a time: a turn asked for while the last one still settles is not taken
  const turns = (act: () => Promise<void>) =>
    expect.poll(async () => {
      await act()
      return progress(root)
    })
  const start = await progress(root)
  await turns(() => root.getByRole('button', { name: 'Next page' }).click()).toBeGreaterThan(start)
  // the arrow keys turn pages too
  await root.locator('.eb').focus()
  const right = await progress(root)
  await turns(() => page.keyboard.press('ArrowLeft')).toBeLessThan(right)
  const left = await progress(root)
  await turns(() => page.keyboard.press('ArrowRight')).toBeGreaterThan(left)
  // the place is kept a moment after the last turn: at the page shown now
  const kept = () =>
    page.evaluate(() => {
      const stored = localStorage.getItem('gladoffice.ebook.readerState')
      const books = stored ? (JSON.parse(stored) as { books: object }).books : {}
      const [book] = Object.values(books) as { fraction?: number }[]
      return Math.round((book?.fraction ?? NaN) * 1000)
    })
  await expect.poll(async () => (await kept()) - (await progress(root))).toBe(0)
  const place = await progress(root)
  await closeActive(page)
  await dropFile(page, 'test-book.epub', epub, 'application/epub+zip')
  root = await viewer(page)
  await expect.poll(() => progress(root)).toBe(place)
  // the contents mark the chapter being read
  await root.getByRole('button', { name: 'Contents, bookmarks and notes' }).click()
  await expect(root.getByRole('tab', { name: 'Contents' })).toHaveAttribute('aria-selected', 'true')
  await expect(root.locator('.eb-panel')).toContainText('Chapter One')
})

test('an in-book link and the arrow keys work from inside the page', async ({ page }) => {
  // WebKit runs no listener inside the page's script-less sandboxed frame; the viewer relays
  // links and keys from outside (docs/spec/viewers.md, E-book)
  await page.goto('/')
  const book = sampleBook()
  book.chapters[0]!.xhtml = book.chapters[0]!.xhtml.replace(
    '<h1>Chapter One</h1>',
    '<h1>Chapter One</h1><p><a id="jump" href="chapter-2.xhtml#end">Jump to the end</a></p>',
  )
  await dropFile(page, 'link-book.epub', Buffer.from(writeEpub(book)), 'application/epub+zip')
  const root = await viewer(page)
  const frame = async () => {
    await expect.poll(() => page.frames().some((f) => f.url().startsWith('blob:'))).toBe(true)
    return page.frames().find((f) => f.url().startsWith('blob:'))!
  }
  await expect(root.locator('.eb-chapter')).toHaveText('Chapter One')
  // a key pressed after clicking into the page turns it
  await (await frame()).locator('p').nth(1).click()
  const start = await progress(root)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => progress(root)).toBeGreaterThan(start)
  // the paginator ignores a key while its turn still animates: press again only then
  await expect(async () => {
    if ((await progress(root)) !== start) await page.keyboard.press('ArrowLeft')
    await expect.poll(() => progress(root), { timeout: 2_000 }).toBe(start)
  }).toPass({ timeout: 30_000 })
  // the link goes to the place it names, and the page frame stays in the book; the
  // paginator ignores a link for 100 ms after a turn (paginator.js #locked): click again
  // when the first click fell in that window
  await expect(async () => {
    if ((await root.locator('.eb-chapter').textContent()) !== 'Chapter Two')
      await (await frame()).locator('#jump').click({ timeout: 2_000 })
    await expect(root.locator('.eb-chapter')).toHaveText('Chapter Two', { timeout: 2_000 })
  }).toPass({ timeout: 30_000 })
  expect(page.frames().every((f) => !/^https?:\/\/(?!127\.0\.0\.1|localhost)/.test(f.url()))).toBe(
    true,
  )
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

// docs/spec/viewers.md, E-book › Save As › PDF: Carlito draws no CJK and no emoji; the
// GladOffice script fallbacks draw the CJK text, and an emoji stays in the page picture
// without taking the rest of its paragraph with it
test('Save As PDF keeps CJK text and the words around an emoji as real text', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  const paragraphs = [
    '中文段落写得很清楚。',
    '日本語の文章です。',
    '한국어 문장입니다.',
    'Read 📚 with emoji here.',
  ]
  const sample = sampleBook()
  const book = {
    ...sample,
    chapters: [
      {
        href: 'chapter-1.xhtml',
        title: 'Chapter One',
        xhtml: xhtmlDocument(
          'Chapter One',
          `<h1>Chapter One</h1>${paragraphs.map((text) => `<p>${text}</p>`).join('')}`,
          { lang: 'en' },
        ),
      },
    ],
    files: sample.files.filter((file) => file.href !== 'images/pic.png'),
    toc: [{ label: 'Chapter One', href: 'chapter-1.xhtml' }],
  }
  await dropFile(page, 'cjk-book.epub', Buffer.from(writeEpub(book)), 'application/epub+zip')
  await viewer(page)
  const { bytes } = await saveDownload(page, testInfo, 'cjk-book.pdf', 'pdf')
  const text = (await independentlyReadPdfText(bytes)).replace(/\s+/g, '')
  for (const paragraph of paragraphs.slice(0, 3))
    expect(text).toContain(paragraph.replace(/\s+/g, ''))
  expect(text).toContain('Read')
  expect(text).toContain('withemojihere.')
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
