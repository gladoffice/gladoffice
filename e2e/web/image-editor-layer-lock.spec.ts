// SPDX-License-Identifier: Apache-2.0
// The image editor's Layers header row and layer lock (docs/spec/image-editor.md, Look ›
// Layers and Layer model › Lock): the blend select without a label, the Opacity slider field
// whose drag is one undo step, and a locked layer that refuses a brush stroke and Delete layer.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** the red channel in the middle of the editor's canvas */
async function centre(canvas: Locator): Promise<number> {
  return canvas.evaluate((node) => {
    const c = node as HTMLCanvasElement
    return c.getContext('2d')!.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1)
      .data[0]!
  })
}

/** a new image with a second, black layer over its white background */
async function blackLayer(page: Page) {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(() => centre(canvas)).toBe(255)
  await root.locator('[data-pe-new-layer]').click()
  // Alt+Backspace fills with the foreground, black by default
  await page.keyboard.press('Alt+Backspace')
  await expect.poll(() => centre(canvas)).toBeLessThan(10)
  const history = root.locator('[data-pe-panel="history"]')
  return { root, canvas, history }
}

test('the layers header row sets the opacity in one undo step', async ({ page }) => {
  const { root, canvas, history } = await blackLayer(page)
  const head = root.locator('[data-pe-layers-head]')
  // the blend select has a name but no label and its own row; the opacity field is below it
  // (the shared Select's trigger)
  const blend = head.locator('[role="combobox"][data-pe-blend]')
  await expect(blend).toHaveAttribute('aria-label', 'Blend mode')
  await expect(head.locator('label')).toHaveText(['Opacity'])
  const field = head.locator('[data-pe-opacity-field]')
  await expect(field).toHaveValue('100')
  const before = await history.getByRole('button').count()

  // the unit sits inside the field's box, after the number
  const unit = head.locator('.gladoffice-slider-unit')
  await expect(unit).toHaveText('%')
  const fieldBox = (await field.boundingBox())!
  const unitBox = (await unit.boundingBox())!
  expect(unitBox.x).toBeGreaterThan(fieldBox.x)
  expect(unitBox.x + unitBox.width).toBeLessThanOrEqual(fieldBox.x + fieldBox.width)
  // the blend field takes the header's whole width; the opacity row is under it
  const headBox = (await head.boundingBox())!
  const blendBox = (await blend.boundingBox())!
  expect(Math.abs(blendBox.width - headBox.width)).toBeLessThanOrEqual(1)
  expect(fieldBox.y).toBeGreaterThanOrEqual(blendBox.y + blendBox.height)
  // the slider shows while the field has the focus, and the focus stays in the number
  const slider = root.locator('[data-pe-opacity-slider]')
  await expect(slider).toHaveCount(0)
  // a press on the unit lands in the number, the caret at its end: typing only adds digits
  await page.mouse.click(unitBox.x + unitBox.width / 2, unitBox.y + unitBox.height / 2)
  await expect(field).toBeFocused()
  await expect(slider).toBeVisible()
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await expect(field).toHaveValue('1')
  await page.keyboard.press('Escape')
  await expect(slider).toHaveCount(0)
  await expect(field).toBeFocused()
  // Select all takes the number alone: typing replaces it, the unit stays
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('100')
  await expect(field).toHaveValue('100')
  // the focus leaving the component hides it; the arrow shows it and focuses the number
  await blend.focus()
  await expect(slider).toHaveCount(0)
  await head.locator('.gladoffice-slider-arrow').click()
  await expect(slider).toBeVisible()
  await expect(field).toBeFocused()
  // Alt+ArrowDown moves the focus into the slider
  await page.keyboard.press('Alt+ArrowDown')
  await expect(slider).toBeFocused()
  // a drag to its middle is one step
  const box = (await slider.boundingBox())!
  expect(box.y).toBeGreaterThan(fieldBox.y)
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2, { steps: 4 })
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => Number(await field.inputValue())).toBeLessThan(60)
  await expect.poll(() => centre(canvas)).toBeGreaterThan(90)
  await expect(history.getByRole('button')).toHaveCount(before + 1)
  await expect(history.getByRole('button').last()).toHaveText('Layer opacity')

  // Escape closes the slider and gives the field the focus back
  await slider.focus()
  await page.keyboard.press('Escape')
  await expect(slider).toHaveCount(0)
  await expect(field).toBeFocused()

  // a typed value is one more step; undo brings the drag's value back
  await field.fill('20')
  await field.press('Enter')
  await expect(history.getByRole('button')).toHaveCount(before + 2)
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(async () => Number(await field.inputValue())).toBeLessThan(60)
  await expect(field).not.toHaveValue('20')
})

test('a locked layer refuses a brush stroke and Delete layer', async ({ page }) => {
  const { root, canvas, history } = await blackLayer(page)
  const row = root.locator('[data-pe-layer="1"]')
  const lock = row.locator('[data-pe-lock]')
  await row.hover()
  await lock.click()
  await expect(lock).toHaveAttribute('aria-pressed', 'true')
  await expect(history.getByRole('button').last()).toHaveText('Layer lock')
  const steps = await history.getByRole('button').count()

  // a white brush stroke across the middle changes nothing
  await page.keyboard.press('x')
  await page.keyboard.press('b')
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 8 })
  await page.mouse.up()
  await expect(root.locator('.pe-notice')).toHaveText('The layer is locked.')
  expect(await centre(canvas)).toBeLessThan(10)
  await expect(history.getByRole('button')).toHaveCount(steps)

  // Delete layer keeps it
  await root.locator('[data-command="image.layers.delete"]').click()
  await expect(root.locator('[data-pe-layer]')).toHaveCount(2)
  await expect(history.getByRole('button')).toHaveCount(steps)

  // unlocked, the same stroke paints
  await lock.click()
  await expect(lock).toHaveAttribute('aria-pressed', 'false')
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 8 })
  await page.mouse.up()
  await expect.poll(() => centre(canvas)).toBeGreaterThan(200)
})
