// SPDX-License-Identifier: Apache-2.0
// The image editor's owner round of 2026-11-23 (docs/spec/image-editor.md): the brush cursor,
// the selection in the history, a cut pasted back in place, Move's auto-select and the text
// box that keeps its options.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { pickColor } from './color-field'
import { allowClipboard, clipboardTestOptions, editor, fallbackFileApis } from './helpers'
import { carryPictures } from './helpers/clipboard'

test.use(clipboardTestOptions)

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
async function drag(page: Page, canvas: Locator, from: [number, number], to: [number, number]) {
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 8 })
  await page.mouse.up()
}
async function open(page: Page) {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect.poll(() => colourAt(canvas, 0.5, 0.5)).toEqual([255, 255, 255])
  return { root, canvas }
}

test("the brush tools' cursor is the brush outline", async ({ page }) => {
  const { canvas } = await open(page)
  await page.keyboard.press('b')
  await expect
    .poll(() => canvas.evaluate((node) => getComputedStyle(node).cursor))
    .toContain('data:image/svg+xml')
  // a brush too large for a cursor image: the system cursor hides, an outline element follows the pointer
  await page.keyboard.press('Shift+]')
  for (let i = 0; i < 20; i++) await page.keyboard.press(']')
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await expect.poll(() => canvas.evaluate((node) => getComputedStyle(node).cursor)).toBe('none')
  await expect(page.locator('[data-pe-brush-ring]')).toBeVisible()
})

test('select, move, undo: the outline comes back with the pixels', async ({ page }) => {
  const { canvas } = await open(page)
  await page.keyboard.press('m')
  await drag(page, canvas, [0.3, 0.3], [0.4, 0.45])
  await page.keyboard.press('v')
  await drag(page, canvas, [0.35, 0.37], [0.6, 0.37])
  await page.keyboard.press('ControlOrMeta+z')
  // the outline is back where it was: a fill of the selection lands there, not where it had been moved
  await page.keyboard.press('Alt+Backspace')
  await expect.poll(() => colourAt(canvas, 0.35, 0.37)).toEqual([0, 0, 0])
  expect(await colourAt(canvas, 0.6, 0.37)).toEqual([255, 255, 255])
})

test('a cut selection pastes back in the same place', async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit', "Linux WebKit's clipboard cannot be read")
  await allowClipboard(context)
  await carryPictures(page)
  const { root, canvas } = await open(page)
  await page.keyboard.press('m')
  await drag(page, canvas, [0.25, 0.25], [0.35, 0.4])
  await pickColor(root.locator('[data-pe-foreground]'), '#00ff00')
  await page.keyboard.press('Alt+Backspace')
  await expect.poll(() => colourAt(canvas, 0.3, 0.32)).toEqual([0, 255, 0])
  await page.evaluate(() => navigator.clipboard.writeText(''))
  await page.keyboard.press('ControlOrMeta+x')
  await expect.poll(() => colourAt(canvas, 0.3, 0.32)).not.toEqual([0, 255, 0])
  await page.keyboard.press('ControlOrMeta+d')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(root.locator('[data-pe-layer]')).toHaveCount(2)
  await expect.poll(() => colourAt(canvas, 0.3, 0.32)).toEqual([0, 255, 0])
  expect(await colourAt(canvas, 0.5, 0.5)).toEqual([255, 255, 255])
})

test('the Move tool picks the layer under the pointer and drags it in one press', async ({
  page,
}) => {
  const { root, canvas } = await open(page)
  // a new layer with a red box on it, then the background active again
  await page.keyboard.press('ControlOrMeta+Alt+Shift+n')
  await expect(root.locator('[data-pe-layer]')).toHaveCount(2)
  await page.keyboard.press('m')
  await drag(page, canvas, [0.45, 0.45], [0.55, 0.55])
  await pickColor(root.locator('[data-pe-foreground]'), '#ff0000')
  await page.keyboard.press('Alt+Backspace')
  await page.keyboard.press('ControlOrMeta+d')
  await root.locator('[data-pe-layer="0"] .pe-layer-name').click()
  await expect(root.locator('[data-pe-layer="0"]')).toHaveClass(/pe-active/)
  await page.keyboard.press('v')
  await drag(page, canvas, [0.5, 0.5], [0.7, 0.5])
  await expect(root.locator('[data-pe-layer="1"]')).toHaveClass(/pe-active/)
  await expect.poll(() => colourAt(canvas, 0.7, 0.5)).toEqual([255, 0, 0])
  expect(await colourAt(canvas, 0.47, 0.5)).toEqual([255, 255, 255])
})

test('a font picked while a text box is open applies to its text', async ({ page }) => {
  const { root, canvas } = await open(page)
  await page.keyboard.press('t')
  const box = (await canvas.boundingBox())!
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.4)
  const text = root.locator('[data-pe-text]')
  await expect(text).toBeFocused()
  await page.keyboard.type('Hello')
  // the font goes to the selected characters (with a caret only, to what is typed next)
  await page.keyboard.press('ControlOrMeta+a')
  await root.locator('[data-pe-font]').click()
  const picker = root.locator('[data-pe-font-picker]')
  await expect(picker.getByRole('option').first()).toBeVisible()
  await picker.getByRole('option').nth(2).click()
  const family = (await root.locator('[data-pe-font]').textContent())!.trim()
  // the box is still open, with the picked font
  await expect(text).toBeVisible()
  await expect
    .poll(() => text.evaluate((node) => node.textContent!.replaceAll('\u200b', '')))
    .toBe('Hello')
  await expect
    .poll(() =>
      text.evaluate(
        (node) => getComputedStyle(node.querySelector('span:not([data-pe-text-end])')!).fontFamily,
      ),
    )
    .toContain(family)
  // no hint line in the options bar
  await expect(root.locator('[data-pe-options] .pe-hint')).toHaveCount(0)
})
