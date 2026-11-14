// SPDX-License-Identifier: Apache-2.0
// Menus beside File and a picture dropped on the canvas (docs/spec/image-editor.md, Tool
// rail › Menus beside File and A picture dropped on the canvas; owner decision 2026-11-14, #40).
import { expect, test } from '@playwright/test'
import { editor } from './helpers'

test('the menus sit beside File and a picture dropped on the canvas becomes a layer', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  // File, then Edit, Select, Image and Filter, in one row above the options bar
  const row = root.locator('.pe-file-row')
  for (const menu of ['edit', 'select', 'image', 'filter'])
    await expect(row.locator(`[data-pe-${menu}-menu]`)).toBeVisible()
  await expect(root.locator('[data-pe-options] [data-pe-image-menu]')).toHaveCount(0)

  const layers = root.locator('[data-pe-layer]')
  await expect(layers).toHaveCount(1)
  const tabs = await page.locator('.tab').count()
  // a small red PNG dropped on the canvas
  await root.locator('[data-pe-canvas]').evaluate(async (canvas) => {
    const c = new OffscreenCanvas(64, 64)
    const g = c.getContext('2d')!
    g.fillStyle = '#ff0000'
    g.fillRect(0, 0, 64, 64)
    const blob = await c.convertToBlob({ type: 'image/png' })
    const data = new DataTransfer()
    data.items.add(new File([blob], 'red.png', { type: 'image/png' }))
    const box = canvas.getBoundingClientRect()
    const at = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 }
    canvas.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: data, ...at }))
    canvas.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data, ...at }))
  })
  await expect(layers).toHaveCount(2)
  // it stays in this tab: no second tab opened for the file
  await expect(page.locator('.tab')).toHaveCount(tabs)
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(layers).toHaveCount(1)
})
