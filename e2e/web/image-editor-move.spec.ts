// SPDX-License-Identifier: Apache-2.0
// The image editor's Move tool as Photoshop's and Photopea's (docs/spec/image-editor.md, Tools ›
// Move: Transform handles, Hover outline, Align).
import { expect, test, type Locator, type Page } from '@playwright/test'
import { pickColor } from './color-field'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** the colours on the editor's canvas at shares of its width and height */
async function colours(canvas: Locator, points: [number, number][]): Promise<number[][]> {
  return canvas.evaluate((node, list) => {
    const c = node as HTMLCanvasElement
    const ctx = c.getContext('2d')!
    return list.map(([x, y]) => [
      ...ctx
        .getImageData(Math.floor(c.width * x!), Math.floor(c.height * y!), 1, 1)
        .data.slice(0, 3),
    ])
  }, points)
}
const colourAt = async (canvas: Locator, x: number, y: number) =>
  (await colours(canvas, [[x, y]]))[0]!
async function drag(page: Page, canvas: Locator, from: [number, number], to: [number, number]) {
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 8 })
  await page.mouse.up()
}
/** a new image with a red box from `from` to `to` (shares of the canvas) on a layer of its own, active */
async function openWithBox(page: Page, from: [number, number], to: [number, number]) {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect.poll(() => colourAt(canvas, 0.5, 0.5)).toEqual([255, 255, 255])
  await page.keyboard.press('ControlOrMeta+Alt+Shift+n')
  await expect(root.locator('[data-pe-layer]')).toHaveCount(2)
  await page.keyboard.press('m')
  await drag(page, canvas, from, to)
  await pickColor(root.locator('[data-pe-foreground]'), '#ff0000')
  await page.keyboard.press('Alt+Backspace')
  await page.keyboard.press('ControlOrMeta+d')
  await expect
    .poll(() => colourAt(canvas, (from[0] + to[0]) / 2, (from[1] + to[1]) / 2))
    .toEqual([255, 0, 0])
  return { root, canvas }
}

test('a drag of a corner handle scales the layer', async ({ page }) => {
  const { root, canvas } = await openWithBox(page, [0.4, 0.4], [0.5, 0.5])
  await page.keyboard.press('v')
  expect(await colourAt(canvas, 0.55, 0.55)).toEqual([255, 255, 255])
  // the handles' code loads with the tool's first paint; until then the corner moves the layer
  await expect(async () => {
    const box = (await canvas.boundingBox())!
    await page.mouse.move(box.x + box.width * 0.5 + 1, box.y + box.height * 0.5)
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5)
    await expect(canvas).toHaveCSS('cursor', 'nwse-resize', { timeout: 500 })
  }).toPass({ timeout: 60_000 })
  // the bottom-right corner's handle, dragged out: twice the size about the top-left corner
  await drag(page, canvas, [0.5, 0.5], [0.6, 0.6])
  const apply = root.locator('[data-pe-transform-apply]')
  await expect(apply).toBeVisible()
  await apply.click()
  await expect(apply).toHaveCount(0)
  await expect.poll(() => colourAt(canvas, 0.57, 0.57)).toEqual([255, 0, 0])
  expect(await colourAt(canvas, 0.42, 0.42)).toEqual([255, 0, 0])
  expect(await colourAt(canvas, 0.63, 0.63)).toEqual([255, 255, 255])
})

test('the hover outline follows the pointer', async ({ page }) => {
  const { root, canvas } = await openWithBox(page, [0.4, 0.4], [0.5, 0.5])
  // the white background active: the red box's layer is the one a click would pick
  await root.locator('[data-pe-layer="0"] .pe-layer-name').click()
  await expect(root.locator('[data-pe-layer="0"]')).toHaveClass(/pe-active/)
  await page.keyboard.press('v')
  // every canvas row of a strip across the box's top edge, in the middle: only white, red and
  // their blend on the smoothed edge (255, k, k), unless the faint blue outline (#1c7ed6, one
  // canvas pixel thick) crosses it. Where the edge and the outline fall follows the editor's
  // layout (the top bar's height), so no row is skipped.
  const outlined = async () =>
    (
      await canvas.evaluate((node) => {
        const c = node as HTMLCanvasElement
        const top = Math.floor(c.height * 0.4) - 8
        const d = c.getContext('2d')!.getImageData(Math.floor(c.width * 0.45), top, 1, 17).data
        return Array.from({ length: 17 }, (_, i) => [d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!])
      })
    ).some(([r, g, b]) => r! < 250 || b! !== g!)
  expect(await outlined()).toBe(false)
  const box = (await canvas.boundingBox())!
  // the outline is drawn by a move, once its code has loaded: the pointer keeps moving
  await expect
    .poll(async () => {
      await page.mouse.move(box.x + box.width * 0.44, box.y + box.height * 0.45)
      await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.45)
      return outlined()
    })
    .toBe(true)
  // away from every layer: none
  await page.mouse.move(box.x + 4, box.y + 4, { steps: 4 })
  await expect.poll(outlined).toBe(false)
})

test('Align horizontal centers centres the layer', async ({ page }) => {
  const { root, canvas } = await openWithBox(page, [0.2, 0.2], [0.3, 0.3])
  await page.keyboard.press('v')
  const button = root.locator('[data-pe-align="hCenter"]')
  await expect(button).toBeEnabled()
  await expect(button).toHaveAttribute('aria-label', 'Align horizontal centers')
  await button.click()
  await expect.poll(() => colourAt(canvas, 0.5, 0.25)).toEqual([255, 0, 0])
  expect(await colourAt(canvas, 0.25, 0.25)).toEqual([255, 255, 255])
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => colourAt(canvas, 0.25, 0.25)).toEqual([255, 0, 0])
})
