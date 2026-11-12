// SPDX-License-Identifier: Apache-2.0
// Paste in the picture editor (docs/spec/picture-editor.md, Paste): a PNG on the system
// clipboard pastes with Ctrl+V as a new layer centred on the canvas, undoes in one step,
// and Edit › Paste does the same through the async Clipboard API; Edit › Undo and Redo.
import { expect, test, type Locator } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'clipboard permissions are granted in Chromium only')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await fallbackFileApis(page)
})

/** the colour on the editor's canvas at a share of its width and height */
async function colourAt(canvas: Locator, fx: number, fy: number): Promise<number[]> {
  return canvas.evaluate(
    (node, [x, y]) => {
      const c = node as HTMLCanvasElement
      const d = c.getContext('2d')!.getImageData(Math.floor(c.width * x!), Math.floor(c.height * y!), 1, 1).data
      return [d[0]!, d[1]!, d[2]!]
    },
    [fx, fy],
  )
}

test('a PNG pasted with Ctrl+V becomes a new layer and undoes in one step', async ({ page }) => {
  await page.goto('/#/new/picture')
  const root = await editor(page, 'picture')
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
