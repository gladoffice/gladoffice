// SPDX-License-Identifier: Apache-2.0
// Crop in the Image tab (docs/spec/image-editor.md, Selection tools › Crop): an aspect
// preset fits the frame, Apply cuts the picture to it as one undo step.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test("crop with an aspect preset changes the picture's size and undo restores it", async ({
  page,
}) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const status = root.locator('.pe-status')
  await expect(status).toContainText('1200 × 800 px')
  // Crop is the only tool of its group: a click on the rail chooses it
  await root.locator('[data-pe-group="crop"]').click()
  await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute(
    'data-pe-tool',
    'crop',
  )
  const apply = root.locator('[data-pe-crop-apply]')
  await expect(apply).toBeDisabled()
  // the shared Select: its trigger opens the list, a row picks
  await root.locator('[data-pe-crop-aspect]').click()
  await root.locator('[role="option"][data-value="1:1"]').click()
  await expect(apply).toBeEnabled()
  await apply.click()
  await expect(status).toContainText('800 × 800 px')
  await expect(apply).toBeDisabled()
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(status).toContainText('1200 × 800 px')
  await root.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(status).toContainText('800 × 800 px')
})
