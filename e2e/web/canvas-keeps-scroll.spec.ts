// SPDX-License-Identifier: Apache-2.0
// An edit never moves the canvas (docs/spec/editors.md, Canvas): after scrolling down,
// resizing, moving or typing in an element leaves the page where it is, in Website,
// Design and Slides.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.use({ viewport: { width: 1400, height: 900 } })

const WEBSITE = 'website-hien-hue-slow-walks-g12676'
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
const canvas = '[data-artboard-page]:not([data-page-thumb] *)'

/** where the page is drawn on screen (the canvas pans it; it has no scrollbar) */
const pageTop = (frame: FrameLocator) =>
  frame.locator('.artboard-world').evaluate((w) => w.getBoundingClientRect().top)

async function scrollDown(page: Page, frame: FrameLocator, by: number) {
  await frame.locator('.artboard-viewport').hover()
  const before = await pageTop(frame)
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, by / 4)
  await expect.poll(() => pageTop(frame)).toBeLessThan(before - by / 2)
}

/** a text box drawn well inside the canvas viewport */
async function visibleText(page: Page) {
  const handle = await page.locator('iframe[data-editor-kind]').last().elementHandle()
  const inner = (await handle?.contentFrame()) ?? page.mainFrame()
  return inner.evaluate(() => {
    const view = document.querySelector('.artboard-viewport')!.getBoundingClientRect()
    const texts = [
      ...document.querySelectorAll<HTMLElement>('.artboard-page-shell [data-el-type="text"]'),
    ]
    for (const t of texts) {
      const r = t.getBoundingClientRect()
      if (r.width < 60 || r.height < 14) continue
      const cy = r.top + r.height / 2
      if (cy < view.top + 80 || cy > view.bottom - 80) continue
      if (r.left < view.left + 40 || r.right > view.right - 40) continue
      return t.dataset.elId!
    }
    throw new Error('no text box in view')
  })
}

/**
 * Resize the element a click on a text selects (on a website page its section) by a
 * handle in view, move it, then type five characters into the text (selected at any
 * depth with Ctrl/Cmd): the page stays where it was drawn at every step.
 */
async function editsKeepTheScroll(page: Page, frame: FrameLocator) {
  const id = await visibleText(page)
  const text = frame.locator(`.artboard-viewport .artboard-page-shell [data-el-id="${id}"]`)
  const centre = async () => {
    const r = (await text.boundingBox())!
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }
  const at = await centre()
  await page.mouse.click(at.x, at.y)
  const selection = frame.locator('.artboard-selection-frame:not(.editing)')
  await expect(selection).toHaveCount(1)
  const top = await pageTop(frame)
  const still = async (what: string) =>
    expect(Math.abs((await pageTop(frame)) - top), what).toBeLessThan(4)

  // resize: drag a handle drawn inside the viewport, watching the page at every step
  const view = (await frame.locator('.artboard-viewport').boundingBox())!
  const handles = await selection.locator('.artboard-handle').all()
  let handle: { x: number; y: number } | null = null
  for (const h of handles) {
    const b = await h.boundingBox()
    if (!b) continue
    const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    if (c.x > view.x + 20 && c.x < view.x + view.width - 20)
      if (c.y > view.y + 20 && c.y < view.y + view.height - 20) handle = c
  }
  expect(handle, 'a resize handle in view').not.toBeNull()
  await page.mouse.move(handle!.x, handle!.y)
  await page.mouse.down()
  for (let i = 1; i <= 6; i++) {
    await page.mouse.move(handle!.x - i * 4, handle!.y - i * 2)
    await still(`resize step ${i}`)
  }
  await page.mouse.up()
  await page.waitForTimeout(300)
  await still('after the resize')

  // move: drag the selected element by the text inside it
  const from = await centre()
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let i = 1; i <= 6; i++) {
    await page.mouse.move(from.x + i * 5, from.y + i * 3)
    await still(`move step ${i}`)
  }
  await page.mouse.up()
  await page.waitForTimeout(300)
  await still('after the move')

  // type: select the text itself, Enter edits it
  const t = await centre()
  await page.keyboard.down(MOD)
  await page.mouse.click(t.x, t.y)
  await page.keyboard.up(MOD)
  await expect(frame.locator(`.artboard-selection-frame[data-selection-id="${id}"]`)).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(frame.locator('.artboard-selection-frame.editing')).toHaveCount(1)
  for (const ch of 'abcde') {
    await page.keyboard.type(ch)
    await still(`typing ${ch}`)
  }
  await page.waitForTimeout(300)
  await still('after typing')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  await still('after leaving the text')
}

test('Website: edits after scrolling down leave the canvas where it is', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto(`/new?template=${WEBSITE}`)
  const frame = await editor(page, 'design')
  await expect(frame.locator('.artboard-page-shell [data-el-id]').first()).toBeVisible()
  await page.waitForTimeout(1000)
  await scrollDown(page, frame, 1600)
  await editsKeepTheScroll(page, frame)
})

async function addText(page: Page, frame: FrameLocator) {
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Add a little body text' }).first().click()
  await page.keyboard.type('Some text')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(frame.locator(`${canvas} [data-el-type="text"]`).last()).toBeVisible()
  // the panel closed, the canvas is wide enough for the zoomed-in text box
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await expect(frame.getByRole('button', { name: 'Add a little body text' })).toHaveCount(0)
  // a canvas nobody zoomed fits its new width: wait until the text box stays put
  const box = frame.locator(`${canvas} [data-el-type="text"]`).last()
  let last = ''
  await expect
    .poll(async () => {
      const now = JSON.stringify(await box.boundingBox())
      const settled = now === last
      last = now
      return settled
    })
    .toBe(true)
}

for (const kind of ['design', 'slides'] as const) {
  const link = kind === 'design' ? 'New Design' : 'New Slides'
  const name = kind === 'design' ? 'Design' : 'Slides'
  test(`${name}: edits after zooming in and scrolling down leave the canvas where it is`, async ({
    page,
  }) => {
    await fallbackFileApis(page)
    await page.goto('/')
    await page.getByRole('link', { name: link, exact: true }).click()
    const frame = await editor(page, kind)
    await addText(page, frame)
    // zoom in on the text, then scroll so it sits higher in the viewport
    const text = (await frame.locator(`${canvas} [data-el-type="text"]`).last().boundingBox())!
    await page.mouse.move(text.x + text.width / 2, text.y + text.height / 2)
    await page.keyboard.down('Control')
    // the square design fits the width the closed panel left (a page taller than the
    // window's shape fits its width): two steps keep its wide text inside the window; a
    // slide takes three, so its empty title prompt leaves the window
    const steps = kind === 'design' ? 2 : 3
    for (let i = 0; i < steps; i++) await page.mouse.wheel(0, -100)
    await page.keyboard.up('Control')
    await scrollDown(page, frame, 200)
    await editsKeepTheScroll(page, frame)
  })
}
