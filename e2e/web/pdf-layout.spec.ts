// SPDX-License-Identifier: Apache-2.0
// Adapted from the imported gladoffice-pdf browser suite (cb677b18).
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

  // Undo the watermark, redo it.
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+Shift+z')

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
