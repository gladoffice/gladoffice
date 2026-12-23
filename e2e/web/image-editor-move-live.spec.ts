// SPDX-License-Identifier: Apache-2.0
// The Move tool's live pixels (docs/spec/image-editor.md, Tools › Move › Live pixels): in a
// real browser the moved pixels show at the pointer before the release, and the release
// leaves them there.
import { expect, test, type Locator } from '@playwright/test'
import { pickColor } from './color-field'
import { editor, fallbackFileApis } from './helpers'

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

test('a Move drag shows the pixels at the pointer before the release', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(() => colourAt(canvas, 0.5, 0.5)).toEqual([255, 255, 255])
  // a red square on a new layer
  await root.locator('[data-pe-new-layer]').click()
  await page.keyboard.press('m')
  const box = (await canvas.boundingBox())!
  const at = (fx: number, fy: number) => [box.x + box.width * fx, box.y + box.height * fy] as const
  await page.mouse.move(...at(0.4, 0.4))
  await page.mouse.down()
  await page.mouse.move(...at(0.6, 0.6), { steps: 8 })
  await page.mouse.up()
  // the foreground is the shared colour field, never a native colour input (shell.md, Colours
  // are the shared picker; no browser dialogs)
  await pickColor(root.locator('[data-pe-foreground]'), '#ff0000')
  await page.keyboard.press('Alt+Backspace')
  await page.keyboard.press('Control+d')
  await expect.poll(() => colourAt(canvas, 0.5, 0.5)).toEqual([255, 0, 0])
  // the Move tool: a drag to the right, sampled while the button is still down
  await page.keyboard.press('v')
  // (its code loads with the tool's first paint, and shows by the corner handle's cursor)
  await expect(async () => {
    await page.mouse.move(...at(0.61, 0.6))
    await page.mouse.move(...at(0.6, 0.6))
    await expect(canvas).toHaveCSS('cursor', 'nwse-resize', { timeout: 500 })
  }).toPass({ timeout: 60_000 })
  await page.mouse.move(...at(0.5, 0.5))
  await page.mouse.down()
  await page.mouse.move(...at(0.75, 0.5), { steps: 10 })
  await expect.poll(() => colourAt(canvas, 0.74, 0.5)).toEqual([255, 0, 0])
  expect(await colourAt(canvas, 0.45, 0.5)).toEqual([255, 255, 255])
  await page.mouse.up()
  await expect.poll(() => colourAt(canvas, 0.74, 0.5)).toEqual([255, 0, 0])
  expect(await colourAt(canvas, 0.45, 0.5)).toEqual([255, 255, 255])
})
