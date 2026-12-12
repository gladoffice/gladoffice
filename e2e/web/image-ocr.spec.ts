// SPDX-License-Identifier: Apache-2.0
// Recognize text in the image editor (docs/spec/image-editor.md, Recognize text; owner decision
// 2026-11-20): the shared Tesseract reads a generated PNG with known English text from our own
// origin, the text shows with Copy, and Add as text layers is one undo step.
import { expect, test } from '@playwright/test'
import { dropTextPicture, editor } from './helpers'

test('image editor recognizes the text of a generated PNG', async ({ page }) => {
  test.setTimeout(90_000)
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const external: string[] = []
  const origin = new URL(page.url()).origin
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== origin) external.push(r.url())
  })
  await dropTextPicture(root.locator('[data-pe-canvas]'), 'Hello Glad Office')
  const layers = root.locator('[data-pe-layer]')
  await expect(layers).toHaveCount(2)

  await root.locator('[data-pe-image-menu]').click()
  await root.locator('[data-command="image.image.recognise-text"]').click()
  const dialog = root.locator('[data-pe-dialog] [data-pe-ocr]')
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('[data-pe-ocr-area]')).toHaveText('Whole image')
  // the UI is English: English alone, no choice needed
  await expect(dialog.locator('[data-pe-ocr-language]')).toHaveAttribute('value', 'eng')
  await dialog.locator('[data-pe-ocr-recognise]').click()
  const text = dialog.locator('[data-pe-ocr-text]')
  await expect(text).toBeVisible({ timeout: 60_000 })
  await expect(text).toHaveValue(/Hello\s+Glad\s+Office/i)
  await expect(dialog.locator('[data-pe-ocr-copy]')).toBeVisible()

  await dialog.locator('[data-pe-ocr-add]').click()
  await expect(dialog).toHaveCount(0)
  await expect(layers).toHaveCount(3)
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(layers).toHaveCount(2)
  expect(external).toEqual([])
})
