// SPDX-License-Identifier: Apache-2.0
// Adapted from the imported gladoffice-pdf browser suite (cb677b18).
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { extractPageText } from '../../apps/pdf/src/engine/pdfium/text'
import { closeActive, fallbackFileApis, saveDownload } from './helpers'
import { inspectPdf, openPdf, subsetPdf } from './pdf-helpers'

// Route failures must reach the font loader rather than the shell service worker.
// The PDF font loader's own IndexedDB storage remains available for the warm-cache test.
test.use({ serviceWorkers: 'block' })

async function openForEditing(page: Page) {
  const frame = await openPdf(page, subsetPdf)
  await frame.getByTestId('home-edit').click()
  const run = frame.locator('[data-testid^="pdf-editor-run-"]').first()
  await expect(run).toContainText('quick brown fox')
  await run.click()
  await page.keyboard.press('End')
  return frame
}

async function saveText(page: Page, info: TestInfo, name: string) {
  const saved = await saveDownload(page, info, name)
  return inspectPdf(saved.bytes, (doc) => extractPageText(doc, 0))
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('pdf CJK edits load self-hosted fonts and reuse their cache', async ({ page }, info) => {
  const frame = await openForEditing(page)
  const font = page.waitForResponse(/\/NotoSansSC-Regular(?:-[^/]+)?\.ttf$/)
  await page.keyboard.insertText(' 中文测试')
  const response = await font
  expect(response.ok()).toBe(true)
  expect(new URL(response.url()).origin).toBe(new URL(page.url()).origin)
  await expect(frame.locator('[data-testid^="pdf-editor-run-"]').first()).toContainText('中文测试')
  await expect(frame.getByTestId('busy')).toHaveCount(0)
  await expect(frame.getByTestId('error-dialog')).toHaveCount(0)
  expect(await saveText(page, info, 'chinese.pdf')).toContain('中文测试')
  await closeActive(page)
  await page.reload()
  let requests = 0
  await page.route(/\/NotoSansSC-Regular(?:-[^/]+)?\.ttf$/, (route) => {
    requests++
    return route.abort()
  })
  const reopened = await openForEditing(page)
  await page.keyboard.insertText(' 日本語')
  await expect(reopened.locator('[data-testid^="pdf-editor-run-"]').first()).toContainText('日本語')
  await expect(reopened.getByTestId('busy')).toHaveCount(0)
  expect(await saveText(page, info, 'cached-cjk.pdf')).toContain('日本語')
  expect(requests).toBe(0)
})

test('pdf failed CJK font download keeps the original text', async ({ page }) => {
  await page.route(/\/NotoSansSC-Regular(?:-[^/]+)?\.ttf$/, (route) => route.abort())
  const frame = await openForEditing(page)
  await page.keyboard.insertText(' 中文测试')
  await expect(frame.getByTestId('error-dialog')).toBeVisible()
  await expect(frame.getByTestId('error-dialog')).toContainText('The edit was not applied')
  await expect(frame.getByTestId('status-bar')).not.toContainText('Modified')
  await expect(frame.locator('[data-testid^="pdf-editor-run-"]').first()).toContainText('lazy dog.')
})
