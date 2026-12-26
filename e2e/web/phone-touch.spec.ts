// SPDX-License-Identifier: Apache-2.0
// A finger and a phone's keyboard in the editors (docs/spec/mobile.md, Touch in the editors).
// Chrome's protocol composes text and moves a finger as Android does; other engines have none.
import { resolve } from 'node:path'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor, fallbackFileApis, openFile, repoRoot } from './helpers'
import { api, gridPoint, selection, univerItem } from './sheets-nightly-helpers'

const PICTURES = resolve(repoRoot, 'fixtures/sheets/22-images-shapes.xlsx')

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

/** a sheet, new or of `file`, in which a finger's press is ours: until its part has loaded a drag selects */
async function touchSheet(page: Page, file?: string) {
  await page.goto('/')
  if (file) await openFile(page, file)
  else await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  const cdp = await page.context().newCDPSession(page)
  const touch = (
    type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',
    x?: number,
    y?: number,
  ) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: x === undefined || y === undefined ? [] : [{ x, y }],
    })
  const at = await gridPoint(frame, { row: file ? 11 : 9, column: file ? 3 : 2 })
  await expect(async () => {
    await touch('touchStart', at.x, at.y)
    for (const by of [40, 80, 120]) await touch('touchMove', at.x, at.y - by)
    await touch('touchCancel')
    expect((await grid(frame)).row).toBeGreaterThan(0)
  }).toPass()
  await expect(async () => {
    await touch('touchStart', at.x, at.y - 100)
    for (const by of [40, 80, 120]) await touch('touchMove', at.x, at.y - 100 + by)
    await touch('touchCancel')
    expect((await grid(frame)).row).toBe(0)
  }).toPass()
  return { frame, touch, cdp }
}

test('Sheets: the grid glides past the swipe', async ({ page }) => {
  const { frame, touch } = await touchSheet(page)
  const { x, y } = await gridPoint(frame, { row: 9, column: 2 })
  const end = await gridPoint(frame, { row: 4, column: 2 })
  await touch('touchStart', x, y)
  for (const part of [0.25, 0.5, 0.75, 1]) await touch('touchMove', x, y + (end.y - y) * part)
  await touch('touchEnd')
  await expect.poll(async () => (await grid(frame)).row).toBeGreaterThan(5)
})

test('Sheets: a pinch zooms about the cell between the fingers', async ({ page }) => {
  const { frame, touch, cdp } = await touchSheet(page)
  const { x, y } = await gridPoint(frame, { row: 7, column: 2 })
  const fingers = (span: number) => [
    { x: x - span, y, id: 1 },
    { x: x + span, y, id: 2 },
  ]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(40) })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(80) })
  await touch('touchEnd')
  await expect
    .poll(() => api(frame, 'return api.getActiveWorkbook().getActiveSheet().getZoom()'))
    .toBe(2)
  await page.touchscreen.tap(x, y)
  await expect.poll(() => selection(frame)).toBe('C8')
})

test('Sheets: a finger held still opens the menu of the cells', async ({ page }) => {
  const { frame, touch } = await touchSheet(page)
  const cell = await gridPoint(frame, { row: 3, column: 1 })
  await touch('touchStart', cell.x, cell.y)
  // the press is handed on once it is held long enough
  await expect.poll(() => selection(frame)).toBe('B4')
  await touch('touchEnd')
  await expect(univerItem(frame, 'Insert')).toBeVisible()
  expect(await selection(frame)).toBe('B4')
})

test('Sheets: a swipe over the sheet tabs opens no sheet, a tap does', async ({ page }) => {
  const { frame, touch } = await touchSheet(page)
  await api(frame, "api.getActiveWorkbook().insertSheet('Second')")
  const tab = (name: string) => frame.getByRole('tab', { name, exact: true })
  await expect(tab('Second')).toHaveAttribute('aria-selected', 'true')
  const first = frame.locator('[data-u-comp="slide-tab-item"]').first()
  await expect(first).toHaveAttribute('aria-selected', 'false')
  const at = (await first.boundingBox())!
  const [x, y] = [at.x + at.width / 2, at.y + at.height / 2]
  await touch('touchStart', x, y)
  for (const by of [15, 30, 45]) await touch('touchMove', x + by, y)
  await touch('touchEnd')
  await expect(tab('Second')).toHaveAttribute('aria-selected', 'true')
  await touch('touchStart', x, y)
  await touch('touchEnd')
  await expect(first).toHaveAttribute('aria-selected', 'true')
})

test('Sheets: a finger widens a column by its edge', async ({ page }) => {
  const { frame, touch } = await touchSheet(page)
  const width = () =>
    api<number>(frame, 'return api.getActiveWorkbook().getActiveSheet().getColumnWidth(1)')
  const before = await width()
  const header = await gridPoint(frame, { column: 1 })
  const edge = header.x + before / 2 - 2
  await touch('touchStart', edge, header.y)
  for (const by of [15, 30, 45]) await touch('touchMove', edge + by, header.y)
  await touch('touchEnd')
  await expect.poll(width).toBeGreaterThan(before + 20)
})

test('Sheets: a finger scrolls from a picture, again and again, and a tap still selects a cell', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const { frame, touch } = await touchSheet(page, PICTURES)
  const picture = frame.locator('.shape-editable').first()
  // while a scroll draws the picture anew it has no box
  let box: Awaited<ReturnType<typeof picture.boundingBox>> = null
  await expect.poll(async () => (box = await picture.boundingBox())).not.toBeNull()
  const { x, y, width, height } = box!
  const moved = async () => ((await picture.boundingBox())?.y ?? NaN) - y
  const swipe = async (from: number, by: number) => {
    const at = [x + (width * 3) / 4, y + height * 0.8 + from] as const
    await touch('touchStart', ...at)
    for (const part of [0.2, 0.4, 0.6, 0.8, 1]) await touch('touchMove', at[0], at[1] + by * part)
    await touch('touchEnd')
  }
  for (const _ of [1, 2]) {
    await swipe(0, -60)
    await expect.poll(moved).toBeCloseTo(-60, -1)
    await swipe(-60, 60)
    await expect.poll(moved).toBeCloseTo(0, -1)
  }
  await expect(frame.locator('.shape-editable.selected')).toHaveCount(0)
  const cell = await gridPoint(frame, { row: 11, column: 3 })
  await page.touchscreen.tap(cell.x, cell.y)
  await expect.poll(() => selection(frame)).toBe('D12')
})

test('Sheets: a tap on a picture selects it, and a mouse passing over it then drags nothing', async ({
  page,
}) => {
  const { frame } = await touchSheet(page, PICTURES)
  const picture = frame.locator('.shape-editable').first()
  // while a scroll draws the picture anew it has no box
  let box: Awaited<ReturnType<typeof picture.boundingBox>> = null
  await expect.poll(async () => (box = await picture.boundingBox())).not.toBeNull()
  const [x, y] = [box!.x + box!.width / 2, box!.y + box!.height / 2]
  await page.touchscreen.tap(x, y)
  await expect(frame.locator('.shape-editable.selected')).toHaveCount(1)
  await page.mouse.move(x, y)
  await page.mouse.move(x + 30, y + 20, { steps: 4 })
  await expect(frame.locator('.shape-drag-ghost')).toHaveCount(0)
  await expect(picture).toBeVisible()
})
