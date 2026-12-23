// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors.md, PDF ribbon and adding pages.
import { resolve } from 'node:path'
import { expect, test, type FrameLocator } from '@playwright/test'
import { encodeRgbaAsPng } from '../../apps/pdf/src/engine/convert'
import { extractPageText } from '../../apps/pdf/src/engine/pdfium/text'
import { editor, fallbackFileApis, repoRoot, saveDownload } from './helpers'
import { inspectPdf, openPdf } from './pdf-helpers'

const docx = resolve(repoRoot, 'apps/docs/tests/encrypted-fixtures/office-agile-plain.docx')

function solidPng(w: number, h: number, rgb: [number, number, number]): Promise<Uint8Array> {
  const rgba = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i++) rgba.set([...rgb, 255], i * 4)
  return encodeRgbaAsPng({ rgba, width: w, height: h })
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('PDF creates a two-page PDF from two pictures in a new tab', async ({ page }, info) => {
  const original = await openPdf(page)
  await original.getByTestId('home-combine').click()
  const dialog = original.getByTestId('add-files-dialog')
  // Combine starts from the open document; this one is made of the pictures only
  await dialog.getByTestId('add-files-remove').click()
  await expect(dialog.getByTestId('add-files-empty')).toBeVisible()
  const chooser = page.waitForEvent('filechooser')
  await dialog.getByTestId('add-files-choose').click()
  await (
    await chooser
  ).setFiles([
    {
      name: 'wide.png',
      mimeType: 'image/png',
      buffer: Buffer.from(await solidPng(200, 100, [255, 0, 0])),
    },
    {
      name: 'tall.png',
      mimeType: 'image/png',
      buffer: Buffer.from(await solidPng(100, 300, [0, 0, 255])),
    },
  ])
  await expect(dialog.getByTestId('add-files-row')).toHaveCount(2)
  await expect(dialog.getByTestId('add-files-total')).toHaveText('2 pages in all')
  await dialog.getByTestId('add-files-submit').click()
  await expect(page.locator('.tab')).toHaveCount(2)
  await expect(page.getByRole('tab', { name: /sample\.pdf/ })).not.toHaveClass(/dirty/)
  const made = await editor(page, 'pdf')
  await expect(made.getByTestId('page-count')).toContainText('2')
  const saved = await saveDownload(page, info, 'pictures.pdf')
  await inspectPdf(saved.bytes, (doc) => {
    expect(doc.pageCount).toBe(2)
    // each page has its picture's shape
    expect(doc.pageInfo(0).width).toBeGreaterThan(doc.pageInfo(0).height)
    expect(doc.pageInfo(1).height).toBeGreaterThan(doc.pageInfo(1).width)
  })
})

test("PDF inserts a Word document's pages after page 1", async ({ page }, info) => {
  test.slow()
  const frame = await openPdf(page)
  await expect(frame.getByTestId('page-count')).toContainText('2')
  await frame.getByTestId('tab-pages').click()
  await frame.getByTestId('layout-insert').click()
  const dialog = frame.getByTestId('add-files-dialog')
  const chooser = page.waitForEvent('filechooser')
  await dialog.getByTestId('add-files-choose').click()
  await (await chooser).setFiles(docx)
  await expect(dialog.getByTestId('add-files-row')).toContainText('Word')
  await dialog.getByTestId('add-files-after').check()
  await dialog.getByTestId('add-files-page').fill('1')
  await dialog.getByTestId('add-files-submit').click()
  await expect(dialog).toHaveCount(0, { timeout: 90_000 })
  await expect(frame.getByTestId('page-count')).toContainText('3')
  // the open document took the pages: no new tab
  await expect(page.locator('.tab')).toHaveCount(1)
  const saved = await saveDownload(page, info, 'with-word.pdf')
  await inspectPdf(saved.bytes, (doc) => {
    expect(doc.pageCount).toBe(3)
    expect(extractPageText(doc, 0)).toContain('Sample page 1')
    expect(extractPageText(doc, 1)).toContain('Lorem ipsum')
    expect(extractPageText(doc, 2)).toContain('Sample page 2')
  })
})

async function verticalOverflow(frame: FrameLocator) {
  return frame.getByTestId('ribbon-panel').evaluate((panel) => ({
    overflowY: getComputedStyle(panel).overflowY,
    // Firefox rounds the band's subpixel content up to one more pixel than it shows
    fits: panel.scrollHeight <= panel.clientHeight + 1,
  }))
}

test('PDF ribbon has no vertical scrollbar at 1280, 1024 and 768 px', async ({ page }) => {
  const frame = await openPdf(page)
  for (const width of [1280, 1024, 768]) {
    await page.setViewportSize({ width, height: 800 })
    // the tab strip and the groups fit the new width in the frame after the resize
    await frame
      .locator('body')
      .evaluate(
        () =>
          new Promise<void>((done) =>
            requestAnimationFrame(() => requestAnimationFrame(() => done())),
          ),
      )
    for (const id of ['home', 'pages', 'convert', 'edit', 'review', 'forms', 'protect']) {
      const tab = frame.getByTestId(`tab-${id}`)
      if (!(await tab.isVisible())) {
        await frame.getByTestId('tab-more').click()
        await frame.getByTestId(`tab-more-${id}`).click()
      } else if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click()
      await expect(tab).toHaveAttribute('aria-selected', 'true')
      const overflow = await verticalOverflow(frame)
      expect(overflow, `${id} at ${width}`).toEqual({ overflowY: 'hidden', fits: true })
      // every large button has the same width
      const widths = await frame
        .getByTestId('ribbon-panel')
        .locator('[data-ribbon-group] > div > button[data-tip]')
        .evaluateAll((buttons) => [
          // buttons inside a closed group menu have no box
          ...new Set(buttons.map((b) => b.getBoundingClientRect().width).filter((w) => w > 0)),
        ])
      for (const w of widths) expect([64]).toContain(Math.round(w))
    }
    await frame.getByTestId('tab-home').click()
  }
})

test('PDF tabs that do not fit go into the overflow menu at 390 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const frame = await openPdf(page)
  await expect(frame.getByTestId('tab-home')).toBeVisible()
  await expect(frame.getByTestId('tab-more')).toBeVisible()
  await frame.getByTestId('tab-more').click()
  await expect(frame.getByTestId('tab-more-protect')).toBeVisible()
  await frame.getByTestId('tab-more-protect').click()
  // the chosen tab takes a place in the strip
  await expect(frame.getByTestId('tab-protect')).toBeVisible()
  await expect(frame.getByTestId('tab-protect')).toHaveAttribute('aria-selected', 'true')
  const overflow = await verticalOverflow(frame)
  expect(overflow).toEqual({ overflowY: 'hidden', fits: true })
  // the page itself never scrolls sideways
  expect(await frame.locator('html').evaluate((html) => html.scrollWidth <= html.clientWidth)).toBe(
    true,
  )
})

test('PDF Edit tab is shown on open', async ({ page }) => {
  const frame = await openPdf(page)
  await expect(frame.getByTestId('tab-edit')).toBeVisible()
  await expect(frame.getByTestId('home-find')).toHaveText('Search')
  await expect(frame.getByTestId('home-type-text')).toHaveCount(0)
  // choosing it starts editing text and images
  await frame.getByTestId('tab-edit').click()
  await expect(frame.locator('[data-testid^="pdf-editor-run-"]').first()).toBeVisible()
})

test('PDF Home Edit button opens the Edit tab and starts editing', async ({ page }) => {
  const frame = await openPdf(page)
  await frame.getByTestId('home-edit').click()
  await expect(frame.getByTestId('tab-edit')).toHaveAttribute('aria-selected', 'true')
  await expect(frame.locator('[data-testid^="pdf-editor-run-"]').first()).toBeVisible()
})
