// SPDX-License-Identifier: Apache-2.0
// Adapted from the imported PDF editor browser suite (cb677b18).
import { fallbackFileApis } from './helpers'
import { openPdf, saveAndReopenPdf } from './pdf-helpers'

import { expect, test } from '@playwright/test'
import { PdfDocument } from '../../apps/pdf/src/engine/pdfium/document'
import { extractPageText } from '../../apps/pdf/src/engine/pdfium/text'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('pdf page layout operations survive save and reopen', async ({ page }, info) => {
  const frame = await openPdf(page)
  await expect(frame.getByTestId('page-0')).toBeVisible()

  await frame.getByTestId('tab-pages').click()
  // Rotate page 1 (current page) to the right.
  await frame.getByTestId('layout-rotate').click()
  await frame.getByTestId('rotate-right').click()
  await expect(frame.getByTestId('status-bar')).toContainText('Modified')

  // Delete page 2 through the dialog (range 2).
  await frame.getByTestId('layout-delete').click()
  await frame.getByText('Range').click()
  await frame.getByTestId('scope-range').fill('2')
  await frame.getByTestId('delete-submit').click()
  await expect(frame.getByTestId('page-count')).toHaveText(/1/)

  // Insert one blank page at the end.
  await frame.getByTestId('layout-insert').click()
  await frame.getByTestId('add-files-blank').click()
  await frame.getByText('At the end').click()
  await frame.getByTestId('add-files-submit').click()
  await expect(frame.getByTestId('page-count')).toHaveText(/2/)

  // Watermark on all pages.
  await frame.getByRole('button', { name: 'Watermark' }).click()
  await frame.getByTestId('watermark-text').fill('DRAFT')
  await frame.getByText('All (2)').click()
  await frame.getByTestId('watermark-submit').click()
  await expect(frame.getByTestId('busy')).toHaveCount(0)

  // Undo the watermark, redo it. Each reopens the document without a busy overlay, and a
  // key pressed meanwhile is ignored: Redo tells when it is through.
  const redo = frame.locator('[data-command="quick.redo"]')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(redo).toBeEnabled()
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(redo).toBeDisabled()

  const { bytes: saved, frame: reopened } = await saveAndReopenPdf(page, info, 'layout.pdf')
  await expect(reopened.getByTestId('page-count')).toContainText('2')
  const doc = await PdfDocument.open(saved)
  expect(doc.pageCount).toBe(2)
  expect(doc.pageInfo(0).rotation).toBe(1)
  expect(extractPageText(doc, 0)).toContain('Sample page 1')
  expect(extractPageText(doc, 0)).toContain('DRAFT')
  expect(extractPageText(doc, 1)).toContain('DRAFT')
  expect(extractPageText(doc, 1)).not.toContain('Sample page')
  doc.dispose()
})

test('a real right-click on a page thumbnail keeps its menu open', async ({ page }) => {
  // docs/spec/editors/pdf.md: where the menu opens on the press, the release must not
  // light-dismiss it
  const frame = await openPdf(page)
  const thumb = frame.getByTestId('thumb-0')
  await expect(thumb).toBeVisible()
  const box = (await thumb.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down({ button: 'right' })
  await page.mouse.up({ button: 'right' })
  const menu = frame.getByRole('menu')
  await expect(menu).toBeVisible()
  await page.waitForTimeout(300)
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('menuitem').first()).toBeVisible()
})
