// SPDX-License-Identifier: Apache-2.0
// Filter › Smart Denoise… (docs/spec/image-editor.md, Smart Denoise): the model really runs in
// the browser on a small noisy picture, previews in the dialog, applies in the background as
// one undo step; a failed model download says so and Try again works. Chromium only (the model
// run is slow on the other engines' WebAssembly in CI); a build without the `denoise` pack has
// no Smart Denoise row and skips.
import { writeFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { noisyTga, openSmartDenoise, roughness } from './denoise-helpers'
import { editor, fallbackFileApis, openFile } from './helpers'

test.setTimeout(300_000)
const SLOW = 240_000

test.beforeEach(async ({ page }) => {
  test.skip(test.info().project.name !== 'chromium', 'the model run is checked on Chromium only')
  await fallbackFileApis(page)
})

async function openNoisy(page: Page, path: string): Promise<Locator> {
  await page.goto('/#/new/image')
  await editor(page, 'image')
  await writeFile(path, noisyTga())
  await openFile(page, path)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('noisy.tga')
  const dialog = await openSmartDenoise(await editor(page, 'image'))
  test.skip(!dialog, 'this build has no denoise pack')
  return dialog!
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
