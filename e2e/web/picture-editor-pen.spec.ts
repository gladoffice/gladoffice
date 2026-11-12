// SPDX-License-Identifier: Apache-2.0
// The Pen in the Picture tab (docs/spec/picture-editor.md, Full picture editor › More
// selection tools): a path with a smooth point becomes the selection, which a fill then shows.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('a pen path selects a part of a picture', async ({ page }) => {
  await page.goto('/#/new/picture')
  const root = await editor(page, 'picture')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  // the options row changes with the tool, so points are kept from the canvas's top left
  const first = (await canvas.boundingBox())!
  const [ox, oy] = [first.width / 2, first.height / 2]
  const at = async (dx = 0, dy = 0) => {
    const box = (await canvas.boundingBox())!
    return [box.x + ox + dx, box.y + oy + dy] as const
  }
  const colour = (dx = 0, dy = 0) =>
    canvas.evaluate(
      (node, [x, y]) => {
        const c = node as HTMLCanvasElement
        const k = c.width / c.getBoundingClientRect().width
        const d = c.getContext('2d')!.getImageData(Math.floor(x! * k), Math.floor(y! * k), 1, 1).data
        return [d[0]!, d[1]!, d[2]!]
      },
      [ox + dx, oy + dy],
    )
  const white = [255, 255, 255]
  await expect.poll(() => colour()).toEqual(white)

  // the Pen is the only tool of its group: a click on the rail chooses it
  await root.locator('[data-pe-group="pen"]').click()
  await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute('data-pe-tool', 'pen')
  const makeSelection = root.locator('[data-pe-pen-select]')
  await expect(makeSelection).toBeDisabled()

  // a corner, a smooth point dragged downwards, a corner, and a click on the first point
  await page.mouse.click(...(await at(-100, -80)))
  await page.mouse.move(...(await at(100, 0)))
  await page.mouse.down()
  await page.mouse.move(...(await at(100, 60)), { steps: 6 })
  await page.mouse.up()
  await page.mouse.click(...(await at(-100, 80)))
  await page.mouse.click(...(await at(-100, -80)))
  await expect(makeSelection).toBeEnabled()

  // Make selection, then Alt+Backspace fills the selection with the foreground (black)
  await makeSelection.click()
  await page.keyboard.press('Alt+Backspace')
  await expect.poll(() => colour(-50, 0)).toEqual([0, 0, 0])
  // inside the curve beyond the straight line from the first point to the smooth one
  await expect.poll(() => colour(70, -25)).toEqual([0, 0, 0])
  await expect.poll(() => colour(-150, 0)).toEqual(white)
  await expect.poll(() => colour(140, 0)).toEqual(white)
  await expect.poll(() => colour(0, -110)).toEqual(white)
})
