// SPDX-License-Identifier: Apache-2.0
// The image editor's text pack (docs/spec/image-editor.md, Full image editor → Text):
// a vertical text with a stroke and a shadow, typed in the on-canvas box, becomes a layer.
import { expect, test, type Locator } from '@playwright/test'
import { pickColor } from './color-field'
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
    return {
      width: x1 - x0 + 1,
      height: y1 - y0 + 1,
      right: (x1 + 1) / (window.devicePixelRatio || 1),
      red,
    }
  })
}

test('vertical text with a stroke and a shadow becomes a layer', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(async () => (await drawn(canvas)).red).toBe(0)

  await root.locator('[data-pe-group="text"]').click()
  await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute(
    'data-pe-tool',
    'text',
  )
  const options = root.locator('[data-pe-options]')
  // the shared Select: its trigger opens the list, a row picks
  await options.locator('[data-pe-text-orientation]').click()
  await options.locator('[role="option"][data-value="vertical"]').click()
  await options.locator('[data-pe-text-stroke]').fill('4')
  await pickColor(options.getByLabel('Stroke color'), '#ff0000')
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
test('a committed text is edited again with the Text tool and undo brings back the old text', async ({
  page,
}) => {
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
  await expect
    .poll(() => text.evaluate((node) => node.textContent!.replaceAll('\u200b', '')))
    .toBe('Hi')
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

// Styles on selected characters (docs/spec/image-editor.md, Tools › Text; owner, 2026-11-23)
test('selected words take their own colour and size and undo brings the text back', async ({
  page,
}) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await root.locator('[data-pe-group="text"]').click()
  const box = (await canvas.boundingBox())!
  const at = { x: box.x + box.width / 2 - 120, y: box.y + box.height / 2 - 40 }
  await page.mouse.click(at.x, at.y)
  const text = root.locator('[data-pe-text]')
  await expect(text).toBeFocused()
  await page.keyboard.type('one two three')
  await page.keyboard.press('Control+Enter')
  await expect(text).toHaveCount(0)
  await expect(root.locator('[data-pe-layer="1"]')).toContainText('one two three')
  await expect.poll(async () => (await drawn(canvas)).width).toBeGreaterThan(20)
  const before = await drawn(canvas)
  expect(before.red).toBe(0)

  // reopened with the Text tool; "two three" selected by its offsets in the box's spans
  await page.mouse.click(at.x + 8, at.y + 12)
  await expect(text).toBeFocused()
  await text.evaluate((node) => {
    const spans = [...node.querySelectorAll('span:not([data-pe-text-end])')]
    const first = spans[0]!.firstChild as Text
    const last = spans.at(-1)!.firstChild as Text
    getSelection()!.setBaseAndExtent(first, 4, last, last.data.length)
  })
  const options = root.locator('[data-pe-options]')
  // the colour as pickColor picks it, but the well is left as a user leaves it: the box takes
  // the focus back on the next frame, and a blur of the well before that commits the text
  const well = options.locator('[data-pe-text-color]')
  await well.click()
  await well.locator('xpath=..').locator('.gcp-more').click()
  await well.locator('xpath=..').locator('.gcp-hex').fill('#ff0000')
  await well.click()
  await expect(text).toBeFocused()
  const size = options.locator('[data-pe-font-size]')
  await size.fill('96')
  await size.press('Enter')
  await expect(text).toBeFocused()
  // the box shows two runs: "one " as it was, then the restyled words
  await expect
    .poll(() =>
      text.evaluate((node) => node.querySelectorAll('span:not([data-pe-text-end])').length),
    )
    .toBe(2)
  await page.keyboard.press('Control+Enter')
  await expect(text).toHaveCount(0)

  // only the right part is red, and the lettering is taller there
  await expect.poll(async () => (await drawn(canvas)).red).toBeGreaterThan(50)
  const after = await canvas.evaluate((node) => {
    const c = node as HTMLCanvasElement
    const { data, width, height } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
    let [redLeft, darkLeft] = [width, width]
    for (let y = height / 4; y < (height * 3) / 4; y++)
      for (let x = width / 4; x < (width * 3) / 4; x++) {
        const i = (Math.floor(y) * width + Math.floor(x)) * 4
        const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!]
        if (r > 200 && g < 80 && b < 80) redLeft = Math.min(redLeft, x)
        else if (r < 80 && g < 80 && b < 80) darkLeft = Math.min(darkLeft, x)
      }
    return { redLeft, darkLeft }
  })
  expect(after.darkLeft).toBeLessThan(after.redLeft - 10)
  expect((await drawn(canvas)).height).toBeGreaterThan(before.height * 1.5)

  // one undo brings back the one-colour text
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(async () => (await drawn(canvas)).red).toBe(0)
  expect((await drawn(canvas)).height).toBe(before.height)
  await expect(root.locator('[data-pe-layer="1"]')).toContainText('one two three')
})

// The Move tool's double-click on a text (docs/spec/image-editor.md, Tools › Move; owner, 2026-11-24)
test('a double-click with the Move tool edits a text', async ({ page }) => {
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

  // the Move tool: a double-click on the lettering opens its box with the Text tool
  await page.keyboard.press('v')
  await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute(
    'data-pe-tool',
    'move',
  )
  await page.mouse.dblclick(at.x + 8, at.y + 12)
  await expect(text).toBeFocused()
  await expect.poll(() => text.evaluate((node) => node.textContent!.replaceAll('​', ''))).toBe('Hi')
  await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute(
    'data-pe-tool',
    'text',
  )
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Ho')
  await page.keyboard.press('Control+Enter')
  await expect(text).toHaveCount(0)
  await expect(layer).toContainText('Ho')
  await expect(root.locator('[data-pe-layer]')).toHaveCount(2)
  // the Move tool is back
  await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute(
    'data-pe-tool',
    'move',
  )
})

test('a transformed text stays editable', async ({ page }) => {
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

  // flipped with the Move tool's free transform (about the lettering's own centre) and applied
  await page.keyboard.press('v')
  await root.locator('[data-pe-flip-h]').click()
  await root.locator('[data-pe-transform-apply]').click()
  await expect(root.locator('[data-pe-transform-apply]')).toHaveCount(0)

  // still a text layer: a double-click opens its box, flipped where the lettering is
  await page.mouse.dblclick(at.x + 8, at.y + 12)
  await expect(text).toBeFocused()
  await expect.poll(() => text.evaluate((node) => node.textContent!.replaceAll('​', ''))).toBe('Hi')
  await expect
    .poll(() => text.evaluate((node) => (node as HTMLElement).style.transform))
    .toContain('matrix(-1')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Ho')
  await page.keyboard.press('Control+Enter')
  await expect(text).toHaveCount(0)
  await expect(layer).toContainText('Ho')
  await expect(root.locator('[data-pe-layer]')).toHaveCount(2)
  // and it opens again
  await page.mouse.dblclick(at.x + 8, at.y + 12)
  await expect(text).toBeFocused()
  await expect.poll(() => text.evaluate((node) => node.textContent!.replaceAll('​', ''))).toBe('Ho')
})
