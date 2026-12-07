// SPDX-License-Identifier: Apache-2.0
// Render image's picture (docs/spec/scene3d.md, Render image): the exported PNG has the size
// asked for and shows the scene, not an empty background. Needs WebGL, so it runs in a browser.
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { fallbackFileApis, feature3d, feature3dOff } from './helpers'

test.skip(!feature3d, feature3dOff)
test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('Render image writes a PNG of the asked size that shows the cube', async ({ page }) => {
  await page.goto('/')
  await page.locator('.create-card.scene3d').click()
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="scene3d"]')
  await expect(root.locator('.s3-viewport canvas')).toBeVisible()
  await root.getByRole('button', { name: 'Add', exact: true }).click()
  await root.getByRole('menuitem', { name: 'Cube', exact: true }).click()
  await expect(root.getByRole('treeitem').filter({ hasText: 'Cube' })).toBeVisible()
  await root.getByRole('button', { name: 'Render image', exact: true }).click()
  const dialog = root.getByRole('dialog')
  await dialog.locator('[data-testid="render-width"]').fill('320')
  await dialog.locator('[data-testid="render-height"]').fill('240')
  // the shared Select: open the list, pick the row
  await dialog.locator('[data-testid="render-format"]').click()
  await dialog.locator('[role="option"][data-value="png"]').click()
  const download = page.waitForEvent('download')
  await dialog.locator('[data-testid="render-start"]').click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/\.png$/)
  const bytes = await readFile((await file.path())!)
  // the PNG signature, then IHDR's width and height
  expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG')
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([320, 240])
  // the share of pixels unlike the top-left corner (the background): the cube is drawn
  const share = await page.evaluate(async (base64) => {
    const data = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([data], { type: 'image/png' }))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const g = canvas.getContext('2d')!
    g.drawImage(bitmap, 0, 0)
    const px = g.getImageData(0, 0, bitmap.width, bitmap.height).data
    let other = 0
    for (let i = 0; i < px.length; i += 4)
      if (
        Math.abs(px[i]! - px[0]!) + Math.abs(px[i + 1]! - px[1]!) + Math.abs(px[i + 2]! - px[2]!) >
        24
      )
        other++
    return other / (px.length / 4)
  }, bytes.toString('base64'))
  expect(share).toBeGreaterThan(0.02)
})
