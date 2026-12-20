// SPDX-License-Identifier: Apache-2.0
// New PDF (PDF-030, docs/spec/parity/pdf.md): Home and the command palette create a
// blank PDF; Open PDF stays in the command palette.
import { expect, test } from '@playwright/test'
import { appMounted, editor, fallbackFileApis, saveDownload } from './helpers'
import { inspectPdf } from './pdf-helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('New PDF opens a blank page that saves as a PDF', async ({ page }, testInfo) => {
  await page.locator('.create-card.pdf').click()
  const frame = await editor(page, 'pdf')
  await expect(frame.getByTestId('page-0').locator('canvas').first()).toBeVisible()
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Untitled PDF')
  const saved = await saveDownload(page, testInfo, 'blank.pdf')
  expect(await inspectPdf(new Uint8Array(saved.bytes), (doc) => doc.pageCount)).toBe(1)
})

test('the command palette still opens a PDF', async ({ page }) => {
  // Ctrl+K pressed before the shell listened was lost (ci.yml burn-ins, 2026-12-20)
  await appMounted(page)
  await page.keyboard.press('Control+k')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('option', { name: 'Open PDF' }).click()
  expect((await chooser).isMultiple()).toBe(true)
})
