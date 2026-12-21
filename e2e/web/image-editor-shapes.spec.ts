// SPDX-License-Identifier: Apache-2.0
// Shape layers in the image editor (docs/spec/image-editor.md, Layer model › Shape layers):
// each rectangle is its own shape layer with the shape badge; the options bar changes the
// active one's fill, the Move tool moves it, and Layer › Rasterize layer makes it pixels.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { expectWellColor, pickColor } from './color-field'
import { chooseImageTool, editor, fallbackFileApis, imageToolReady } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  test.skip(test.info().project.name !== 'chromium', 'checked on Chromium')
  await fallbackFileApis(page)
})

/** the colour on the editor's canvas at a share of its width and height */
async function colourAt(canvas: Locator, fx: number, fy: number): Promise<number[]> {
  return canvas.evaluate(
    (node, [x, y]) => {
      const c = node as HTMLCanvasElement
      const d = c
        .getContext('2d')!
        .getImageData(Math.floor(c.width * x!), Math.floor(c.height * y!), 1, 1).data
      return [d[0]!, d[1]!, d[2]!]
    },
    [fx, fy],
  )
}
async function drag(page: Page, canvas: Locator, from: [number, number], to: [number, number]) {
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 8 })
  await page.mouse.up()
}

test("two rectangles make two shape layers; one's fill changes, it moves and is rasterized", async ({
  page,
}) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect.poll(() => colourAt(canvas, 0.5, 0.5)).toEqual([255, 255, 255])
  const badges = root.locator('[data-pe-shape-badge]')

  // two rectangles in the foreground colour (black), each its own shape layer
  await chooseImageTool(root, 'shapes', 'shapeRect')
  await drag(page, canvas, [0.2, 0.3], [0.35, 0.5])
  await drag(page, canvas, [0.55, 0.3], [0.7, 0.5])
  await expect(badges).toHaveCount(2)
  await expect(badges.first()).toHaveAttribute('title', 'Shape layer')
  await expect.poll(() => colourAt(canvas, 0.275, 0.4)).toEqual([0, 0, 0])
  await expect.poll(() => colourAt(canvas, 0.625, 0.4)).toEqual([0, 0, 0])

  // the second (active) one's fill changes in the options bar; the first keeps its colour
  const fill = root.locator('[data-pe-options] [data-pe-shape-fill-color]')
  await expectWellColor(fill, '#000000')
  await pickColor(fill, '#00ff00')
  await expect.poll(() => colourAt(canvas, 0.625, 0.4)).toEqual([0, 255, 0])
  expect(await colourAt(canvas, 0.275, 0.4)).toEqual([0, 0, 0])

  // the Move tool drags it down: its pixels are at the new place (a press while the tool's
  // code loads, or while a recovery copy holds the editor, is refused: Busy)
  await root.locator('[data-pe-group="move"]').click()
  await imageToolReady(root, 'move')
  await drag(page, canvas, [0.625, 0.4], [0.625, 0.7])
  await expect.poll(() => colourAt(canvas, 0.625, 0.7)).toEqual([0, 255, 0])
  await expect.poll(() => colourAt(canvas, 0.625, 0.35)).toEqual([255, 255, 255])
  expect(await colourAt(canvas, 0.275, 0.4)).toEqual([0, 0, 0])

  // Layer › Rasterize layer: its badge goes, the pixels stay
  await root.locator('[data-pe-layer-menu]').click()
  await root.locator('[data-pe-rasterize-layer]').click()
  await expect(badges).toHaveCount(1)
  await expect.poll(() => colourAt(canvas, 0.625, 0.7)).toEqual([0, 255, 0])

  // Ctrl+Z brings the shape (and its badge) back; a recovery copy's hold refuses the key, so
  // it repeats until it lands (a second Undo takes back the move and keeps both badges)
  await expect(async () => {
    await expect(canvas).not.toHaveAttribute('aria-busy', 'true')
    await canvas.focus()
    await page.keyboard.press('Control+z')
    await expect(badges).toHaveCount(2, { timeout: 10_000 })
  }).toPass()
})
