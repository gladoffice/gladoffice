// SPDX-License-Identifier: Apache-2.0
// New-document sizes (docs/spec/editors/presentation.md, New-document sizes; video.md, 1): a
// new design opens A4 portrait, and its More and a new video's More open Resize with the
// sizes of that kind.
import { expect, test } from '@playwright/test'
import { editor, featureVideo, featureVideoOff } from './helpers'

test('a new design opens A4 portrait and More opens Resize with design sizes', async ({ page }) => {
  await page.goto('/new/design')
  const frame = await editor(page, 'design')
  await expect(frame.getByText('794 × 1123 px')).toBeVisible()
  const chooser = frame.locator('[data-new-sizes]')
  await expect(chooser.locator('[data-size]')).toHaveCount(3)
  // the new page shows whole, so its size chooser is in view
  await expect(chooser).toBeInViewport()
  await expect(chooser.locator('[data-size="a4-portrait"]')).toHaveAttribute('aria-pressed', 'true')
  await chooser.locator('[data-size="a4-landscape"]').click()
  await expect(frame.getByText('1123 × 794 px')).toBeVisible()
  await chooser.getByRole('button', { name: 'More' }).click()
  const dialog = frame.locator('dialog[open]')
  await expect(dialog.locator('h2')).toHaveText('Resize design')
  // the dialog starts on the design's orientation: A4 lists as 1123 × 794 in landscape
  await expect(dialog.locator('[data-preset="a4"] .preset-size')).toHaveText('1123 × 794 px')
  await expect(dialog.locator('[data-preset^="video-"]')).toHaveCount(0)
  await expect(dialog.locator('[data-preset]').first()).toHaveAttribute('data-preset', 'a3')
})

test("a new video's More opens Resize with video sizes", async ({ page }) => {
  test.skip(!featureVideo, featureVideoOff)
  await page.goto('/new/video')
  const frame = await editor(page, 'design')
  const chooser = frame.locator('[data-new-sizes]')
  await expect(chooser.locator('[data-size]')).toHaveCount(3)
  await chooser.getByRole('button', { name: 'More' }).click()
  const dialog = frame.locator('dialog[open]')
  await expect(dialog.locator('h2')).toHaveText('Resize video')
  await expect(dialog.locator('[data-preset="video-16-9"] .preset-size')).toHaveText(
    '1920 × 1080 px',
  )
  await expect(dialog.locator('[data-preset="a4"]')).toHaveCount(0)
})
