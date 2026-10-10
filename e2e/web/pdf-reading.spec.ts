// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { createBlankDocument } from '../../apps/pdf/src/engine/pdfium/create'
import { PdfDocument } from '../../apps/pdf/src/engine/pdfium/document'
import { rotatePages } from '../../apps/pdf/src/engine/pdfium/pages'
import { closeActive, editor, fallbackFileApis, saveDownload } from './helpers'
import { openPdf } from './pdf-helpers'

test('PDF facing rows, safe keyboard navigation and Save As reading restore preserve the source bytes', async ({
  page,
}, info) => {
  const doc = await PdfDocument.open(await createBlankDocument(4, { width: 600, height: 800 }))
  rotatePages(doc, [1], 1)
  const source = doc.save()
  doc.dispose()
  const path = info.outputPath('reading-source.pdf')
  await writeFile(path, source)
  await fallbackFileApis(page)
  await page.goto('/')
  const frame = await openPdf(page, path)
  await frame.getByTestId('view-facing-pages').click()
  await expect(frame.getByTestId('view-facing-pages')).toHaveAttribute('aria-pressed', 'true')
  const first = (await frame.getByTestId('page-0').boundingBox())!
  const second = (await frame.getByTestId('page-1').boundingBox())!
  expect(second.y).toBeCloseTo(first.y, 0)
  expect(second.x).toBeGreaterThan(first.x + first.width)
  const stage = frame.getByTestId('page-stage')
  await stage.focus()
  await page.keyboard.press('ArrowRight')
  await expect(frame.getByTestId('page-input')).toHaveValue('3')
  await frame.getByTestId('page-input').focus()
  await page.keyboard.press('ArrowLeft')
  await expect(frame.getByTestId('page-input')).toHaveValue('3')
  // Custom zoom makes the final row tall enough for a nonzero fractional position.
  await frame.getByTestId('zoom-select').selectOption('1.5')
  await stage.evaluate((element) => {
    element.scrollTop = 1300
  })
  await expect.poll(() => stage.evaluate((element) => element.scrollTop)).toBe(1300)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
  const saved = await saveDownload(page, info, 'reading-saved.pdf')
  expect(saved.bytes).toEqual(Buffer.from(source))
  await expect.poll(() => stage.evaluate((element) => element.scrollTop)).toBe(1300)
  const position = await stage.evaluate((element) => element.scrollTop)
  await closeActive(page)
  await page
    .locator('#recent-list')
    .getByRole('button')
    .filter({ hasText: saved.download.suggestedFilename() })
    .first()
    .click()
  const reopened = await editor(page, 'pdf')
  await expect(reopened.getByTestId('view-facing-pages')).toHaveAttribute('aria-pressed', 'true')
  await expect(reopened.getByTestId('zoom-select')).toHaveValue('1.5')
  await expect
    .poll(() => reopened.getByTestId('page-stage').evaluate((element) => element.scrollTop))
    .toBeCloseTo(position, 0)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})
