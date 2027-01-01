// SPDX-License-Identifier: Apache-2.0
// Several layers of the image editor chosen at once (docs/spec/image-editor.md, Layer model ›
// Several layers).
import { expect, test, type Locator, type Page } from '@playwright/test'
import { pickColor } from './color-field'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

const RED = [255, 0, 0]
const BLUE = [0, 0, 255]
const WHITE = [255, 255, 255]
/** the canvas's colour at a share of its width and height */
const colourAt = (canvas: Locator, x: number, y: number) =>
  canvas.evaluate(
    (node, [x, y]) => {
      const c = node as HTMLCanvasElement
      const at = [Math.floor(c.width * x!), Math.floor(c.height * y!)] as const
      return [
        ...c
          .getContext('2d')!
          .getImageData(...at, 1, 1)
          .data.slice(0, 3),
      ]
    },
    [x, y],
  )
async function drag(page: Page, canvas: Locator, from: number[], to: number[]) {
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width * from[0]!, box.y + box.height * from[1]!)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * to[0]!, box.y + box.height * to[1]!, { steps: 8 })
  await page.mouse.up()
}

test('Shift-click chooses two layers and one drag moves both', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  const layers = root.locator('[data-pe-layer]')
  await expect.poll(() => colourAt(canvas, 0.5, 0.5)).toEqual(WHITE)
  for (const [n, [colour, at]] of (
    [
      ['#ff0000', 0.3],
      ['#0000ff', 0.6],
    ] as const
  ).entries()) {
    await page.keyboard.press('ControlOrMeta+Alt+Shift+n')
    await expect(layers).toHaveCount(n + 2)
    await page.keyboard.press('m')
    await drag(page, canvas, [at, at], [at + 0.1, at + 0.1])
    await pickColor(root.locator('[data-pe-foreground]'), colour)
    await page.keyboard.press('Alt+Backspace')
    await page.keyboard.press('ControlOrMeta+d')
    await expect.poll(() => colourAt(canvas, at + 0.05, at + 0.05)).toEqual(n ? BLUE : RED)
  }
  await page.keyboard.press('v')
  // the Move tool's code has loaded once a handle has its cursor
  const box = (await canvas.boundingBox())!
  await expect(async () => {
    await page.mouse.move(box.x + box.width * 0.7 + 1, box.y + box.height * 0.7)
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.7)
    await expect(canvas).toHaveCSS('cursor', 'nwse-resize', { timeout: 500 })
  }).toPass({ timeout: 60_000 })
  // the blue one is active: Shift-click adds the red one
  await page.keyboard.down('Shift')
  await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.35)
  await page.keyboard.up('Shift')
  const chosen = root.locator('[data-pe-layer][aria-selected="true"]')
  await expect(chosen).toHaveCount(2)
  await expect(root.locator('[data-pe-layer="1"]')).toHaveClass(/pe-active/)

  await drag(page, canvas, [0.35, 0.35], [0.5, 0.35])
  await expect.poll(() => colourAt(canvas, 0.5, 0.35)).toEqual(RED)
  await expect.poll(() => colourAt(canvas, 0.8, 0.65)).toEqual(BLUE)
  expect(await colourAt(canvas, 0.62, 0.65)).toEqual(WHITE)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => colourAt(canvas, 0.35, 0.35)).toEqual(RED)
  await expect.poll(() => colourAt(canvas, 0.65, 0.65)).toEqual(BLUE)
  await expect(chosen).toHaveCount(2)
})

test.describe('by touch', () => {
  test.use({ hasTouch: true })
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'a held touch needs the DevTools protocol',
  )
  test('a held finger and a tap choose several layers', async ({ page }) => {
    await page.goto('/#/new/image')
    const root = await editor(page, 'image')
    const layers = root.locator('[data-pe-layer]')
    for (const count of [2, 3]) {
      await page.keyboard.press('ControlOrMeta+Alt+Shift+n')
      await expect(layers).toHaveCount(count)
    }
    const chosen = root.locator('[data-pe-layer][aria-selected="true"]')
    const name = (i: number) => root.locator(`[data-pe-layer="${i}"] .pe-layer-name`)
    await expect(chosen).toHaveCount(1)
    const cdp = await page.context().newCDPSession(page)
    const box = (await name(1).boundingBox())!
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
    })
    await expect(chosen).toHaveCount(2)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await name(0).tap()
    await expect(chosen).toHaveCount(3)
    await name(2).tap()
    await expect(chosen).toHaveCount(2)
    await expect(root.locator('[data-pe-layer="2"]')).toHaveAttribute('aria-selected', 'false')
  })
})
