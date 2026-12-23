// SPDX-License-Identifier: Apache-2.0
// The image editor's warps (docs/spec/image-editor.md, Full image editor › Warps): a mesh
// warp and a liquify push on a gradient, each changing the picture and taken away by one undo.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { chooseImageTool, editor, fallbackFileApis, nextFrame } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** the red channel in the middle of the editor's canvas */
async function centre(canvas: Locator): Promise<number> {
  return canvas.evaluate((node) => {
    const c = node as HTMLCanvasElement
    return c.getContext('2d')!.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1)
      .data[0]!
  })
}

/** a drag between two points given from the canvas's middle, in viewport pixels */
async function drag(page: Page, canvas: Locator, from: [number, number], to: [number, number]) {
  const box = (await canvas.boundingBox())!
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  await page.mouse.move(cx + from[0], cy + from[1])
  await page.mouse.down()
  await page.mouse.move(cx + to[0], cy + to[1], { steps: 12 })
  await page.mouse.up()
}

test('mesh warp and liquify change the picture and each undoes in one step', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(() => centre(canvas)).toBe(255)
  const undo = root.getByRole('button', { name: 'Undo', exact: true })

  // a gradient from black (left) to white (right) to bend
  await chooseImageTool(root, 'fill', 'gradient')
  await drag(page, canvas, [-200, 0], [200, 0])
  // the drag's dashed line crosses the middle until the next frame
  await nextFrame(canvas)
  await expect.poll(() => centre(canvas)).toBeLessThan(165)
  const grey = await centre(canvas)

  // Mesh warp: the Move tool's Warp, a 2 × 2 grid, its middle point dragged right
  // the Move group has one tool, so no flyout: a click chooses it
  await root.locator('[data-pe-group="move"]').click()
  await root.locator('[data-pe-mode="meshWarp"]').click()
  // the shared Select: its trigger opens the list, a row picks
  await root.locator('[data-pe-mesh-grid]').click()
  await root.locator('[role="option"][data-value="2"]').click()
  await drag(page, canvas, [0, 0], [120, 0])
  await expect.poll(() => centre(canvas)).toBeLessThan(grey - 20)
  await root.locator('[data-pe-warp-apply]').click()
  await expect(root.locator('[data-pe-mesh-grid]')).toHaveCount(0)
  await expect.poll(() => centre(canvas)).toBeLessThan(grey - 20)
  await undo.click()
  await expect.poll(() => centre(canvas)).toBe(grey)

  // Liquify (Ctrl+Shift+X): Push from left to right through the middle, OK
  await canvas.hover()
  await page.keyboard.press('Control+Shift+X')
  await expect(root.locator('[data-pe-liquify-tool="push"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  // (a stroke at size 100 and strength 50 carries the dark side about 25 px into the middle)
  await drag(page, canvas, [-60, 0], [60, 0])
  await expect.poll(() => centre(canvas)).toBeLessThan(grey - 5)
  await root.locator('[data-pe-liquify-ok]').click()
  await expect(root.locator('[data-pe-liquify-ok]')).toHaveCount(0)
  await expect.poll(() => centre(canvas)).toBeLessThan(grey - 5)
  await undo.click()
  await expect.poll(() => centre(canvas)).toBe(grey)
})
