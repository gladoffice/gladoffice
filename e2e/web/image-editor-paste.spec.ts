// SPDX-License-Identifier: Apache-2.0
// Cut, copy and paste in the image editor (docs/spec/image-editor.md): a PNG on the
// system clipboard pastes with Ctrl+V as a new layer centred on the canvas, undoes in one
// step, and Edit › Paste does the same through the async Clipboard API; Edit › Undo and
// Redo; a selection copied with Ctrl+C pastes back as a new layer.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { pickColor } from './color-field'
import { allowClipboard, clipboardTestOptions, editor, fallbackFileApis } from './helpers'
import { carryPictures } from './helpers/clipboard'

test.use(clipboardTestOptions)

test.beforeEach(async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit', "Linux WebKit's clipboard cannot be read")
  await allowClipboard(context)
  await carryPictures(page)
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

test('a PNG pasted with Ctrl+V becomes a new layer and undoes in one step', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(() => colourAt(canvas, 0.5, 0.5)).toEqual([255, 255, 255])
  const layers = root.locator('[data-pe-layer]')
  await expect(layers).toHaveCount(1)

  // a small red PNG on the system clipboard
  await page.evaluate(async () => {
    const c = new OffscreenCanvas(64, 64)
    const g = c.getContext('2d')!
    g.fillStyle = '#ff0000'
    g.fillRect(0, 0, 64, 64)
    const blob = await c.convertToBlob({ type: 'image/png' })
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
  })

  await page.keyboard.press('ControlOrMeta+v')
  await expect(layers).toHaveCount(2)
  await expect.poll(() => colourAt(canvas, 0.5, 0.5)).toEqual([255, 0, 0])
  // centred, at its own size: the picture around it stays white
  expect(await colourAt(canvas, 0.3, 0.5)).toEqual([255, 255, 255])

  await page.keyboard.press('ControlOrMeta+z')
  await expect(layers).toHaveCount(1)
  await expect.poll(() => colourAt(canvas, 0.5, 0.5)).toEqual([255, 255, 255])

  // Edit › Paste reads the same picture through the Clipboard API
  await root.locator('[data-pe-edit-menu]').click()
  await root.locator('[data-pe-menu="edit"] [data-pe-paste]').click()
  await expect(layers).toHaveCount(2)
  await expect.poll(() => colourAt(canvas, 0.5, 0.5)).toEqual([255, 0, 0])

  // Edit › Undo takes it away again, Edit › Redo brings it back
  await root.locator('[data-pe-edit-menu]').click()
  await root.locator('[data-pe-menu="edit"] [data-pe-undo]').click()
  await expect(layers).toHaveCount(1)
  await root.locator('[data-pe-edit-menu]').click()
  await root.locator('[data-pe-menu="edit"] [data-pe-redo]').click()
  await expect(layers).toHaveCount(2)
})

async function drag(page: Page, canvas: Locator, from: [number, number], to: [number, number]) {
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 8 })
  await page.mouse.up()
}

test('a selection copied with Ctrl+C pastes back as a new layer', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect.poll(() => colourAt(canvas, 0.5, 0.5)).toEqual([255, 255, 255])
  const layers = root.locator('[data-pe-layer]')

  // a green box away from the centre, still selected
  await page.keyboard.press('m')
  await drag(page, canvas, [0.25, 0.25], [0.35, 0.4])
  await pickColor(root.locator('[data-pe-foreground]'), '#00ff00')
  await page.keyboard.press('Alt+Backspace')
  await expect.poll(() => colourAt(canvas, 0.3, 0.32)).toEqual([0, 255, 0])

  // an earlier test's picture may still be on the clipboard: wait for this copy, not that one
  await page.evaluate(() => navigator.clipboard.writeText(''))
  await page.keyboard.press('ControlOrMeta+c')
  await expect
    .poll(() =>
      page.evaluate(async () => (await navigator.clipboard.read()).flatMap((item) => item.types)),
    )
    .toContain('image/png')
  // without the selection the copy lands where it was copied from (the same picture), not centred
  await page.keyboard.press('ControlOrMeta+d')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(layers).toHaveCount(2)
  await expect.poll(() => colourAt(canvas, 0.3, 0.32)).toEqual([0, 255, 0])
  expect(await colourAt(canvas, 0.5, 0.5)).toEqual([255, 255, 255])
})
