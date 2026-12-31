// SPDX-License-Identifier: Apache-2.0
// The image editor's Filter menu (docs/spec/image-editor.md, More adjustments and
// filters): a Gaussian blur previews on the canvas, OK makes one step, and undo takes it back.
import { expect, test, type Locator } from '@playwright/test'
import { expectWellColor } from './color-field'
import { editor, fallbackFileApis, JAR_PHOTO, nextFrame, openFile } from './helpers'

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

test('a Gaussian blur previews, applies and undoes', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(() => centre(canvas)).toBe(255)

  // a thick black brush stroke across the middle
  await root.locator('[data-pe-size]').fill('30')
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width / 2 - 80, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2, { steps: 10 })
  await page.mouse.up()
  await expect.poll(() => centre(canvas)).toBeLessThan(20)
  const history = root.locator('[data-pe-panel="history"]')
  await expect(history.getByRole('button')).toHaveText(['Open', 'Brush'])

  // Filter › Gaussian blur…: a larger radius lightens the stroke's middle on the canvas only
  await root.locator('[data-pe-filter-menu]').click()
  await expect(root.locator('[data-pe-command-gaussianBlur]')).toHaveText(/Gaussian blur…/)
  await root.locator('[data-pe-command-gaussianBlur]').click()
  const radius = root.locator('[data-pe-dialog] [data-pe-filter-field="radius"]')
  await expect(radius).toBeVisible()
  await radius.fill('20')
  // the field's slider shows under it while it has the focus (shell.md, Slider field) and
  // would cover OK: Escape hides it and leaves the dialog open
  await radius.press('Escape')
  await expect.poll(() => centre(canvas)).toBeGreaterThan(40)
  await expect(history.getByRole('button')).toHaveText(['Open', 'Brush'])

  // OK: one step named Gaussian blur
  await root.locator('[data-pe-dialog] [data-pe-adjust-ok]').click()
  await expect(root.locator('[data-pe-dialog]')).toHaveCount(0)
  await expect(history.getByRole('button')).toHaveText(['Open', 'Brush', 'Gaussian blur'])
  expect(await centre(canvas)).toBeGreaterThan(40)

  // undo brings the sharp stroke back
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(history.getByRole('button')).toHaveText(['Open', 'Brush', 'Gaussian blur'])
  await expect.poll(() => centre(canvas)).toBeLessThan(20)
})

// Beta adjustments (docs/spec/image-editor.md, More adjustments and filters → Beta adjustments)
test('photo filter from the Image menu previews, applies and undoes', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  /** the blue channel in the middle of the canvas */
  const blue = () =>
    canvas.evaluate((node) => {
      const c = node as HTMLCanvasElement
      return c
        .getContext('2d')!
        .getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data[2]!
    })
  await expect.poll(blue).toBe(255)
  await root.locator('[data-pe-image-menu]').click()
  await root.locator('[data-pe-adjustments]').hover()
  await root.locator('[data-pe-command-photoFilter]').click()
  const dialog = root.locator('[data-pe-dialog]')
  await expectWellColor(dialog.locator('[data-pe-color="color"]'), '#ec8a00')
  await dialog.locator('[data-pe-slider="density"]').fill('100')
  // previewed: the white turns warm (less blue)
  await expect.poll(blue).toBeLessThan(200)
  const history = root.locator('[data-pe-panel="history"]')
  await expect(history.getByRole('button')).toHaveText(['Open'])
  await dialog.locator('[data-pe-adjust-ok]').click()
  await expect(history.getByRole('button')).toHaveText(['Open', 'Photo filter'])
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(blue).toBe(255)
})

// Beta filters (docs/spec/image-editor.md, More adjustments and filters → Beta filters)
test('motion blur previews, applies and undoes', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(() => centre(canvas)).toBe(255)
  // a thick black vertical stroke through the middle
  await root.locator('[data-pe-size]').fill('20')
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 80)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 80, { steps: 10 })
  await page.mouse.up()
  await expect.poll(() => centre(canvas)).toBeLessThan(20)
  const history = root.locator('[data-pe-panel="history"]')
  await expect(history.getByRole('button')).toHaveText(['Open', 'Brush'])

  // Filter › Motion blur…, horizontal and long: the stroke's middle lightens (preview only)
  await root.locator('[data-pe-filter-menu]').click()
  await root.locator('[data-pe-command-motionBlur]').click()
  const dialog = root.locator('[data-pe-dialog]')
  await expect(dialog.locator('[data-pe-filter-field="blurDistance"]')).toBeVisible()
  await dialog.locator('[data-pe-filter-field="blurDistance"]').fill('150')
  await dialog.locator('[data-pe-filter-field="blurDistance"]').press('Escape')
  await expect.poll(() => centre(canvas)).toBeGreaterThan(60)
  await expect(history.getByRole('button')).toHaveText(['Open', 'Brush'])
  await dialog.locator('[data-pe-adjust-ok]').click()
  await expect(history.getByRole('button')).toHaveText(['Open', 'Brush', 'Motion blur'])
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => centre(canvas)).toBeLessThan(20)
})

/**
 * the red channel of a 24 × 24 block below and right of the canvas's middle: inside the
 * picture at any fitted zoom (the canvas also shows the pasteboard round the picture)
 */
async function corner(canvas: Locator): Promise<number[]> {
  return canvas.evaluate((node) => {
    const c = node as HTMLCanvasElement
    const x = Math.floor(c.width / 2) + 120
    const y = Math.floor(c.height / 2) + 80
    const data = c.getContext('2d')!.getImageData(x, y, 24, 24).data
    return Array.from({ length: 24 * 24 }, (_, i) => data[i * 4]!)
  })
}

/** fills a filter dialog's field and hides its slider, which would cover OK */
async function setField(dialog: Locator, key: string, value: string): Promise<void> {
  const field = dialog.locator(`[data-pe-filter-field="${key}"]`)
  await expect(field).toBeVisible()
  await field.fill(value)
  await field.press('Escape')
}

// Light and style effects (docs/spec/image-editor.md, More adjustments and filters)
test('a pencil sketch and a glitch apply from the Filter menu', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(() => centre(canvas)).toBe(255)
  const history = root.locator('[data-pe-panel="history"]')
  const dialog = root.locator('[data-pe-dialog]')
  for (const [row, step] of [
    ['pencilSketch', 'Pencil sketch'],
    ['glitch', 'Glitch'],
  ] as const) {
    await root.locator('[data-pe-filter-menu]').click()
    await root.locator(`[data-pe-command-${row}]`).click()
    await dialog.locator('[data-pe-adjust-ok]').click()
    await expect(history.getByRole('button').last()).toHaveText(step)
  }
})

// Film grain and Vignette (docs/spec/image-editor.md, More adjustments and filters)
test('rainbow: a drag of its handles on the canvas sets the place, the size and the angle', async ({
  page,
}) => {
  await page.goto('/#/new/image')
  await editor(page, 'image')
  await openFile(page, JAR_PHOTO)
  const root = await editor(page, 'image')
  await expect(root.locator('.pe-status')).toContainText('512 × 512')
  await root.locator('[data-pe-filter-menu]').click()
  await root.locator('[data-pe-command-rainbow]').click()
  const dialog = root.locator('[data-pe-dialog]')
  const field = (key: string) => dialog.locator(`[data-pe-filter-field="${key}"]`)
  const handle = (id: string) => root.locator(`[data-pe-place-handle="${id}"]`)
  await expect(field('placeX')).toHaveValue('50')
  /** drags a handle by (dx, dy) screen px */
  const drag = async (id: string, dx: number, dy: number) => {
    const box = (await handle(id).boundingBox())!
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 5 })
    await page.mouse.up()
  }
  await drag('place', -60, 40)
  await expect(field('placeX')).not.toHaveValue('50')
  await expect(field('placeY')).not.toHaveValue('20')
  expect(Number(await field('placeX').inputValue())).toBeLessThan(50)
  await expect(field('angle')).toHaveValue('0')
  // the second handle to the left and up: larger is further away, the bow leans
  await drag('reach', -60, 0)
  expect(Number(await field('angle').inputValue())).toBeLessThan(0)
  expect(Number(await field('size').inputValue())).toBeGreaterThan(60)

  // OK: one step, and the handles go with the dialog
  await dialog.locator('[data-pe-adjust-ok]').click()
  await expect(root.locator('[data-pe-panel="history"]').getByRole('button')).toHaveText([
    'Open',
    'Rainbow',
  ])
  await expect(root.locator('[data-pe-place]')).toHaveCount(0)
})

test('film grain and vignette apply from the Filter menu', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(() => centre(canvas)).toBe(255)
  const history = root.locator('[data-pe-panel="history"]')
  const dialog = root.locator('[data-pe-dialog]')

  // Vignette…, strong and starting at the centre: away from it the white turns grey, the
  // centre itself stays white
  await root.locator('[data-pe-filter-menu]').click()
  await root.locator('[data-pe-command-vignette]').click()
  await setField(dialog, 'amount', '100')
  await setField(dialog, 'size', '0')
  await setField(dialog, 'feather', '100')
  await dialog.locator('[data-pe-adjust-ok]').click()
  await expect(history.getByRole('button')).toHaveText(['Open', 'Vignette'])
  await expect.poll(async () => (await corner(canvas))[0]).toBeLessThan(240)
  expect(await centre(canvas)).toBe(255)

  // Film grain…, coarse and strong: the grey turns grainy; the white centre has no grain
  await nextFrame(canvas)
  const flat = await corner(canvas)
  await root.locator('[data-pe-filter-menu]').click()
  await root.locator('[data-pe-command-filmGrain]').click()
  await setField(dialog, 'amount', '100')
  await setField(dialog, 'size', '6')
  await dialog.locator('[data-pe-adjust-ok]').click()
  await expect(history.getByRole('button')).toHaveText(['Open', 'Vignette', 'Film grain'])
  await expect
    .poll(async () => (await corner(canvas)).filter((v, i) => Math.abs(v - flat[i]!) > 2).length)
    .toBeGreaterThan(100)
  expect(await centre(canvas)).toBe(255)
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(async () => (await corner(canvas)).join()).toBe(flat.join())
})
