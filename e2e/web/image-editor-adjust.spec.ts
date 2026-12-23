// SPDX-License-Identifier: Apache-2.0
// The image editor's adjustments and History panel (docs/spec/image-editor.md,
// Adjustments and History panel): Curves previews on the canvas, OK makes one step, and a
// click in the History panel goes back to the opening state and forward again.
import { expect, test, type Locator } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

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

test('curves previews live, OK applies, and the history panel jumps back', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(() => centre(canvas)).toEqual([255, 255, 255])
  const history = root.locator('[data-pe-panel="history"]')
  await expect(history.getByRole('button')).toHaveText(['Open'])

  // Ctrl+M opens Curves; dragging the top end point down to the middle darkens the preview
  await page.keyboard.press('Control+m')
  const graph = root.locator('[data-pe-dialog] [data-pe-curves]')
  await expect(graph).toBeVisible()
  const box = (await graph.boundingBox())!
  await page.mouse.move(box.x + box.width - 2, box.y + 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await centre(canvas))[0]).toBeLessThan(140)
  await expect(history.getByRole('button')).toHaveText(['Open'])

  // OK: one step named Curves, current; the picture keeps the change
  await root.locator('[data-pe-dialog] [data-pe-adjust-ok]').click()
  await expect(root.locator('[data-pe-dialog]')).toHaveCount(0)
  await expect(history.getByRole('button')).toHaveText(['Open', 'Curves'])
  await expect(history.getByRole('button', { name: 'Curves' })).toHaveAttribute(
    'aria-current',
    'step',
  )
  const dark = (await centre(canvas))[0]!
  expect(dark).toBeLessThan(140)

  // a click on Open goes back, a click on Curves forward again
  await history.getByRole('button', { name: 'Open' }).click()
  await expect.poll(() => centre(canvas)).toEqual([255, 255, 255])
  await expect(history.getByRole('button', { name: 'Open' })).toHaveAttribute(
    'aria-current',
    'step',
  )
  await history.getByRole('button', { name: 'Curves' }).click()
  await expect.poll(async () => (await centre(canvas))[0]).toBe(dark)
})
