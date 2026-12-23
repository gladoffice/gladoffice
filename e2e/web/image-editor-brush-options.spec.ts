// SPDX-License-Identifier: Apache-2.0
// The brush options UI (docs/spec/image-editor.md, Brush options UI): the preset picker,
// Brush settings while painting, Modified and Reset, a pen's pressure, My brushes and the
// picture's paper saved in its PNG.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis, imageToolReady, openFile, saveDownload } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

async function newPicture(page: Page) {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  await imageToolReady(root, 'brush')
  // the brush's own cursor: its code, which also runs the canvas's right-click and
  // Alt+right-drag, arrives just after the first open (image-editor.md, Budgets)
  await expect(root.locator('[data-pe-canvas]')).toHaveCSS('cursor', /url\(|none/)
  return root
}

/** a pen stroke across the canvas's middle at viewport offset `dy`, its pressure from `p(t)` */
async function penStroke(canvas: Locator, dy: number, p: (t: number) => number) {
  const pressures = Array.from({ length: 41 }, (_, k) => p(k / 40))
  await canvas.evaluate(
    (node, [dy, pressures]) => {
      const box = node.getBoundingClientRect()
      const cx = box.left + box.width / 2
      const cy = box.top + box.height / 2 + (dy as number)
      const list = pressures as number[]
      const at = (k: number, type: string, buttons: number) =>
        node.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            pointerId: 7,
            pointerType: 'pen',
            isPrimary: true,
            button: type === 'pointermove' ? -1 : 0,
            buttons,
            pressure: buttons ? list[k]! : 0,
            clientX: cx - 120 + (240 * k) / (list.length - 1),
            clientY: cy,
          }),
        )
      at(0, 'pointerdown', 1)
      for (let k = 1; k < list.length; k++) at(k, 'pointermove', 1)
      at(list.length - 1, 'pointerup', 0)
    },
    [dy, pressures] as const,
  )
}

/** how many canvas pixels of the column at viewport offset dx are painted, within ±40 of row dy */
function extent(canvas: Locator, dx: number, dy: number): Promise<number> {
  return canvas.evaluate(
    (node, [dx, dy]) => {
      const c = node as HTMLCanvasElement
      const k = c.width / c.getBoundingClientRect().width
      const x = Math.floor(c.width / 2 + dx! * k)
      const y0 = Math.floor(c.height / 2 + (dy! - 40) * k)
      const d = c.getContext('2d')!.getImageData(x, y0, 1, Math.ceil(80 * k)).data
      let n = 0
      for (let i = 0; i < d.length; i += 4) if (d[i]! < 128) n++
      return n
    },
    [dx, dy],
  )
}

test('the preset picker opens from the bar, moves with the arrow keys and chooses with Enter', async ({
  page,
}) => {
  const root = await newPicture(page)
  const button = root.locator('[data-pe-brush-preset]')
  await expect(button).toContainText('Round')
  await button.click()
  const picker = root.locator('[data-pe-preset-picker]')
  await expect(picker).toBeVisible()
  // just under the button, though the editor's pane holds its fixed boxes
  const under = (await button.boundingBox())!
  const placed = (await picker.boundingBox())!
  expect(Math.abs(placed.y - (under.y + under.height + 4))).toBeLessThan(2)
  expect(Math.abs(placed.x - under.x)).toBeLessThan(2)
  await expect(picker.locator('[data-pe-preset="round"]')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(picker.locator('[data-pe-preset="soft-round"]')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(picker).toHaveCount(0)
  await expect(button).toContainText('Soft round')
  await expect(button).toBeFocused()
  // typing a name's first letters moves to it; Escape closes back to the button
  await button.click()
  await expect(picker.locator('[data-pe-preset="soft-round"]')).toBeFocused()
  await page.keyboard.type('fly')
  await expect(picker.locator('[data-pe-preset="flying-white"]')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(picker).toHaveCount(0)
  await expect(button).toBeFocused()
  await expect(button).toContainText('Soft round')
  // `.` on the canvas: the next preset without the picker
  await root.locator('[data-pe-canvas]').hover()
  await page.keyboard.press('.')
  await expect(button).toContainText('Airbrush')
})

test('a right-click on the canvas opens the preset picker at the pointer, with its keys', async ({
  page,
}) => {
  const root = await newPicture(page)
  const canvas = root.locator('[data-pe-canvas]')
  const button = root.locator('[data-pe-brush-preset]')
  await expect(button).toContainText('Round')
  const box = (await canvas.boundingBox())!
  const [x, y] = [box.x + 60, box.y + 50]
  await page.mouse.click(x, y, { button: 'right' })
  const picker = root.locator('[data-pe-preset-picker]')
  await expect(picker).toBeVisible()
  const at = (await picker.boundingBox())!
  // its top-left at the pointer, lifted where it would leave the window
  const bottom = await page.evaluate(() => window.innerHeight - 320)
  expect(Math.abs(at.x - x)).toBeLessThan(2)
  expect(Math.abs(at.y - Math.min(y, bottom))).toBeLessThan(2)
  await expect(picker.locator('[data-pe-preset="round"]')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(picker).toHaveCount(0)
  await expect(button).toContainText('Soft round')
  await expect(canvas).toBeFocused()
  // Escape closes it back to the canvas
  await page.mouse.click(x, y, { button: 'right' })
  await expect(picker).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(picker).toHaveCount(0)
  await expect(canvas).toBeFocused()
})

test('Alt and a right-drag change the size sideways and the hardness up and down', async ({
  page,
}) => {
  const root = await newPicture(page)
  const canvas = root.locator('[data-pe-canvas]')
  await root.locator('[data-pe-brush-settings]').click()
  const hardness = root.locator('[data-pe-brush-panel] [data-pe-hardness]')
  const size = root.locator('[data-pe-options] [data-pe-size]')
  await expect(hardness).toHaveValue('70')
  const before = Number(await size.inputValue())
  const history = root.locator('[data-pe-panel="history"]').getByRole('button')
  const steps = await history.count()
  const box = (await canvas.boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  await page.keyboard.down('Alt')
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(x + 30, y, { steps: 5 })
  await expect.poll(async () => Number(await size.inputValue())).toBeGreaterThan(before)
  await expect(hardness).toHaveValue('70')
  await page.mouse.move(x + 30, y - 40, { steps: 5 })
  await expect(hardness).toHaveValue('90')
  await page.mouse.up({ button: 'right' })
  await page.keyboard.up('Alt')
  // no stroke, no picker
  await expect(root.locator('[data-pe-preset-picker]')).toHaveCount(0)
  await expect(history).toHaveCount(steps)
})

test('Brush settings stays open while painting and Escape closes it back to its button', async ({
  page,
}) => {
  const root = await newPicture(page)
  const canvas = root.locator('[data-pe-canvas]')
  const settings = root.locator('[data-pe-brush-settings]')
  await settings.click()
  const panel = root.locator('[data-pe-brush-panel]')
  await expect(panel).toBeVisible()
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + 40, box.y + box.height - 40)
  await page.mouse.down()
  await page.mouse.move(box.x + 200, box.y + box.height - 40, { steps: 10 })
  await page.mouse.up()
  await expect(panel).toBeVisible()
  await panel.locator('[data-pe-brush-close]').focus()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(settings).toBeFocused()
})

test('a changed setting shows Modified and Reset clears it', async ({ page }) => {
  const root = await newPicture(page)
  await root.locator('[data-pe-brush-settings]').click()
  const panel = root.locator('[data-pe-brush-panel]')
  await expect(panel.locator('[data-pe-brush-modified]')).toHaveCount(0)
  await expect(panel.locator('[data-pe-brush-reset]')).toBeDisabled()
  await panel.locator('[data-pe-tip] [data-value="chalk"]').click()
  await expect(panel.locator('[data-pe-brush-modified]')).toBeVisible()
  // a bitmap tip has its own edge
  await expect(panel.locator('[data-pe-hardness]')).toBeDisabled()
  await expect(root.locator('[data-pe-brush-preset]')).toHaveAttribute(
    'aria-label',
    'Round, modified',
  )
  await panel.locator('[data-pe-brush-reset]').click()
  await expect(panel.locator('[data-pe-brush-modified]')).toHaveCount(0)
  await expect(panel.locator('[data-pe-tip] [data-value="round"]')).toHaveAttribute(
    'aria-checked',
    'true',
  )
})

test('a pen stroke with rising pressure is thinner where the pressure is light', async ({
  page,
}) => {
  const root = await newPicture(page)
  const canvas = root.locator('[data-pe-canvas]')
  await root.locator('[data-pe-size]').fill('40')
  // light at the start, full at the end
  await penStroke(canvas, 0, (t) => 0.1 + 0.9 * t)
  await expect.poll(() => extent(canvas, 100, 0)).toBeGreaterThan(0)
  expect(await extent(canvas, -100, 0)).toBeLessThan((await extent(canvas, 100, 0)) / 2)
})

test('a saved brush is in My brushes after a reload and can be deleted', async ({ page }) => {
  const root = await newPicture(page)
  await root.locator('[data-pe-brush-settings]').click()
  const panel = root.locator('[data-pe-brush-panel]')
  await panel.locator('[data-pe-tip] [data-value="charcoal"]').click()
  await panel.locator('[data-pe-brush-save]').click()
  await panel.locator('[data-pe-brush-name]').fill('Night sketch')
  await page.keyboard.press('Enter')
  await expect(root.locator('[data-pe-brush-preset]')).toContainText('Night sketch')

  // a fresh load (the same hash after a reload opens Home, not a new picture)
  await page.goto('about:blank')
  const again = await newPicture(page)
  await again.locator('[data-pe-brush-preset]').click()
  const picker = again.locator('[data-pe-preset-picker]')
  const row = picker.locator('[data-pe-preset^="mine-"]')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('Night sketch')
  await row.hover()
  await picker.locator('[data-pe-brush-delete]').click()
  await expect(picker.locator('[data-pe-preset^="mine-"]')).toHaveCount(0)
  // Undo brings it back at its place
  await picker.locator('[data-pe-brush-undo-delete]').click()
  await expect(picker.locator('[data-pe-preset^="mine-"]')).toHaveCount(1)
})

test('a picture painted on xuan paper opens on xuan paper from its PNG', async ({
  page,
}, testInfo) => {
  test.slow()
  const root = await newPicture(page)
  await root.locator('[data-pe-brush-settings]').click()
  const panel = root.locator('[data-pe-brush-panel]')
  await panel.locator('[data-pe-brush-section="texture"] h3 [aria-expanded]').click()
  await panel.locator('[data-pe-paper] [data-value="xuan"]').click()
  await panel.locator('[data-pe-brush-close]').click()
  const canvas = root.locator('[data-pe-canvas]')
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width / 2 - 80, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2, { steps: 12 })
  await page.mouse.up()
  const saved = await saveDownload(page, testInfo, 'on-xuan.png', 'png')
  expect(saved.bytes.includes(Buffer.from('GladOffice paper'))).toBe(true)

  await openFile(page, saved.path)
  const opened = await editor(page, 'image')
  await expect(opened.locator('[data-pe-canvas]')).toBeVisible()
  await opened.locator('[data-pe-brush-settings]').click()
  const reopened = opened.locator('[data-pe-brush-panel]')
  await reopened.locator('[data-pe-brush-section="texture"] h3 [aria-expanded]').click()
  await expect(reopened.locator('[data-pe-paper] [data-value="xuan"]')).toHaveAttribute(
    'aria-checked',
    'true',
  )
})

test('on a phone the Brush settings button stays in view and the panel is a bottom sheet', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 })
  const root = await newPicture(page)
  const settings = root.locator('[data-pe-brush-settings]')
  await expect(settings).toBeInViewport()
  await settings.click()
  const panel = root.locator('[data-pe-brush-panel]')
  await expect(panel).toBeVisible()
  const sheet = (await panel.boundingBox())!
  const view = page.viewportSize()!
  expect(sheet.width).toBeGreaterThan(view.width * 0.8)
  expect(sheet.y + sheet.height).toBeGreaterThan(view.height - 120)
})

/** chooses a built-in preset from the bar's picker */
async function choosePreset(root: Locator, page: Page, id: string) {
  await root.locator('[data-pe-brush-preset]').click()
  const picker = root.locator('[data-pe-preset-picker]')
  await picker.locator(`[data-pe-preset="${id}"]`).click()
  if (await picker.count()) await page.keyboard.press('Escape')
}

/** a mouse pointer event on the canvas at viewport offset (dx, dy) from its middle */
function mouseAt(canvas: Locator, type: string, dx: number, dy: number) {
  return canvas.evaluate(
    (node, [type, dx, dy]) => {
      const box = node.getBoundingClientRect()
      const down = type !== 'pointerup'
      node.dispatchEvent(
        new PointerEvent(type as string, {
          bubbles: true,
          pointerId: 3,
          pointerType: 'mouse',
          isPrimary: true,
          button: type === 'pointermove' ? -1 : 0,
          buttons: down ? 1 : 0,
          clientX: box.left + box.width / 2 + (dx as number),
          clientY: box.top + box.height / 2 + (dy as number),
        }),
      )
    },
    [type, dx, dy] as const,
  )
}

/** a mouse press at (from) moved in 30 steps to (to); released unless `up` is false */
async function mouseStroke(
  canvas: Locator,
  from: [number, number],
  to: [number, number],
  up = true,
) {
  await mouseAt(canvas, 'pointerdown', ...from)
  for (let k = 1; k <= 30; k++)
    await mouseAt(
      canvas,
      'pointermove',
      from[0] + ((to[0] - from[0]) * k) / 30,
      from[1] + ((to[1] - from[1]) * k) / 30,
    )
  if (up) await mouseAt(canvas, 'pointerup', ...to)
}

/** the darkness (255 − red, summed) of the column at viewport offset dx, within ±40 of row dy */
function darkness(canvas: Locator, dx: number, dy: number): Promise<number> {
  return canvas.evaluate(
    (node, [dx, dy]) => {
      const c = node as HTMLCanvasElement
      const k = c.width / c.getBoundingClientRect().width
      const x = Math.floor(c.width / 2 + dx! * k)
      const y0 = Math.floor(c.height / 2 + (dy! - 40) * k)
      const d = c.getContext('2d')!.getImageData(x, y0, 1, Math.ceil(80 * k)).data
      let n = 0
      for (let i = 0; i < d.length; i += 4) n += 255 - d[i]!
      return n
    },
    [dx, dy],
  )
}

test('a watercolour stroke darkens its edge', async ({ page }) => {
  const root = await newPicture(page)
  const canvas = root.locator('[data-pe-canvas]')
  await choosePreset(root, page, 'round-wash')
  await expect(root.locator('[data-pe-brush-preset]')).toContainText('Round wash')
  // the wash shows plain while it is painted, and dries with its pigment at the border
  await mouseStroke(canvas, [-120, 0], [120, 0], false)
  await expect.poll(() => darkness(canvas, 0, 0)).toBeGreaterThan(0)
  const wet = await darkness(canvas, 0, 0)
  await mouseAt(canvas, 'pointerup', 120, 0)
  await expect.poll(() => darkness(canvas, 0, 0)).toBeGreaterThan(wet * 1.02)
})

test('an oil drag picks up colour', async ({ page }) => {
  const root = await newPicture(page)
  const canvas = root.locator('[data-pe-canvas]')
  await expect(root.locator('[data-pe-brush-preset]')).toContainText('Round')
  // a black line down the canvas, then a white oil drag across it to the right
  await mouseStroke(canvas, [-60, -80], [-60, 80])
  await expect.poll(() => darkness(canvas, -60, 0)).toBeGreaterThan(1000)
  await canvas.hover()
  await page.keyboard.press('x')
  await choosePreset(root, page, 'wet-on-wet')
  await expect(root.locator('[data-pe-brush-preset]')).toContainText('Wet on wet')
  const before = await darkness(canvas, -20, 0)
  await mouseStroke(canvas, [-120, 0], [60, 0])
  // white paint alone leaves white white: the grey right of the line is the black it picked up
  await expect.poll(() => darkness(canvas, -20, 0)).toBeGreaterThan(before + 200)
})
