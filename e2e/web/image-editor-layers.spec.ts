// SPDX-License-Identifier: Apache-2.0
// The image editor's layer model (docs/spec/image-editor.md, Full image editor → Layer
// model): a layer with a mask from the selection and a blend mode, put into a group, saves as
// PSD and opens again with its group, mask and blend mode, looking the same.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis, openFile, saveDownload } from './helpers'

test.setTimeout(180_000)

test.beforeEach(async ({ page }) => {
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

/** sets the foreground colour; the editor's keys work again once the colour input lets go of the focus */
async function foreground(root: Locator, hex: string) {
  const input = root.locator('[data-pe-foreground]')
  await input.fill(hex)
  await input.evaluate((node) => (node as HTMLInputElement).blur())
}

async function drag(page: Page, canvas: Locator, from: [number, number], to: [number, number]) {
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 8 })
  await page.mouse.up()
}

test('a masked layer in a group with a blend mode saves as PSD and opens again the same', async ({
  page,
}, testInfo) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(() => colourAt(canvas, 0.5, 0.5)).toEqual([255, 255, 255])

  // a new layer filled with a light red, then a selection on its left part
  await root.locator('[data-pe-new-layer]').click()
  await foreground(root, '#ff8080')
  await page.keyboard.press('Alt+Backspace')
  await expect.poll(() => colourAt(canvas, 0.62, 0.5)).toEqual([255, 128, 128])
  await page.keyboard.press('m')
  await drag(page, canvas, [0.3, 0.3], [0.45, 0.7])

  // Add mask from the selection; the blend mode; Ctrl+G
  await root.locator('[data-pe-add-mask]').click()
  await expect(root.locator('[data-pe-mask-thumb]')).toHaveCount(1)
  await page.keyboard.press('Control+d')
  // the shared Select: its trigger opens the list, a row picks; the focus then leaves the
  // field, which keeps its keys as a select did, so Ctrl+G reaches the editor
  await root.locator('[data-pe-blend]').click()
  await root.locator('[role="option"][data-value="multiply"]').click()
  await root.locator('[data-pe-blend]').blur()
  await page.keyboard.press('Control+g')
  await expect(root.locator('[data-pe-layer-kind="group"]')).toHaveCount(1)
  // inside the mask the red multiplies the white; outside it the layer is hidden
  await expect.poll(() => colourAt(canvas, 0.38, 0.5)).toEqual([255, 128, 128])
  await expect.poll(() => colourAt(canvas, 0.62, 0.5)).toEqual([255, 255, 255])
  // a darker base shows the multiply
  await root.locator('[data-pe-layer="0"] .pe-layer-name').click()
  await foreground(root, '#808080')
  await page.keyboard.press('Alt+Backspace')
  const inside = await colourAt(canvas, 0.38, 0.5)
  const outside = await colourAt(canvas, 0.62, 0.5)
  expect(inside).toEqual([128, 64, 64])
  expect(outside).toEqual([128, 128, 128])

  const { path } = await saveDownload(page, testInfo, 'layered.psd', 'psd')
  await openFile(page, path)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('layered.psd')
  const opened = await editor(page, 'image')
  const again = opened.locator('[data-pe-canvas]')
  await expect(opened.locator('[data-pe-layer-kind="group"]')).toHaveCount(1)
  await expect(opened.locator('[data-pe-mask-thumb]')).toHaveCount(1)
  await opened.locator('[data-pe-layer-kind="pixels"]').first().locator('.pe-layer-name').click()
  await expect(opened.locator('[data-pe-blend]')).toHaveAttribute('value', 'multiply')
  await expect.poll(() => colourAt(again, 0.38, 0.5)).toEqual(inside)
  await expect.poll(() => colourAt(again, 0.62, 0.5)).toEqual(outside)
})

// Layer styles (Beta; docs/spec/image-editor.md, Layer styles)
test('a stroke and a drop shadow from the layer style dialog show on the canvas and undo in one step', async ({
  page,
}) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(() => colourAt(canvas, 0.5, 0.5)).toEqual([255, 255, 255])
  // a red square on a new layer
  await root.locator('[data-pe-new-layer]').click()
  await page.keyboard.press('m')
  await drag(page, canvas, [0.4, 0.4], [0.6, 0.6])
  await foreground(root, '#ff0000')
  await page.keyboard.press('Alt+Backspace')
  await page.keyboard.press('Control+d')
  await expect.poll(() => colourAt(canvas, 0.5, 0.5)).toEqual([255, 0, 0])
  /** the colour a few canvas pixels above the square's top edge */
  const above = () =>
    canvas.evaluate((node) => {
      const c = node as HTMLCanvasElement
      const d = c
        .getContext('2d')!
        .getImageData(Math.floor(c.width * 0.5), Math.floor(c.height * 0.4) - 4, 1, 1).data
      return [d[0]!, d[1]!, d[2]!]
    })
  await expect.poll(above).toEqual([255, 255, 255])

  await root.locator('[data-pe-layer-style]').click()
  const dialog = root.locator('[data-pe-adjust="layerStyle"]')
  await expect(dialog).toBeVisible()
  await dialog.locator('[data-pe-style-on="stroke"]').check()
  await dialog.locator('[data-pe-style-slider="stroke.size"]').fill('30')
  await dialog.locator('[data-pe-style-on="dropShadow"]').check()
  // previewed before OK
  await expect.poll(above).toEqual([0, 0, 0])
  await dialog.locator('[data-pe-adjust-ok]').click()
  await expect(dialog).toHaveCount(0)
  await expect.poll(above).toEqual([0, 0, 0])
  await expect(root.locator('[data-pe-fx]')).toHaveCount(1)
  const history = root.locator('[data-pe-panel="history"]')
  await expect(history.getByRole('button').last()).toHaveText('Layer style')

  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(above).toEqual([255, 255, 255])
  await expect.poll(() => colourAt(canvas, 0.5, 0.5)).toEqual([255, 0, 0])
})
