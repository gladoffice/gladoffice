// SPDX-License-Identifier: Apache-2.0
// The image editor's auto adjustments (docs/spec/image-editor.md, Auto adjustments): Auto Tone
// from the Image menu, the Levels dialog's gray-point eyedropper on a canvas click, and Auto
// Enhance's dialog, each one step that undo takes back.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** the canvas pixel at the middle, or `dx` canvas pixels right of it */
async function pixel(canvas: Locator, dx = 0): Promise<number[]> {
  return canvas.evaluate((node, dx) => {
    const c = node as HTMLCanvasElement
    const d = c
      .getContext('2d')!
      .getImageData(Math.floor(c.width / 2) + dx, Math.floor(c.height / 2), 1, 1).data
    return [d[0]!, d[1]!, d[2]!]
  }, dx)
}

/** a new white picture with a thick black stroke across its middle, then flattened by Levels' output range to 80–170 */
async function lowContrast(page: Page) {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await root.locator('[data-pe-size]').fill('30')
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width / 2 - 80, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2, { steps: 10 })
  await page.mouse.up()
  await expect.poll(async () => (await pixel(canvas))[0]).toBeLessThan(20)
  await root.locator('[data-pe-image-menu]').click()
  await root.locator('[data-pe-adjustments]').hover()
  await root.locator('[data-pe-command-levels]').click()
  const dialog = root.locator('[data-pe-dialog]')
  await dialog.locator('[data-pe-levels-output="low"]').fill('80')
  await dialog.locator('[data-pe-levels-output="high"]').fill('170')
  await dialog.locator('[data-pe-adjust-ok]').click()
  await expect(dialog).toHaveCount(0)
  await expect.poll(async () => (await pixel(canvas))[0]).toBeGreaterThan(70)
  return { root, canvas, box, history: root.locator('[data-pe-panel="history"]') }
}

test('auto tone from the Image menu applies and undoes', async ({ page }) => {
  const { root, canvas, history } = await lowContrast(page)
  await expect(history.getByRole('button')).toHaveText(['Open', 'Brush', 'Levels'])
  await root.locator('[data-pe-image-menu]').click()
  await expect(root.locator('[data-pe-command-autoTone]')).toContainText('Auto Tone')
  await root.locator('[data-pe-command-autoTone]').click()
  await expect(history.getByRole('button')).toHaveText(['Open', 'Brush', 'Levels', 'Auto Tone'])
  // the stroke goes back toward black
  await expect.poll(async () => (await pixel(canvas))[0]).toBeLessThan(30)
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(async () => (await pixel(canvas))[0]).toBeGreaterThan(70)
})

test('levels eyedropper sets the gray point from a canvas click', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  // a warm cast over a light grey (a gray point can only neutralise channels below white)
  await root.locator('[data-pe-image-menu]').click()
  await root.locator('[data-pe-adjustments]').hover()
  await root.locator('[data-pe-command-levels]').click()
  const dialog = root.locator('[data-pe-dialog]')
  await dialog.locator('[data-pe-levels-output="high"]').fill('170')
  await dialog.locator('[data-pe-adjust-ok]').click()
  await expect(dialog).toHaveCount(0)
  await root.locator('[data-pe-image-menu]').click()
  await root.locator('[data-pe-adjustments]').hover()
  await root.locator('[data-pe-command-photoFilter]').click()
  await dialog.locator('[data-pe-slider="density"]').fill('60')
  await dialog.locator('[data-pe-adjust-ok]').click()
  await expect(dialog).toHaveCount(0)
  const [r, , b] = await pixel(canvas)
  expect(r! - b!).toBeGreaterThan(20)

  // Levels: the gray eyedropper, then a click in the middle of the canvas
  await root.locator('[data-pe-image-menu]').click()
  await root.locator('[data-pe-adjustments]').hover()
  await root.locator('[data-pe-command-levels]').click()
  const grey = dialog.locator('[data-pe-pick="grey"]')
  await grey.click()
  await expect(grey).toHaveAttribute('aria-pressed', 'true')
  const box = (await canvas.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(grey).toHaveAttribute('aria-pressed', 'false')
  // previewed: the picked colour turns neutral
  await expect
    .poll(async () => {
      const [r, g, b] = await pixel(canvas)
      return Math.max(r!, g!, b!) - Math.min(r!, g!, b!)
    })
    .toBeLessThanOrEqual(4)
  await dialog.locator('[data-pe-adjust-ok]').click()
  const history = root.locator('[data-pe-panel="history"]')
  await expect(history.getByRole('button')).toHaveText(['Open', 'Levels', 'Photo filter', 'Levels'])
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect
    .poll(async () => (await pixel(canvas))[0]! - (await pixel(canvas))[2]!)
    .toBeGreaterThan(20)
})

test('auto enhance previews, applies the checked steps and undoes', async ({ page }) => {
  const { root, canvas, history } = await lowContrast(page)
  await root.locator('[data-pe-image-menu]').click()
  await root.locator('[data-pe-command-autoEnhance]').click()
  const dialog = root.locator('[data-pe-dialog]')
  const steps = dialog.locator('[data-pe-auto-step]')
  await expect(steps).toHaveCount(3)
  // a grey picture: no colour step; the tone step is checked with its finding
  const tone = dialog.locator('[data-pe-auto-step="tone"]')
  await expect(tone.locator('[data-pe-auto-step-on]')).toBeChecked()
  await expect(tone.locator('[data-pe-auto-finding]')).not.toHaveText('Looks fine')
  await expect(dialog).toContainText('open it from Image › Adjustments to fine-tune')
  // previewed on the canvas before OK
  await expect.poll(async () => (await pixel(canvas))[0]).toBeLessThan(40)
  await expect(history.getByRole('button')).toHaveText(['Open', 'Brush', 'Levels'])
  // the tone step left out: the preview goes back
  await tone.locator('[data-pe-auto-step-on]').uncheck()
  await expect.poll(async () => (await pixel(canvas))[0]).toBeGreaterThan(70)
  await tone.locator('[data-pe-auto-step-on]').check()
  await dialog.locator('[data-pe-adjust-ok]').click()
  await expect(history.getByRole('button')).toHaveText(['Open', 'Brush', 'Levels', 'Auto Enhance'])
  await expect.poll(async () => (await pixel(canvas))[0]).toBeLessThan(40)
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(async () => (await pixel(canvas))[0]).toBeGreaterThan(70)
})
