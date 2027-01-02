// SPDX-License-Identifier: Apache-2.0
// The full editor's formats in the Image tab (docs/spec/image-editor.md, Full image
// editor → Formats): a TGA opens and saves as TGA, and a page of a PDF opens after its
// page is chosen.
import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { colourPdf } from '../../packages/image-editor/tests/pdf-fixture'
import { dropFile, editor, fallbackFileApis, openFile, saveDownload } from './helpers'

test.slow()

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

test('a TGA and a page of a PDF open in the Image tab and the picture saves as TGA', async ({
  page,
}, testInfo) => {
  await page.goto('/#/new/image')
  await editor(page, 'image')
  const tgaPath = testInfo.outputPath('small.tga')
  await writeFile(tgaPath, tga())
  await openFile(page, tgaPath)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('small.tga')
  const root = await editor(page, 'image')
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
  await root.getByRole('button', { name: 'Add image as layer' }).click()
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
  expect(saved.bytes.subarray(saved.bytes.length - 18).toString('latin1')).toBe(
    'TRUEVISION-XFILE.\0',
  )
})

test('a picture of more than 4 megapixels opens with its own colours', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName === 'webkit' && process.platform === 'linux',
    "Linux WebKit's GPU drawing leaves a large bitmap black in a worker",
  )
  await page.goto('/#/new/image')
  await editor(page, 'image')
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 2400
    canvas.height = 2000
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'rgb(200, 80, 40)'
    ctx.fillRect(0, 0, 2400, 2000)
    return canvas.toDataURL('image/png').split(',')[1]!
  })
  await dropFile(page, 'large.png', Buffer.from(png, 'base64'), 'image/png')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('large.png')
  const root = await editor(page, 'image')
  await expect(root.getByText('2400 × 2000 px')).toBeVisible()
  const middle = () =>
    root.locator('[data-pe-canvas]').evaluate((node) => {
      const c = node as HTMLCanvasElement
      return [...c.getContext('2d')!.getImageData(c.width >> 1, c.height >> 1, 1, 1).data]
    })
  await expect.poll(middle).toEqual([200, 80, 40, 255])
})
