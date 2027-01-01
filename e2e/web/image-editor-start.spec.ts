// SPDX-License-Identifier: Apache-2.0
// The start card of a new image and Canvas size (docs/spec/image-editor.md, Start card and
// canvas size; owner decision 2026-11-14, #15).
import { expect, test } from '@playwright/test'

test('a new image starts at a chosen size from the start card and Canvas size extends it', async ({
  page,
}) => {
  await page.goto('/#/new/image')
  // not the shared `editor` helper: it starts drawing at once
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="image"]')
  const card = root.locator('[data-pe-start]')
  await expect(card).toBeVisible({ timeout: 120_000 })
  await expect(card.locator('[data-pe-start-open]')).toBeVisible()
  await expect(card.locator('[data-pe-start-library]')).toBeVisible()
  await expect(card.locator('[data-pe-start-paste]')).toHaveCount(0)
  // each size field holds its unit
  for (const side of ['width', 'height']) {
    const field = card.locator(`[data-pe-start-${side}]`)
    const box = (await field.boundingBox())!
    const unit = (await field.locator('xpath=following-sibling::*').boundingBox())!
    expect(unit.x + unit.width, side).toBeLessThan(box.x + box.width)
  }
  // the shared Selects: a trigger opens its list, a row picks
  await card.locator('[data-pe-start-preset]').click()
  await card.locator('[role="option"][data-value="1080x1080"]').click()
  await card.locator('[data-pe-start-background]').click()
  await card.locator('[role="option"][data-value="transparent"]').click()
  await card.locator('[data-pe-start-draw]').click()
  await expect(card).toHaveCount(0)
  const status = root.locator('.pe-status')
  await expect(status).toContainText('1080 × 1080')
  // the creation is no undo step
  await expect(root.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()

  await root.locator('[data-pe-image-menu]').click()
  await root.locator('[data-pe-command-canvasSize]').click()
  await root.locator('[data-pe-canvas-width]').fill('1200')
  await root.locator('[data-pe-anchor="0"]').click()
  await root.locator('[data-pe-canvas-ok]').click()
  await expect(status).toContainText('1200 × 1080')
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(status).toContainText('1080 × 1080')
})
