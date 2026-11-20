// SPDX-License-Identifier: Apache-2.0
// More adjustments (docs/spec/image-editor.md, Full picture editor → More adjustments and
// filters): Ctrl+L opens Levels, the output range previews on the canvas, OK is one step and
// Undo takes it back.
import { expect, test, type Locator } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** the colour in the middle of the editor's canvas */
async function centre(canvas: Locator): Promise<number[]> {
  return canvas.evaluate((node) => {
    const c = node as HTMLCanvasElement
    const d = c.getContext('2d')!.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data
    return [d[0]!, d[1]!, d[2]!]
  })
}

test('levels previews, applies and undoes, and Ctrl+L opens it', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(() => centre(canvas)).toEqual([255, 255, 255])
  const history = root.locator('[data-pe-panel="history"]')
  await expect(history.getByRole('button')).toHaveText(['Open'])

  // the Image menu lists Levels with its key
  await root.locator('[data-pe-image-menu]').click()
  // Image › Adjustments ▸ holds the adjustments (owner decision, 2026-11-21)
  await root.locator('[data-pe-adjustments]').hover()
  await expect(root.locator('[data-pe-command-levels]')).toContainText('Levels…')
  await page.keyboard.press('Escape')

  // Ctrl+L opens Levels over the histogram
  await page.keyboard.press('Control+l')
  const dialog = root.locator('[data-pe-dialog]')
  await expect(dialog.locator('[data-pe-histogram]')).toBeVisible()
  await expect(dialog.locator('[data-pe-markers="input"]')).toBeVisible()

  // dragging the output's white point to the middle darkens the preview, the layer stays
  const strip = (await dialog.locator('[data-pe-markers="output"]').boundingBox())!
  await page.mouse.move(strip.x + strip.width - 6, strip.y + strip.height / 2)
  await page.mouse.down()
  await page.mouse.move(strip.x + strip.width / 2, strip.y + strip.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await centre(canvas))[0]).toBeLessThan(140)
  await expect(history.getByRole('button')).toHaveText(['Open'])

  // Preview off shows the picture as it is
  await dialog.getByRole('checkbox', { name: 'Preview' }).uncheck()
  await expect.poll(() => centre(canvas)).toEqual([255, 255, 255])
  await dialog.getByRole('checkbox', { name: 'Preview' }).check()
  await expect.poll(async () => (await centre(canvas))[0]).toBeLessThan(140)

  // OK: one step named Levels
  await dialog.locator('[data-pe-adjust-ok]').click()
  await expect(dialog).toHaveCount(0)
  await expect(history.getByRole('button')).toHaveText(['Open', 'Levels'])
  const dark = await centre(canvas)
  expect(dark[0]).toBeLessThan(140)
  expect(dark[1]).toBe(dark[0])

  // Undo takes it back
  await page.keyboard.press('Control+z')
  await expect.poll(() => centre(canvas)).toEqual([255, 255, 255])
})
