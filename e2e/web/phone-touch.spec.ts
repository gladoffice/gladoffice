// SPDX-License-Identifier: Apache-2.0
// A finger and a phone's keyboard in the editors (docs/spec/mobile.md, Touch in the editors).
// Chrome's protocol composes text and moves a finger as Android does; other engines have none.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'
import { api, selection } from './sheets-nightly-helpers'

test.use({ hasTouch: true })
test.skip(({ browserName }) => browserName !== 'chromium', "Chrome's protocol sends the input")
test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** the keyboard writes a word it goes on composing: no compositionend, as Gboard leaves it */
async function compose(page: Page, text: string) {
  const cdp = await page.context().newCDPSession(page)
  const end = text.length
  await cdp.send('Input.imeSetComposition', { text, selectionStart: end, selectionEnd: end })
}

test('a word the phone keyboard still composes is kept when a tap ends the text edit', async ({
  page,
}) => {
  await page.goto('/')
  await page.locator('.create-card.slides').click()
  const frame = await editor(page, 'slides')
  const slide = frame.locator('[data-artboard-page]:not([data-page-thumb] *)').first()
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  const editing = slide.locator('[contenteditable="true"]')
  await expect(editing).toBeFocused()
  await page.keyboard.type('Summer ')
  await compose(page, 'party')
  await expect(editing).toHaveText(/Summer\sparty/)

  const box = (await slide.boundingBox())!
  await page.touchscreen.tap(box.x + box.width - 12, box.y + box.height - 12)
  await expect(editing).toHaveCount(0)
  await expect(slide.locator('[data-el-type="text"]').last()).toHaveText(/Summer\sparty/)
})

test('Image: a tap on the photo commits the word a phone keyboard still composes', async ({
  page,
}) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await root.locator('[data-pe-group="text"]').click()
  await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute(
    'data-pe-tool',
    'text',
  )
  const box = (await canvas.boundingBox())!
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  const text = root.locator('[data-pe-text]')
  await expect(text).toBeFocused()
  await page.keyboard.type('Summer ')
  await compose(page, 'party')
  await expect(text).toHaveText(/Summer\sparty/)
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 4)
  await expect(root.locator('[data-pe-layer="1"]')).toContainText(/Summer\sparty/)
})

/** the first row in view and the selected range */
const grid = async (frame: FrameLocator) => ({
  row: await api<number>(
    frame,
    'return api.getActiveWorkbook().getActiveSheet().getScrollState().sheetViewStartRow',
  ),
  range: await selection(frame),
})

test('Sheets: a finger scrolls the grid, and a tap selects a cell', async ({ page }) => {
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  const canvas = frame.locator('#univer-container canvas[id^="univer-sheet-main-canvas"]')
  await expect(canvas).toBeVisible()
  const box = (await canvas.boundingBox())!
  const cdp = await page.context().newCDPSession(page)
  const swipe = async (by: number) => {
    const x = box.x + 220
    const from = box.y + box.height / 2
    const touch = (type: 'touchStart' | 'touchMove', y: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x, y }] })
    await touch('touchStart', from)
    for (const part of [0.25, 0.5, 0.75, 1]) await touch('touchMove', from + by * part)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  // the finger's part loads after the grid shows: until then a drag selects
  await expect(async () => {
    await swipe(-150)
    expect((await grid(frame)).row).toBeGreaterThan(0)
  }).toPass()

  await page.touchscreen.tap(box.x + 220, box.y + box.height / 2)
  await expect.poll(async () => (await grid(frame)).range).toMatch(/^[A-Z]+\d+$/)
  const before = await grid(frame)
  await swipe(-150)
  await expect.poll(async () => (await grid(frame)).row).toBeGreaterThan(before.row)
  expect((await grid(frame)).range).toBe(before.range)
  // and back to the top, where the grid ends
  await expect(async () => {
    await swipe(150)
    expect((await grid(frame)).row).toBe(0)
  }).toPass()
  expect((await grid(frame)).range).toBe(before.range)
})
