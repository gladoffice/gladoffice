// SPDX-License-Identifier: Apache-2.0
// Adapted from the imported PDF editor browser suite (cb677b18).
import { expect, test, type Page } from '@playwright/test'
import { extractPageText, pageTextObjectFonts } from '../../apps/pdf/src/engine/pdfium/text'
import { fallbackFileApis, saveDownload } from './helpers'
import { inspectPdf, openPdf, subsetPdf } from './pdf-helpers'

// Route failures must reach the font loader rather than the shell service worker.
test.use({ serviceWorkers: 'block' })

async function openForEditing(page: Page) {
  const frame = await openPdf(page, subsetPdf)
  await frame.getByTestId('tab-edit').click()
  const run = frame.locator('[data-testid^="pdf-editor-run-"]').first()
  await expect(run).toContainText('quick brown fox')
  await run.click()
  await page.keyboard.press('End')
  return frame
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

// docs/spec/fonts.md, PDF editor: the CJK fallback is the GladOffice Noto Sans SC, read
// from its unicode-range files on our origin and embedded as subsets.
test('pdf CJK edits embed subsets of the GladOffice Noto font from our origin', async ({
  page,
}, info) => {
  const fonts: string[] = []
  page.on('request', (request) => {
    if (/\.(woff2|ttf)(\?|$)/.test(request.url())) fonts.push(request.url())
  })
  const frame = await openForEditing(page)
  await page.keyboard.insertText(' 中文测试')
  await expect(frame.locator('[data-testid^="pdf-editor-run-"]').first()).toContainText('中文测试')
  await expect(frame.getByTestId('busy')).toHaveCount(0)
  await expect(frame.getByTestId('error-dialog')).toHaveCount(0)
  expect(fonts.some((url) => url.endsWith('.woff2'))).toBe(true)
  // our origin, or our font site (docs/spec/architecture.md, Fonts site)
  const fontSite = process.env.GLADOFFICE_TEST_FONTS_URL
  for (const url of fonts)
    if (!fontSite || !url.startsWith(fontSite))
      expect(new URL(url).origin).toBe(new URL(page.url()).origin)
  expect(fonts.filter((url) => /NotoSans(SC|TC|JP)-Regular/.test(url))).toEqual([])
  const saved = await saveDownload(page, info, 'chinese.pdf')
  await inspectPdf(saved.bytes, (doc) => {
    expect(extractPageText(doc, 0)).toContain('中文测试')
    expect(pageTextObjectFonts(doc, 0).map((font) => font.baseFont)).toContainEqual(
      expect.stringMatching(/NotoSansSC/),
    )
  })
})

// docs/spec/pdf-reading-ui.md: typing never stops for a font.
test('letters typed while a fallback font loads are all saved', async ({ page }, info) => {
  let release = () => {}
  const allTyped = new Promise<void>((resolve) => (release = resolve))
  await page.route(/NotoSans-Regular[^/]*\.ttf(\?|$)/, async (route) => {
    await allTyped
    await route.continue()
  })
  const frame = await openForEditing(page)
  await page.keyboard.type(' Wiś')
  await expect(frame.getByTestId('busy')).toBeVisible()
  await page.keyboard.type('niewskx')
  await page.keyboard.press('Backspace')
  await page.keyboard.type('a')
  const run = frame.locator('[data-testid^="pdf-editor-run-"]').first()
  await expect(run).toContainText('dog. Wiśniewska')
  release()
  await expect(frame.getByTestId('busy')).toHaveCount(0)
  await expect(run).toContainText('dog. Wiśniewska')
  const saved = await saveDownload(page, info, 'name.pdf')
  await inspectPdf(saved.bytes, (doc) => {
    expect(extractPageText(doc, 0)).toContain('dog. Wiśniewska')
  })
})

test('pdf failed CJK font download keeps the original text', async ({ page }) => {
  await page.route(/\.woff2(\?|$)/, (route) => route.abort())
  const frame = await openForEditing(page)
  await page.keyboard.insertText(' 中文测试')
  await expect(frame.getByTestId('error-dialog')).toBeVisible()
  await expect(frame.getByTestId('error-dialog')).toContainText('The edit was not applied')
  await expect(frame.getByTestId('status-bar')).not.toContainText('Modified')
  await expect(frame.locator('[data-testid^="pdf-editor-run-"]').first()).toContainText('lazy dog.')
})
