// SPDX-License-Identifier: Apache-2.0
// The picture editor's text pack (docs/spec/image-editor.md, Full picture editor → Text):
// a vertical text with a stroke and a shadow, typed in the on-canvas box, becomes a layer.
import { expect, test, type Locator } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** what is drawn on the white picture: the box round the non-white pixels and the red ones' count */
async function drawn(canvas: Locator) {
  return canvas.evaluate((node) => {
    const c = node as HTMLCanvasElement
    const { data, width, height } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
    let [x0, y0, x1, y1, red] = [width, height, -1, -1, 0]
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!]
        // the canvas round the picture is not white either: only the picture's middle counts
        if (Math.abs(x - width / 2) > width / 4 || Math.abs(y - height / 2) > height / 4) continue
        if (r > 245 && g > 245 && b > 245) continue
        x0 = Math.min(x0, x)
        y0 = Math.min(y0, y)
        x1 = Math.max(x1, x)
        y1 = Math.max(y1, y)
        if (r > 200 && g < 80 && b < 80) red++
      }
    return { width: x1 - x0 + 1, height: y1 - y0 + 1, right: (x1 + 1) / (window.devicePixelRatio || 1), red }
  })
}

test('vertical text with a stroke and a shadow becomes a layer', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(async () => (await drawn(canvas)).red).toBe(0)

  await root.locator('[data-pe-group="text"]').click()
  await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute('data-pe-tool', 'text')
  const options = root.locator('[data-pe-options]')
  await options.locator('[data-pe-text-orientation]').selectOption('vertical')
  await options.locator('[data-pe-text-stroke]').fill('4')
  await options.getByLabel('Stroke color').fill('#ff0000')
  await options.locator('[data-pe-text-shadow]').check()
  await expect(options.locator('[data-pe-text-shadow-x]')).toBeVisible()

  // the box opens at the click, set vertically; its right edge stays at the click
  const box = (await canvas.boundingBox())!
  const click = { x: box.x + box.width / 2, y: box.y + box.height / 2 - 100 }
  await page.mouse.click(click.x, click.y)
  const text = root.locator('[data-pe-text]')
  await expect(text).toBeFocused()
  await expect(text).toHaveCSS('writing-mode', 'vertical-rl')
  await page.keyboard.type('AB漢字')
  const area = (await text.boundingBox())!
  expect(area.x + area.width).toBeLessThanOrEqual(click.x + 2)
  expect(area.height).toBeGreaterThan(area.width)
  await page.keyboard.press('Control+Enter')
  await expect(text).toHaveCount(0)

  // a new layer named after the text: a tall column with a red stroke, left of the click
  await expect(root.locator('[data-pe-layer="1"]')).toContainText('AB漢字')
  await expect.poll(async () => (await drawn(canvas)).red).toBeGreaterThan(20)
  const result = await drawn(canvas)
  expect(result.height).toBeGreaterThan(result.width * 1.5)
  expect(result.right - box.x).toBeLessThan(click.x - box.x + 30)

  // one undo takes it away
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(root.locator('[data-pe-layer="1"]')).toHaveCount(0)
  await expect.poll(async () => (await drawn(canvas)).red).toBe(0)
})

// Text stays editable (docs/spec/image-editor.md, Tools › Text stays editable; owner decision
// 2026-11-14, #32)
test('a committed text is edited again with the Text tool and undo brings back the old text', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await root.locator('[data-pe-group="text"]').click()
  const box = (await canvas.boundingBox())!
  const at = { x: box.x + box.width / 2 - 60, y: box.y + box.height / 2 - 40 }
  await page.mouse.click(at.x, at.y)
  const text = root.locator('[data-pe-text]')
  await expect(text).toBeFocused()
  await page.keyboard.type('Hi')
  await page.keyboard.press('Control+Enter')
  await expect(text).toHaveCount(0)
  const layer = root.locator('[data-pe-layer="1"]')
  await expect(layer).toContainText('Hi')

  // a click on the lettering opens it again, with its text
  await page.mouse.click(at.x + 8, at.y + 12)
  await expect(text).toBeFocused()
  await expect(text).toHaveValue('Hi')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Hello')
  await page.keyboard.press('Control+Enter')
  await expect(text).toHaveCount(0)
  // the same layer, redrawn and renamed: no second text layer
  await expect(root.locator('[data-pe-layer]')).toHaveCount(2)
  await expect(layer).toContainText('Hello')

  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(layer).toContainText('Hi')
  await expect(root.locator('[data-pe-layer]')).toHaveCount(2)
})
