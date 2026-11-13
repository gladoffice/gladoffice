// SPDX-License-Identifier: Apache-2.0
// Rotate and flip the image (docs/spec/picture-editor.md, Rotate and flip the image).
import { expect, test } from '@playwright/test'
import { editor } from './helpers'

test('Image › Rotate 90° right makes a landscape image portrait and undo brings it back', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'picture')
  const status = root.locator('.pe-status')
  // a new image is 1200 × 800
  await expect(status).toContainText('1200 × 800')
  await root.locator('[data-pe-image-menu]').click()
  await root.getByRole('menuitem', { name: 'Rotate 90° right' }).click()
  await expect(status).toContainText('800 × 1200')
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(status).toContainText('1200 × 800')
})
