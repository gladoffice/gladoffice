// SPDX-License-Identifier: Apache-2.0
// Retouch tools in the Image tab (docs/spec/image-editor.md, Retouch tools): the clone
// stamp's Alt-click source and stroke, as one undo step.
import { expect, test } from '@playwright/test'
import { platformShortcuts } from '@gladoffice/i18n'
import { editor, fallbackFileApis, imageToolReady } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('the clone stamp copies from the Alt-clicked source', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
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
        const d = c
          .getContext('2d')!
          .getImageData(Math.floor(x! * k), Math.floor(y! * k), 1, 1).data
        return [d[0]!, d[1]!, d[2]!]
      },
      [ox + dx, oy + dy],
    )
  const white = [255, 255, 255]
  await expect.poll(() => colour()).toEqual(white)
  // a black dot from the brush in the middle; a press while a command still runs is refused
  // (docs/spec/image-editor.md, Busy), so the press repeats until the dot shows
  await expect(async () => {
    await page.mouse.click(...(await at()))
    await expect.poll(() => colour(), { timeout: 10_000 }).not.toEqual(white)
  }).toPass()
  const dot = await colour()
  // the stamp without a source says how to set one
  await root.locator('[data-pe-group="stamp"]').click()
  await imageToolReady(root, 'stamp')
  await page.mouse.click(...(await at(150, 0)))
  await expect(root.locator('.pe-notice')).toHaveText(
    platformShortcuts('⌥-click to set the source'),
  )
  await expect.poll(() => colour(150, 0)).toEqual(white)
  // Alt-click on the dot, then a click 150 px to the right copies it there
  await page.keyboard.down('Alt')
  await page.mouse.click(...(await at()))
  await page.keyboard.up('Alt')
  await page.mouse.click(...(await at(150, 0)))
  await expect.poll(() => colour(150, 0)).toEqual(dot)
  // one undo step takes it away
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => colour(150, 0)).toEqual(white)
})
