// SPDX-License-Identifier: Apache-2.0
// Pixels outside the canvas (docs/spec/image-editor.md, Pixels outside the canvas): a layer keeps
// what leaves the canvas, and Image › Reveal All grows the canvas to show it.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editor } from './helpers'

/** a new 1200 × 800 image with a second layer filled edge to edge, active */
async function filledLayer(page: Page) {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const status = root.locator('.pe-status')
  await expect(status).toContainText('1200 × 800 px')
  await page.keyboard.press('ControlOrMeta+Alt+Shift+n')
  await expect(root.locator('[data-pe-layer]')).toHaveCount(2)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Alt+Backspace')
  await page.keyboard.press('ControlOrMeta+d')
  return { root, status }
}

async function revealAll(root: Locator) {
  await root.locator('[data-pe-image-menu]').click()
  await root.locator('[data-pe-reveal-all]').click()
}

async function cropSquare(root: Locator, deleteCropped: boolean) {
  await root.locator('[data-pe-group="crop"]').click()
  const remove = root.locator('[data-pe-crop-delete]')
  if (deleteCropped) await remove.check()
  else await expect(remove).not.toBeChecked()
  await root.locator('[data-pe-crop-aspect]').click()
  await root.locator('[role="option"][data-value="1:1"]').click()
  await root.locator('[data-pe-crop-apply]').click()
}

test('moving a layer off the canvas and Image › Reveal All brings it back', async ({ page }) => {
  const { root, status } = await filledLayer(page)
  await page.keyboard.press('v')
  // ten nudges of 10 px: the layer reaches 100 px past the right edge
  for (let i = 0; i < 10; i++) await page.keyboard.press('Shift+ArrowRight')
  await revealAll(root)
  await expect(status).toContainText('1300 × 800 px')
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(status).toContainText('1200 × 800 px')
})

test('Crop with Delete cropped pixels off keeps the cut pixels for Reveal All', async ({
  page,
}) => {
  const { root, status } = await filledLayer(page)
  await cropSquare(root, false)
  await expect(status).toContainText('800 × 800 px')
  await revealAll(root)
  await expect(status).toContainText('1200 × 800 px')
  // with Delete cropped pixels on, nothing is left outside to reveal
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(status).toContainText('1200 × 800 px')
  await cropSquare(root, true)
  await expect(status).toContainText('800 × 800 px')
  await revealAll(root)
  await expect(status).toContainText('800 × 800 px')
})
