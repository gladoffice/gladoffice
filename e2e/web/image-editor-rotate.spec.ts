// SPDX-License-Identifier: Apache-2.0
// Rotate and flip the image (docs/spec/image-editor.md, Rotate and flip the image).
import { expect, test } from '@playwright/test'
import { editor } from './helpers'

test('Image › Image rotation › Rotate 90° right makes a landscape image portrait and undo brings it back', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const status = root.locator('.pe-status')
  // a new image is 1200 × 800
  await expect(status).toContainText('1200 × 800')
  await root.locator('[data-pe-image-menu]').click()
  await root.locator('[data-pe-image-rotation]').hover()
  await root.getByRole('menuitem', { name: 'Rotate 90° right' }).click()
  await expect(status).toContainText('800 × 1200')
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(status).toContainText('1200 × 800')
})

test('Image › Image rotation › Rotate by angle… 30° grows the canvas and undo brings it back', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const status = root.locator('.pe-status')
  await expect(status).toContainText('1200 × 800')
  await root.locator('[data-pe-image-menu]').click()
  await root.locator('[data-pe-image-rotation]').hover()
  const rows = root.locator('[data-menubar-submenu] [role="menuitem"]')
  await expect(rows.first()).toBeVisible()
  const names = (await rows.allTextContents()).map((t) => t.trim())
  const at180 = names.findIndex((n) => n.startsWith('Rotate 180°'))
  expect(names[at180 + 3]).toMatch(/^Rotate by angle…/)
  await root.getByRole('menuitem', { name: 'Rotate by angle…' }).click()
  await root.locator('[data-pe-rotate-angle-value]').fill('30')
  await root.locator('[data-pe-rotate-angle-ok]').click()
  // 1200 · cos 30° + 800 · sin 30° = 1439.2, 1200 · sin 30° + 800 · cos 30° = 1292.8
  await expect(status).toContainText('1440 × 1293')
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(status).toContainText('1200 × 800')
})

test('the Move tool\'s Transform button starts the frame and shows the hint until Apply', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  await page.keyboard.press('v')
  const transform = root.locator('[data-pe-transform]')
  await expect(transform).toHaveText('Transform')
  await expect(transform).toHaveAttribute('title', /Transform \((Ctrl\+T, Ctrl\+Alt\+Shift\+T|⌘T, ⌥⇧⌘T)\)/)
  // drawn right after the Warp button
  const warp = await root.locator('[data-pe-mode="meshWarp"]').boundingBox()
  const box = await transform.boundingBox()
  expect(box!.x).toBeGreaterThan(warp!.x)
  await expect(root.locator('[data-pe-transform-hint]')).toHaveCount(0)
  await transform.click()
  await expect(root.locator('[data-pe-transform-hint]')).toBeVisible()
  await root.locator('[data-pe-transform-apply]').click()
  await expect(root.locator('[data-pe-transform-hint]')).toHaveCount(0)
  // the second key starts it too
  await page.keyboard.press('Control+Alt+Shift+T')
  await expect(root.locator('[data-pe-transform-apply]')).toBeVisible()
})

test('the Move tool\'s Rotate by angle… turns the layer in a pending frame', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const status = root.locator('.pe-status')
  await page.keyboard.press('v')
  await root.locator('[data-pe-rotate-frame]').click()
  await root.locator('[data-pe-rotate-angle-value]').fill('15')
  await root.locator('[data-pe-rotate-angle-ok]').click()
  await expect(root.locator('[data-pe-transform-apply]')).toBeVisible()
  await root.locator('[data-pe-transform-apply]').click()
  await expect(root.locator('[data-pe-transform-apply]')).toHaveCount(0)
  // the layer turned, the image did not
  await expect(status).toContainText('1200 × 800')
})
