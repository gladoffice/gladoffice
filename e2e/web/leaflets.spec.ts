// SPDX-License-Identifier: Apache-2.0
// Folded leaflets (docs/spec/leaflets.md): the fold chosen in Resize design, its guides on the
// canvas, a new page as the other side, and the print PDF.
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { editor } from './helpers'

test('a roll fold shows its panels, a new page is its inside, and the PDF has marks', async ({
  page,
}, testInfo) => {
  await page.goto('/new/design')
  const frame = await editor(page, 'design')
  await frame.locator('[data-new-sizes] [data-size="a4-landscape"]').click()
  await expect(frame.getByText('1123 × 794 px')).toBeVisible()

  await frame.getByRole('button', { name: 'Resize', exact: true }).click()
  const resize = frame.getByRole('dialog', { name: 'Resize design' })
  await resize.locator('[data-fold-row]').getByRole('combobox').click()
  await frame.getByRole('option', { name: 'Roll fold (trifold)' }).click()
  await resize.getByRole('button', { name: 'Resize', exact: true }).click()
  await expect(resize).toBeHidden()

  const names = frame.locator('[data-fold-panel]')
  await expect(names).toHaveText(['Inside flap', 'Back cover', 'Cover'])
  await expect(frame.locator('[data-fold-line="v"]')).toHaveCount(2)

  await frame.locator('[data-command="toolbar.page.Add page"]').click()
  await expect(names).toHaveText(['Inside 1', 'Inside 2', 'Inside 3'])
  await page.screenshot({ path: testInfo.outputPath('inside.png') })

  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as PDF', { exact: true }).click()
  await dialog.getByText('Bleed and crop marks').click()
  await expect(dialog.locator('[data-command="dialog.export.marks"]')).toBeChecked()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const path = testInfo.outputPath('leaflet.pdf')
  await download.saveAs(path)
  const sheets = (await PDFDocument.load(await readFile(path))).getPages()
  expect(sheets).toHaveLength(2)
  for (const sheet of sheets) {
    const trim = sheet.getTrimBox()
    // A4 landscape in points, inside a larger sheet
    expect(trim.width).toBeCloseTo(842, -1)
    expect(trim.height).toBeCloseTo(595, -1)
    expect(sheet.getWidth()).toBeGreaterThan(trim.width + 16)
  }
})

test('undo takes the fold away in one step', async ({ page }) => {
  await page.goto('/new/design')
  const frame = await editor(page, 'design')
  await frame.getByRole('button', { name: 'Resize', exact: true }).click()
  const resize = frame.getByRole('dialog', { name: 'Resize design' })
  await resize.locator('[data-fold-row]').getByRole('combobox').click()
  await frame.getByRole('option', { name: 'Half fold' }).click()
  await resize.getByRole('button', { name: 'Horizontal', exact: true }).click()
  await resize.getByRole('button', { name: 'Resize', exact: true }).click()
  await expect(frame.locator('[data-fold-line="h"]')).toHaveCount(1)
  await page.keyboard.press('Control+z')
  await expect(frame.locator('[data-fold-line]')).toHaveCount(0)
  await expect(frame.locator('[data-fold-panel]')).toHaveCount(0)
})
