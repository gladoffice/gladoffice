// SPDX-License-Identifier: Apache-2.0
// Batch recipes (docs/spec/conversions.md, 10.9): built, saved, run and shared on the Batch
// convert page.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { fallbackFileApis, repoRoot } from './helpers'

test.setTimeout(180_000)

const picture = readFileSync(resolve(repoRoot, 'e2e/fixtures/conversion-matrix/pic.png'))
/** the width in a PNG's header */
const widthOf = (png: Uint8Array) => Buffer.from(png).readUInt32BE(16)

const addStep = async (page: Page, step: string) => {
  await page.locator('[data-recipe-add]').click()
  await page.locator(`.menu-select-drop [role="option"][data-value="${step}"]`).click()
  await expect(page.locator(`[data-recipe-step="${step}"]`)).toBeVisible()
}

test('a recipe is built, saved, run on two pictures and opened from its link', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/#/convert')
  await page.locator('[data-convert-mode="recipe"]').check()
  await addStep(page, 'image-resize')
  await addStep(page, 'image-watermark')
  // without its text the watermark does not run
  await expect(page.locator('[data-recipe-missing]')).toBeVisible()
  await page
    .locator('[data-recipe-step="image-watermark"] [data-recipe-option="text"] input')
    .fill('DRAFT')
  await expect(page.locator('[data-recipe-missing]')).toHaveCount(0)
  await page.locator('[data-recipe-name]').fill('Half and marked')
  await page.locator('[data-recipe-act="save"]').click()
  await expect(page.locator('[data-recipe-picked]')).toContainText('Half and marked')

  await page.locator('[data-convert-input]').setInputFiles([
    { name: 'one.png', mimeType: 'image/png', buffer: picture },
    { name: 'two.png', mimeType: 'image/png', buffer: picture },
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('text') },
  ])
  await expect(page.locator('[data-convert-files] li')).toHaveCount(3)
  const download = page.waitForEvent('download', { timeout: 120_000 })
  await page.locator('[data-convert-run]').click()
  const entries = unzipSync(new Uint8Array(readFileSync((await (await download).path())!)))
  expect(Object.keys(entries).sort()).toEqual(['one.png', 'two.png'])
  expect(widthOf(entries['one.png']!)).toBe(widthOf(picture) / 2)
  await expect(page.locator('[data-convert-skipped]')).toContainText('notes.txt')

  // what the copied link holds: the recipe in the fragment
  const recipe = await page.evaluate(() => {
    const [saved] = JSON.parse(localStorage.getItem('gladoffice.convert.recipes')!)
    localStorage.removeItem('gladoffice.convert.recipes')
    return btoa(JSON.stringify({ ...saved, name: 'From a link' }))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, '')
  })
  await page.goto('about:blank')
  await page.goto(`/#/convert?recipe=${recipe}`)
  await expect(page.locator('[data-recipe-outside]')).toBeVisible()
  await expect(page.locator('[data-recipe-name]')).toHaveValue('From a link')
  await expect(page.locator('[data-recipe-step]')).toHaveCount(2)
  // shown, not run and not saved
  await expect(page.locator('[data-convert-progress]')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('gladoffice.convert.recipes'))).toBeNull()
})
