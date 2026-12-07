// SPDX-License-Identifier: Apache-2.0
// The image editor's paint tools (docs/spec/image-editor.md, Paint tools): a gradient and
// a shape drawn on a new picture, each taken away by one undo; a brush drag paints from the
// press point to the release point (Tools › Smoothing).
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** a tool from its group's flyout (opened with a right-click) */
async function chooseTool(root: Locator, group: string, tool: string) {
  await root.locator(`[data-pe-group="${group}"]`).click({ button: 'right' })
  await root.locator(`[data-pe-flyout-tool="${tool}"]`).click()
  await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute(
    'data-pe-tool',
    tool,
  )
}

/** the colour in the middle of the editor's canvas */
async function centre(canvas: Locator): Promise<number[]> {
  return canvas.evaluate((node) => {
    const c = node as HTMLCanvasElement
    const d = c
      .getContext('2d')!
      .getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data
    return [d[0]!, d[1]!, d[2]!]
  })
}

/** a drag between two points given from the canvas's middle, in viewport pixels */
async function drag(page: Page, canvas: Locator, from: [number, number], to: [number, number]) {
  const box = (await canvas.boundingBox())!
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  await page.mouse.move(cx + from[0], cy + from[1])
  await page.mouse.down()
  await page.mouse.move(cx + to[0], cy + to[1], { steps: 8 })
  await page.mouse.up()
}

test('a gradient and a shape are drawn and each undoes in one step', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(() => centre(canvas)).toEqual([255, 255, 255])
  const undo = root.getByRole('button', { name: 'Undo', exact: true })

  // a linear gradient from the foreground (black) to the background (white): grey in the middle
  await chooseTool(root, 'fill', 'gradient')
  await expect(root.locator('[data-pe-gradient-type]')).toHaveAttribute('value', 'linear')
  await drag(page, canvas, [-150, 0], [150, 0])
  await expect.poll(async () => (await centre(canvas))[0]).toBeGreaterThan(90)
  await expect.poll(async () => (await centre(canvas))[0]).toBeLessThan(165)
  const grey = await centre(canvas)

  // a filled rectangle over the middle, in the foreground colour
  await chooseTool(root, 'shapes', 'shapeRect')
  await drag(page, canvas, [-40, -30], [40, 30])
  await expect.poll(() => centre(canvas)).toEqual([0, 0, 0])

  // one undo takes the rectangle away, the next one the gradient
  await undo.click()
  await expect.poll(() => centre(canvas)).toEqual(grey)
  await undo.click()
  await expect.poll(() => centre(canvas)).toEqual([255, 255, 255])
  await expect(undo).toBeDisabled()
})

test('a mouse drag paints from the press point to the release point', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(() => centre(canvas)).toEqual([255, 255, 255])
  await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute(
    'data-pe-tool',
    'brush',
  )
  /** the red channel along the canvas's middle row at viewport offsets from its centre */
  const row = (offsets: number[]) =>
    canvas.evaluate((node, xs) => {
      const c = node as HTMLCanvasElement
      const r = c.getBoundingClientRect()
      const k = c.width / r.width
      const ctx = c.getContext('2d')!
      return xs.map(
        (dx) =>
          ctx.getImageData(Math.floor(c.width / 2 + dx * k), Math.floor(c.height / 2), 1, 1)
            .data[0]!,
      )
    }, offsets)
  /** how far right of the press point (-120) the painted run along the middle row reaches */
  const reach = async () => {
    const values = await row(Array.from({ length: 280 }, (_, i) => i - 120))
    const gap = values.findIndex((v) => v > 200)
    return gap < 0 ? 280 : gap
  }
  const box = (await canvas.boundingBox())!
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  // a press at -120, a first move of 12 px (inside the default 24 px string), then on to +120
  await page.mouse.move(cx - 120, cy)
  await page.mouse.down()
  await expect.poll(reach).toBeGreaterThan(0)
  const dot = await reach()
  await page.mouse.move(cx - 108, cy)
  // the stroke follows the first move: it reaches past the press dot
  await expect.poll(reach).toBeGreaterThan(dot + 3)
  await page.mouse.move(cx + 120, cy, { steps: 24 })
  await page.mouse.up()
  // painted all the way from the press point to the release point, and only a dab beyond it
  await expect.poll(reach).toBeGreaterThan(240)
  expect(await reach()).toBeLessThan(240 + dot + 2)
})
