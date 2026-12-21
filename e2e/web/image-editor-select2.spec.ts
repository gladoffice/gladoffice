// SPDX-License-Identifier: Apache-2.0
// Quick selection in the Image tab (docs/spec/image-editor.md, Full image editor → More
// selection tools): a short stroke inside a dark rectangle selects the rectangle and nothing
// of the white around it; the fill with the foreground shows the selection.
import { expect, test } from '@playwright/test'
import { pickColor } from './color-field'
import { chooseImageTool, editor, fallbackFileApis } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('quick selection selects a part of a picture', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  // the options row changes with the tool, so points are kept from the canvas's top left
  const first = (await canvas.boundingBox())!
  const [ox, oy] = [first.width / 2, first.height / 2]
  const at = async (dx: number, dy: number) => {
    const box = (await canvas.boundingBox())!
    return [box.x + ox + dx, box.y + oy + dy] as const
  }
  const colour = (dx: number, dy: number) =>
    canvas.evaluate(
      (node, [x, y]) => {
        const c = node as HTMLCanvasElement
        const k = c.width / c.getBoundingClientRect().width
        const d = c
          .getContext('2d')!
          .getImageData(Math.floor(x! * k), Math.floor(y! * k), 1, 1).data
        return [d[0]!, d[1]!, d[2]!]
      },
      [ox + dx, oy + dy],
    )
  const drag = async (from: [number, number], to: [number, number]) => {
    await page.mouse.move(...(await at(...from)))
    await page.mouse.down()
    await page.mouse.move(...(await at(...to)), { steps: 8 })
    await page.mouse.up()
  }
  const white = [255, 255, 255]
  await expect.poll(() => colour(0, 0)).toEqual(white)

  // a black rectangle left of the middle
  await chooseImageTool(root, 'shapes', 'shapeRect')
  await drag([-160, -80], [-20, 80])
  await expect.poll(() => colour(-90, 0)).toEqual([0, 0, 0])

  // a short stroke inside it with Quick selection
  await chooseImageTool(root, 'select', 'quickSelect')
  await expect(root.locator('[data-pe-options] [data-pe-select-subject]')).toBeVisible()
  await expect(root.locator('[data-pe-options] [data-pe-sample-all]')).not.toBeChecked()
  await drag([-100, 0], [-80, 10])

  // the fill with a red foreground lands on the rectangle only
  await pickColor(root.locator('[data-pe-foreground]'), '#ff0000')
  // a background recovery copy holds the editor (Busy), which refuses the key and then gives
  // the focus back to the colour well, a typing place: the key repeats from the canvas until
  // it lands (twice is harmless: the question stays open, the fill paints the same red)
  const fill = (landed: () => Promise<void>) =>
    expect(async () => {
      await expect(canvas).not.toHaveAttribute('aria-busy', 'true')
      await canvas.focus()
      await page.keyboard.press('Alt+Backspace')
      await landed()
    }).toPass()
  // the rectangle is a shape layer: a fill asks to rasterize it first and paints nothing
  // (Layer model › Rasterizing); the next fill paints
  const rasterize = root.locator('[data-pe-rasterize-question] [data-pe-question-primary]')
  await fill(() => expect(rasterize).toBeVisible({ timeout: 10_000 }))
  await rasterize.click()
  await expect(rasterize).toHaveCount(0)
  await fill(() => expect.poll(() => colour(-150, -70), { timeout: 10_000 }).toEqual([255, 0, 0]))
  await expect.poll(() => colour(-30, 70)).toEqual([255, 0, 0])
  expect(await colour(60, 0)).toEqual(white)
  expect(await colour(-90, -120)).toEqual(white)
})
