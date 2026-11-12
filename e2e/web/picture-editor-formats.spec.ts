// SPDX-License-Identifier: Apache-2.0
// The full editor's formats in the Picture tab (docs/spec/picture-editor.md, Full picture
// editor → Formats): a TGA opens and saves as TGA, and a page of a PDF opens after its
// page is chosen.
import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { colourPdf } from '../../packages/picture-editor/tests/pdf-fixture'
import { editor, fallbackFileApis, openFile, saveDownload } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** an uncompressed 24-bit TGA, 4 × 2, bottom row first, with the TGA 2.0 footer */
function tga(): Buffer {
  const header = [0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0, 2, 0, 24, 0]
  const pixels = Array.from({ length: 8 }, (_, i) => (i < 4 ? [255, 0, 0] : [0, 0, 255])).flat()
  const footer = [0, 0, 0, 0, 0, 0, 0, 0, ...Buffer.from('TRUEVISION-XFILE.\0', 'latin1')]
  return Buffer.from([...header, ...pixels, ...footer])
}

test('a TGA and a page of a PDF open in the Picture tab and the picture saves as TGA', async ({ page }, testInfo) => {
  await page.goto('/#/new/picture')
  await editor(page, 'picture')
  const tgaPath = testInfo.outputPath('small.tga')
  await writeFile(tgaPath, tga())
  await openFile(page, tgaPath)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('small.tga')
  const root = await editor(page, 'picture')
  await expect(root.getByText('4 × 2 px')).toBeVisible()

  // a PDF of two pages: the second one, chosen in the page dialog, becomes a layer
  const pdfPath = testInfo.outputPath('two-pages.pdf')
  await writeFile(
    pdfPath,
    colourPdf([
      { width: 72, height: 36, rgb: [1, 0, 0] },
      { width: 72, height: 36, rgb: [0, 1, 0] },
    ]),
  )
  const chooser = page.waitForEvent('filechooser')
  await root.getByRole('button', { name: 'Add picture as layer' }).click()
  await (await chooser).setFiles(pdfPath)
  const dialog = root.locator('[data-pe-dialog] [data-pe-pdf-page]')
  await expect(dialog).toBeVisible({ timeout: 30_000 })
  await expect(dialog).toContainText('of 2')
  await dialog.locator('[data-pe-pdf-page-number]').fill('2')
  await dialog.locator('[data-pe-pdf-page-ok]').click()
  await expect(root.locator('[data-pe-layer]')).toHaveCount(2)

  // Save writes a TGA again (run-length encoded true colour)
  const saved = await saveDownload(page, testInfo, 'small.tga', 'tga')
  expect(saved.bytes[2]).toBe(10)
  expect(saved.bytes.subarray(saved.bytes.length - 18).toString('latin1')).toBe('TRUEVISION-XFILE.\0')
})
