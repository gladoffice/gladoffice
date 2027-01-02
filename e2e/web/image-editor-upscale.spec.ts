// SPDX-License-Identifier: Apache-2.0
// Smart Upscale & Enhance (docs/spec/image-editor.md, Smart Upscale & Enhance): the model really
// runs in the browser on a small picture, in the background after Apply, the canvas doubles and
// one undo brings it back.
import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis, openFile } from './helpers'

test.slow()
const SLOW = 120_000

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** an uncompressed 24-bit TGA, 64 × 48, a checkerboard of 8 px squares, with the TGA 2.0 footer */
function tga(width = 64, height = 48): Buffer {
  // type 2 (uncompressed true colour), the size, 24 bits a pixel, bottom row first
  const header = Buffer.alloc(18)
  header[2] = 2
  header.writeUInt16LE(width, 12)
  header.writeUInt16LE(height, 14)
  header[16] = 24
  const pixels: number[] = []
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      pixels.push(...(((x >> 3) + (y >> 3)) % 2 ? [40, 90, 200] : [240, 200, 60]))
  const footer = [0, 0, 0, 0, 0, 0, 0, 0, ...Buffer.from('TRUEVISION-XFILE.\0', 'latin1')]
  return Buffer.from([...header, ...pixels, ...footer])
}

test('Image › Smart Upscale & Enhance 2x doubles the picture in the background and one undo restores it', async ({
  page,
}, testInfo) => {
  await page.goto('/#/new/image')
  await editor(page, 'image')
  const path = testInfo.outputPath('small.tga')
  await writeFile(path, tga())
  await openFile(page, path)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('small.tga')
  const root = await editor(page, 'image')
  const status = root.locator('.pe-status')
  await expect(status).toContainText('64 × 48')
  await root.locator('[data-pe-image-menu]').click()
  await root.getByRole('menuitem', { name: 'Smart Upscale & Enhance…' }).click()
  const dialog = root.getByRole('dialog', { name: 'Smart Upscale & Enhance', exact: true })
  // 2× is the default; the preview runs first (downloading the model on first use), then
  // the dialog says how long the job takes here
  await expect(dialog.locator('[data-upscale-scale="2"]')).toHaveAttribute('aria-checked', 'true')
  await expect(dialog.locator('[data-upscale-sizes]')).toContainText('64 × 48 px → 128 × 96 px')
  await expect(dialog.locator('[data-upscale-apply]')).toBeEnabled({ timeout: SLOW })
  await expect(dialog.locator('[data-upscale-estimate]')).toContainText(/About .+ on this device/)
  // Apply closes the dialog at once; the job runs in the background
  await dialog.locator('[data-upscale-apply]').click()
  await expect(dialog).toHaveCount(0)
  await expect(status).toContainText('128 × 96', { timeout: SLOW })
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(status).toContainText('64 × 48')
})

test("a design's picture is upscaled in its box and one undo restores it", async ({ page }) => {
  await page.goto('/')
  const buffer = await page.screenshot({
    clip: { x: 0, y: 0, width: 64, height: 48 },
    scale: 'css',
  })
  await page.locator('.create-card.design').click()
  const frame = await editor(page, 'design')
  await frame.getByRole('button', { name: 'Uploads', exact: true }).first().click()
  const uploads = frame.locator('[aria-label="Uploads"]')
  await uploads
    .locator('[data-uploads-input]')
    .setInputFiles({ name: 'small.png', mimeType: 'image/png', buffer })
  await uploads.locator('[role="button"][draggable="true"]').first().click()
  const picture = frame.locator(
    '[data-artboard-page]:not([data-page-thumb] *) [data-el-type="image"] img',
  )
  const width = () => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)
  await expect.poll(width).toBe(64)
  const box = await picture.boundingBox()
  await frame.locator('[data-upscale-open]').click()
  const apply = frame.locator('[data-upscale-apply]')
  await expect(apply).toBeEnabled({ timeout: SLOW })
  await apply.click()
  await expect.poll(width, { timeout: SLOW }).toBe(128)
  expect(await picture.boundingBox()).toEqual(box)
  await expect(frame.locator('[data-upscale-progress]')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(width).toBe(64)
})
