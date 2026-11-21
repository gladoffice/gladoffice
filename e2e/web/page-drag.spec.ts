// SPDX-License-Identifier: Apache-2.0
// Dragging pages to reorder (docs/spec/editors.md, Dragging pages to reorder): the
// insertion line, moving every chosen page, one undo step.
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  // the page strip open whatever the window's height
  await page.addInitScript(() => localStorage.setItem('artboard:pages-collapsed', '0'))
  await page.goto('/')
})

const ids = (thumbs: Locator) =>
  thumbs.evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.pageId))

/** press on `from`, then move over the points of `to` (fractions of its box) */
async function dragOver(page: Page, from: Locator, to: Locator, fx: number, fy: number) {
  const a = (await from.boundingBox())!
  const b = (await to.boundingBox())!
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(a.x + a.width / 2 + 4, a.y + a.height / 2 + 4, { steps: 3 })
  await page.mouse.move(b.x + b.width * fx, b.y + b.height * fy, { steps: 8 })
}

async function slides(page: Page, count: number) {
  await page.getByRole('link', { name: 'New presentation', exact: true }).click()
  const frame = await editor(page, 'slides')
  for (let i = 1; i < count; i++) await frame.locator('[data-add-slide]').click()
  const thumbs = frame.locator('[data-slide-rail] [data-page-thumb]')
  await expect(thumbs).toHaveCount(count)
  return { frame, thumbs }
}

const line = (frame: FrameLocator) => frame.locator('[data-page-drop]')

test('dragging a slide shows the insertion line and moves it there', async ({ page }) => {
  const { frame, thumbs } = await slides(page, 4)
  const [a, b, c, d] = await ids(thumbs)
  // over its own place: no line
  await dragOver(page, thumbs.nth(0), thumbs.nth(0), 0.5, 0.9)
  await expect(line(frame)).toHaveCount(0)
  // under the third slide: a line across the rail, below it
  const third = (await thumbs.nth(2).boundingBox())!
  await page.mouse.move(third.x + third.width / 2, third.y + third.height * 0.8, { steps: 6 })
  await expect(line(frame)).toBeVisible()
  const l = (await line(frame).boundingBox())!
  expect(l.height).toBeLessThan(4)
  expect(l.width).toBeGreaterThan(third.width - 4)
  expect(l.y).toBeGreaterThan(third.y + third.height - 2)
  await page.mouse.up()
  await expect(line(frame)).toHaveCount(0)
  await expect.poll(() => ids(thumbs)).toEqual([b, c, a, d])
  // the moved slide is the one on show
  await expect(frame.getByRole('button', { name: 'Page 3 / 4' })).toBeVisible()
})

test('dragging a chosen slide moves every chosen slide and Undo restores the order', async ({
  page,
}) => {
  const { frame, thumbs } = await slides(page, 5)
  const order = await ids(thumbs)
  const [a, b, c, d, e] = order
  await thumbs.nth(0).click()
  await thumbs.nth(2).click({ modifiers: ['ControlOrMeta'] })
  await expect(frame.locator('[data-slide-rail] [data-chosen]')).toHaveCount(2)
  // drag the second chosen slide after the fourth slide
  await dragOver(page, thumbs.nth(2), thumbs.nth(3), 0.5, 0.8)
  await expect(line(frame)).toBeVisible()
  await page.mouse.up()
  await expect.poll(() => ids(thumbs)).toEqual([b, d, a, c, e])
  // the moved slides stay chosen
  await expect(frame.locator('[data-slide-rail] [data-chosen]')).toHaveCount(2)
  await expect(thumbs.nth(2)).toHaveAttribute('data-chosen')
  await expect(thumbs.nth(3)).toHaveAttribute('data-chosen')
  // one undo step
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => ids(thumbs)).toEqual(order)

  // a slide that is not chosen moves alone, and is chosen
  await thumbs.nth(0).click()
  await thumbs.nth(1).click({ modifiers: ['Shift'] })
  await dragOver(page, thumbs.nth(4), thumbs.nth(0), 0.5, 0.2)
  await page.mouse.up()
  await expect.poll(() => ids(thumbs)).toEqual([e, a, b, c, d])
  await expect(frame.locator('[data-slide-rail] [data-chosen]')).toHaveCount(1)
})

test('the page strip shows the insertion line between pages', async ({ page }) => {
  await page.getByRole('link', { name: 'New Design', exact: true }).click()
  const frame = await editor(page, 'design')
  for (let i = 0; i < 2; i++) await frame.locator('[data-page-strip] [data-add-slide]').click()
  const thumbs = frame.locator('[data-page-strip] [data-page-thumb]')
  await expect(thumbs).toHaveCount(3)
  const [a, b, c] = await ids(thumbs)
  // the last page to the very start: an upright line left of the first page
  await dragOver(page, thumbs.nth(2), thumbs.nth(0), 0.2, 0.5)
  await expect(line(frame)).toBeVisible()
  const first = (await thumbs.nth(0).boundingBox())!
  const l = (await line(frame).boundingBox())!
  expect(l.width).toBeLessThan(4)
  expect(l.x).toBeLessThan(first.x)
  await page.mouse.up()
  await expect.poll(() => ids(thumbs)).toEqual([c, a, b])
})
