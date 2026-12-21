// SPDX-License-Identifier: Apache-2.0
// PowerPoint and Canva habits on the canvas (design-editing.md) and Clicks and letter keys (design-slide-tools.md).
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { editor } from './helpers'
import { caretKey } from './helpers/keyboard'

test.use({ viewport: { width: 1440, height: 960 } })

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
const THUMB = '[data-page-thumb]'
const SHAPE = '[data-el-id][data-el-type="shape"]'
const ACTIVE = /\bactive\b/

async function open(page: Page, kind: 'slides' | 'design') {
  await page.goto('/')
  await page.locator(`.create-card.${kind}`).click()
  const frame = await editor(page, kind)
  const canvas = frame.locator('.artboard-viewport')
  const sheet = canvas.locator('.artboard-page-shell [data-artboard-page]')
  await expect(sheet).toBeVisible()
  return { frame, canvas, sheet }
}

const thumb = (frame: FrameLocator, index: number) =>
  frame.locator(`${THUMB}[data-page-index="${index}"]`)

async function addPages(frame: FrameLocator, total: number) {
  for (let i = 1; i < total; i++) await frame.locator('[data-add-slide]').click()
  await expect(frame.locator(THUMB)).toHaveCount(total)
  await thumb(frame, 0).click()
  await expect(thumb(frame, 0)).toHaveClass(ACTIVE)
}

const focusCanvas = (canvas: Locator) => canvas.click({ position: { x: 10, y: 10 } })

async function insertRectangle(page: Page, canvas: Locator, sheet: Locator) {
  await focusCanvas(canvas)
  await page.keyboard.press('r')
  const shape = sheet.locator(SHAPE)
  await expect(shape).toBeVisible()
  return shape
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error(`No visible box for ${locator}`)
  return box
}

function centre({ x, y, width, height }: Awaited<ReturnType<typeof boxOf>>) {
  return { x: x + width / 2, y: y + height / 2 }
}

async function drag(page: Page, target: Locator, dx: number, dy: number, modifier?: string) {
  const { x, y } = centre(await boxOf(target))
  await page.mouse.move(x, y)
  if (modifier) await page.keyboard.down(modifier)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 6 })
  await page.mouse.up()
  if (modifier) await page.keyboard.up(modifier)
}

for (const kind of ['slides', 'design'] as const) {
  test(`${kind}: a click anywhere in the show goes forward`, async ({ page }) => {
    const { frame, canvas } = await open(page, kind)
    await addPages(frame, 3)
    await focusCanvas(canvas)
    await page.keyboard.press(kind === 'slides' ? 'F5' : `${MOD}+Alt+KeyP`)

    const show = frame.locator('.present-mode')
    const count = show.locator('.page-count')
    await expect(count).toHaveText('1 / 3')
    const { width, height } = await boxOf(show)
    await show.click({ position: { x: width * 0.05, y: height / 2 } })
    await expect(count).toHaveText('2 / 3')
    await page.keyboard.press('n')
    await expect(count).toHaveText('3 / 3')
    await page.keyboard.press('p')
    await expect(count).toHaveText('2 / 3')
    await page.keyboard.press('Escape')
    await expect(show).toHaveCount(0)
  })

  test(`${kind}: Ctrl+M and Enter on a thumbnail add a page after`, async ({ page }) => {
    const { frame, canvas } = await open(page, kind)
    await addPages(frame, 2)
    const thumbs = frame.locator(THUMB)
    const ids = () =>
      thumbs.evaluateAll((nodes) => nodes.map((el) => el.getAttribute('data-page-id')))
    const [first, last] = await ids()

    await focusCanvas(canvas)
    await page.keyboard.press(`${MOD}+m`)
    await expect(thumbs).toHaveCount(3)
    await expect(thumb(frame, 1)).toHaveClass(ACTIVE)
    const afterShortcut = await ids()
    expect(afterShortcut).toEqual([first, expect.any(String), last])
    expect(new Set(afterShortcut).size).toBe(3)

    await thumb(frame, 0).focus()
    await page.keyboard.press('Enter')
    await expect(thumbs).toHaveCount(4)
    const afterEnter = await ids()
    expect(afterEnter).toEqual([first, expect.any(String), afterShortcut[1], last])
    expect(new Set(afterEnter).size).toBe(4)
  })

  test(`${kind}: Tab and Shift+Tab change a list level`, async ({ page }) => {
    const { frame, canvas, sheet } = await open(page, kind)
    await focusCanvas(canvas)
    await page.keyboard.press('t')
    const editing = sheet.locator('.text-editing')
    await expect(editing).toBeFocused()
    await page.keyboard.type('one')
    await expect(editing).toHaveText('one')
    const bullets = frame.locator('.context-toolbar [data-command="toolbar.text.Bulleted list"]')
    await bullets.click()
    await expect(editing.locator('[data-list-item="bullet"]')).toHaveCount(1)

    const level = () =>
      editing.evaluate((el) => {
        const data = el.firstElementChild?.getAttribute('data-para')
        return (JSON.parse(data ?? '{}') as { level?: number }).level ?? 0
      })
    expect(await level()).toBe(0)
    await editing.press(caretKey('Home'))
    await page.keyboard.press('Tab')
    await expect.poll(level).toBe(1)
    await page.keyboard.press('Shift+Tab')
    await expect.poll(level).toBe(0)
    await expect(editing).toHaveText('one')
  })

  test(`${kind}: Shift before the press drags along one axis`, async ({ page }) => {
    const { canvas, sheet } = await open(page, kind)
    const shape = await insertRectangle(page, canvas, sheet)
    await page.keyboard.press('Escape')
    await expect(canvas.locator('.artboard-selection-frame')).toHaveCount(0)
    const before = await boxOf(shape)
    await drag(page, shape, 150, 40, 'Shift')
    // The drag can snap to a nearby edge on the moving axis.
    await expect.poll(async () => Math.abs((await boxOf(shape)).x - before.x - 150)).toBeLessThan(7)
    expect(Math.abs((await boxOf(shape)).y - before.y)).toBeLessThan(2)
  })

  test(`${kind}: Ctrl-drag and Alt-drag copy`, async ({ page }) => {
    const { canvas, sheet } = await open(page, kind)
    const shapes = await insertRectangle(page, canvas, sheet)
    const id = await shapes.getAttribute('data-el-id')
    const original = sheet.locator(`[data-el-id="${id}"]`)
    const before = await boxOf(original)

    await drag(page, original, 150, 0, MOD)
    await expect(shapes).toHaveCount(2)
    const ctrlCopy = sheet.locator(`${SHAPE}:not([data-el-id="${id}"])`)
    await expect.poll(async () => (await boxOf(ctrlCopy)).x - before.x).toBeGreaterThan(100)
    expect(await boxOf(original)).toEqual(before)
    const ctrlId = await ctrlCopy.getAttribute('data-el-id')

    await drag(page, original, 0, 150, 'Alt')
    await expect(shapes).toHaveCount(3)
    const altCopy = sheet.locator(`${SHAPE}:not([data-el-id="${id}"], [data-el-id="${ctrlId}"])`)
    await expect.poll(async () => (await boxOf(altCopy)).y - before.y).toBeGreaterThan(100)
    expect(await boxOf(original)).toEqual(before)
  })

  test(`${kind}: Snapping off in the View items lets a drag land off the snap line`, async ({
    page,
  }) => {
    const { frame, canvas, sheet } = await open(page, kind)
    const shape = await insertRectangle(page, canvas, sheet)
    await page.keyboard.press('Escape')
    // to 3 screen px right of the page's left edge: within the snap distance (6 px)
    const toEdge = async () => {
      const dx = (await boxOf(sheet)).x + 3 - (await boxOf(shape)).x
      await drag(page, shape, dx, 0)
      return (await boxOf(shape)).x - (await boxOf(sheet)).x
    }
    expect(Math.abs(await toEdge())).toBeLessThan(1)
    await page.keyboard.press(`${MOD}+z`)
    await page.keyboard.press('Escape')
    await canvas.click({ button: 'right', position: { x: 10, y: 10 } })
    await frame.getByRole('menuitem', { name: /^Snapping/ }).click()
    expect(Math.abs((await toEdge()) - 3)).toBeLessThan(1.5)
  })

  test(`${kind}: corner resizing follows the kind, Shift and Ctrl`, async ({ page }) => {
    const { canvas, sheet } = await open(page, kind)
    const shape = await insertRectangle(page, canvas, sheet)
    const handle = canvas.locator('.artboard-selection-frame [data-handle="se"]')
    await expect(handle).toBeVisible()
    const before = await boxOf(shape)
    const undo = async () => {
      await page.keyboard.press(`${MOD}+z`)
      await expect.poll(() => boxOf(shape)).toEqual(before)
    }

    // Bounding boxes and the pointer delta are both measured in screen pixels.
    await drag(page, handle, 80, 20)
    await expect
      .poll(async () => Math.abs((await boxOf(shape)).width - before.width - 80))
      .toBeLessThan(3)
    expect(Math.abs((await boxOf(shape)).height - before.height - 20)).toBeLessThan(3)
    await undo()

    await drag(page, handle, 80, 20, 'Shift')
    await expect.poll(async () => (await boxOf(shape)).width - before.width).toBeGreaterThan(10)
    const proportional = await boxOf(shape)
    expect(proportional.width / proportional.height).toBeCloseTo(before.width / before.height, 2)
    await undo()

    await drag(page, handle, 80, 20, MOD)
    await expect.poll(async () => (await boxOf(shape)).width - before.width).toBeGreaterThan(10)
    const start = centre(before)
    const end = centre(await boxOf(shape))
    expect(Math.abs(end.x - start.x)).toBeLessThan(2)
    expect(Math.abs(end.y - start.y)).toBeLessThan(2)
  })

  test(`${kind}: Page Down and the wheel at a fit turn the page`, async ({ page }) => {
    const { frame, canvas, sheet } = await open(page, kind)
    await addPages(frame, 3)
    await page.keyboard.press(`${MOD}+0`)
    await focusCanvas(canvas)
    await page.keyboard.press('PageDown')
    await expect(thumb(frame, 1)).toHaveClass(ACTIVE)
    await page.keyboard.press('PageUp')
    await expect(thumb(frame, 0)).toHaveClass(ACTIVE)

    // a design fits each page it shows its own way (a tall page its width): fit it whole
    await page.keyboard.press(`${MOD}+0`)
    await canvas.hover()
    await page.mouse.wheel(0, 120)
    await expect(thumb(frame, 1)).toHaveClass(ACTIVE)
    const fitWidth = (await boxOf(sheet)).width
    await page.keyboard.press(`${MOD}+=`)
    await page.keyboard.press(`${MOD}+=`)
    await expect.poll(async () => (await boxOf(sheet)).width).toBeGreaterThan(fitWidth * 1.4)
    const beforeScroll = (await boxOf(sheet)).y
    await page.mouse.wheel(0, 120)
    await expect.poll(async () => (await boxOf(sheet)).y).toBeLessThan(beforeScroll - 5)
    await expect(thumb(frame, 1)).toHaveClass(ACTIVE)
  })

  test(`${kind}: Enter on a new shape types centred text in it`, async ({ page }) => {
    const { canvas, sheet } = await open(page, kind)
    await insertRectangle(page, canvas, sheet)
    await page.keyboard.press('Enter')
    const editing = sheet.locator('.text-editing')
    await expect(editing).toBeFocused()
    await page.keyboard.type('Hi')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(editing).toHaveCount(0)

    const group = sheet.locator('[data-el-id][data-el-type="group"]')
    await expect(group.locator(SHAPE)).toHaveCount(1)
    const text = group.locator('[data-el-id][data-el-type="text"]')
    await expect(text).toHaveText('Hi')
    const offset = () =>
      text.evaluate((el) => {
        const shape = el.closest('[data-el-type="group"]')!.querySelector('[data-el-type="shape"]')!
        const rect = shape.getBoundingClientRect()
        const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
          if (node.textContent !== 'Hi') continue
          const range = document.createRange()
          range.selectNodeContents(node)
          const word = range.getBoundingClientRect()
          return Math.abs(word.x + word.width / 2 - (rect.x + rect.width / 2))
        }
        throw new Error('Could not measure the rendered text')
      })
    await expect.poll(offset).toBeLessThan(3)
  })
}
