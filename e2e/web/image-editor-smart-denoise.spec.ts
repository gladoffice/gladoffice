// SPDX-License-Identifier: Apache-2.0
// Filter › Smart Denoise… (docs/spec/image-editor.md, Smart Denoise): the model really runs in
// the browser on a small noisy picture, previews in the dialog, applies in the background as
// one undo step; a failed model download says so and Try again works. Chromium only (the model
// run is slow on the other engines' WebAssembly in CI); a build without the `denoise` pack has
// no Smart Denoise row and skips.
import { writeFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis, openFile } from './helpers'

test.setTimeout(300_000)
const SLOW = 240_000

test.beforeEach(async ({ page }) => {
  test.skip(test.info().project.name !== 'chromium', 'the model run is checked on Chromium only')
  await fallbackFileApis(page)
})

/** a 24-bit TGA (top row first) of a grey ramp with strong, fixed-seed noise */
function noisyTga(width = 256, height = 192): Buffer {
  const file = Buffer.alloc(18 + width * height * 3)
  file[2] = 2
  file.writeUInt16LE(width, 12)
  file.writeUInt16LE(height, 14)
  file[16] = 24
  file[17] = 0x20
  let seed = 7
  const noise = () => ((seed = (seed * 1103515245 + 12345) >>> 0) % 81) - 40
  for (let p = 0; p < width * height; p++) {
    const base = 60 + Math.round((140 * (p % width)) / width)
    for (let c = 0; c < 3; c++) file[18 + p * 3 + c] = Math.max(0, Math.min(255, base + noise()))
  }
  return file
}

/** the mean difference of neighbouring pixels in the middle of the canvas: the noise */
function roughness(canvas: Locator): Promise<number> {
  return canvas.evaluate((node) => {
    const c = node as HTMLCanvasElement
    const size = 40
    const x0 = Math.floor(c.width / 2 - size / 2)
    const y0 = Math.floor(c.height / 2 - size / 2)
    const d = c.getContext('2d')!.getImageData(x0, y0, size, size).data
    let sum = 0
    for (let y = 0; y < size; y++)
      for (let x = 1; x < size; x++)
        sum += Math.abs(d[(y * size + x) * 4]! - d[(y * size + x - 1) * 4]!)
    return sum / (size * (size - 1))
  })
}

async function openNoisy(page: Page, path: string): Promise<Locator> {
  await page.goto('/#/new/image')
  await editor(page, 'image')
  await writeFile(path, noisyTga())
  await openFile(page, path)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('noisy.tga')
  const root = await editor(page, 'image')
  await expect(root.locator('.pe-status')).toContainText('256 × 192')
  await root.locator('[data-pe-filter-menu]').click()
  const row = root.locator('[data-pe-command-smartDenoise]')
  test.skip((await row.count()) === 0, 'this build has no denoise pack')
  await row.click()
  return root.getByRole('dialog', { name: 'Smart Denoise', exact: true })
}

test('smart denoise previews, applies in the background and undoes', async ({ page }, testInfo) => {
  const dialog = await openNoisy(page, testInfo.outputPath('noisy.tga'))
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  const history = root.locator('[data-pe-panel="history"]')
  await expect(history.getByRole('button')).toHaveText(['Open'])
  const noisy = await roughness(canvas)

  // the preview runs first (downloading the model on first use), then the estimate shows
  await expect(dialog.locator('[data-upscale-apply]')).toBeEnabled({ timeout: SLOW })
  await expect(dialog.locator('[data-upscale-estimate]')).toContainText(/About .+ on this device/)
  await expect(dialog.locator('[data-denoise-grain]')).toHaveValue('0')

  // Apply closes the dialog at once; the job runs in the background, then one step
  await dialog.locator('[data-upscale-apply]').click()
  await expect(dialog).toHaveCount(0)
  await expect(history.getByRole('button')).toHaveText(['Open', 'Smart Denoise'], {
    timeout: SLOW,
  })
  await expect.poll(() => roughness(canvas)).toBeLessThan(noisy / 2)

  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => roughness(canvas)).toBe(noisy)
})

test('a failed model download says so and Try again works', async ({ page }, testInfo) => {
  // the model's pieces, at a URL of their content (models/<sha>/), fail to download
  await page.context().route('**/models/**', (route) => route.abort())
  const dialog = await openNoisy(page, testInfo.outputPath('noisy.tga'))
  const status = dialog.locator('[data-upscale-status]')
  await expect(status).toHaveAttribute('data-upscale-status', 'offline', { timeout: SLOW })
  await expect(status).toContainText('The model could not be downloaded.')
  await expect(dialog.locator('[data-upscale-apply]')).toBeDisabled()

  // the connection is back: Try again previews, and Apply is ready
  await page.context().unroute('**/models/**')
  await dialog.locator('[data-upscale-retry]').click()
  await expect(dialog.locator('[data-upscale-apply]')).toBeEnabled({ timeout: SLOW })
  await expect(status).toHaveAttribute('data-upscale-status', 'ready')
})
