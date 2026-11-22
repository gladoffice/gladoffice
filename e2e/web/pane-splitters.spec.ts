// SPDX-License-Identifier: Apache-2.0
// The editor's resizable panes (docs/spec/editors.md, Resizable panes): the side panel,
// the slide rail and the speaker notes share one splitter. Drag, the arrow keys, Home and
// End resize; a double-click resets; each size is kept per kind of document.
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis, homeCardName } from './helpers'

test.use({ viewport: { width: 1440, height: 900 } })

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

async function newDocument(page: Page, kind: 'Design' | 'Website' | 'Slides') {
  // Home's card for Slides says New presentation (the presentation wording)
  const card = kind === 'Slides' ? 'New presentation' : `New ${kind}`
  await page.getByRole('link', { name: homeCardName(card) }).click()
  return editor(page, kind === 'Slides' ? 'slides' : 'design')
}

/** opens the side panel on its first tab (Templates) when no tab is open */
async function sidePanel(frame: FrameLocator) {
  const panel = frame.locator('[data-side-panel]')
  if (!(await panel.isVisible()))
    await frame.getByRole('button', { name: 'Templates', exact: true }).first().click()
  await expect(panel).toBeVisible()
  return panel
}

const width = async (l: Locator) => Math.round((await l.boundingBox())!.width)
const height = async (l: Locator) => Math.round((await l.boundingBox())!.height)

/** drags a handle by `dx`, `dy` window px from its middle */
async function drag(page: Page, handle: Locator, dx: number, dy: number) {
  const box = (await handle.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 })
  await page.mouse.move(x + dx, y + dy, { steps: 4 })
  await page.mouse.up()
}

/** how many template tiles share the first row */
const firstRow = (panel: Locator) =>
  panel.locator('button.template-tile[title]').evaluateAll((tiles) => {
    const top = tiles[0]?.getBoundingClientRect().top
    return tiles.filter((t) => Math.abs(t.getBoundingClientRect().top - top!) < 2).length
  })

test('the side panel resizes on its inner edge and keeps its width per kind', async ({ page }) => {
  await page.goto('/')
  let frame = await newDocument(page, 'Design')
  let panel = await sidePanel(frame)
  const handle = frame.locator('[data-panel-resize]')
  await expect(handle).toHaveAttribute('role', 'separator')
  await expect(handle).toHaveAttribute('aria-orientation', 'vertical')
  await expect(handle).toHaveAttribute('aria-valuenow', '300')
  expect(await width(panel)).toBe(300)
  await expect(panel.locator('button.template-tile[title]').first()).toBeVisible({
    timeout: 30_000,
  })
  const columns = await firstRow(panel)

  // dragged towards the canvas it widens, and the tile grid fills the width
  await drag(page, handle, 200, 0)
  await expect(handle).toHaveAttribute('aria-valuenow', '500')
  expect(await width(panel)).toBe(500)
  await expect.poll(() => firstRow(panel)).toBeGreaterThan(columns)

  // the width is kept for designs, across a reload; a website keeps its own
  await page.reload()
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  frame = await newDocument(page, 'Design')
  panel = await sidePanel(frame)
  expect(await width(panel)).toBe(500)
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  frame = await newDocument(page, 'Website')
  panel = await sidePanel(frame)
  expect(await width(panel)).toBe(300)
})

test('the rail handle resizes with the arrow keys and a double-click resets it', async ({
  page,
}) => {
  await page.goto('/')
  const frame = await newDocument(page, 'Slides')
  const rail = frame.locator('[data-slide-rail]')
  const handle = frame.locator('[data-rail-resize]')
  await expect(handle).toHaveAttribute('aria-label', 'Resize slide thumbnails')
  await expect(handle).toHaveAttribute('aria-valuenow', '196')
  const before = await width(rail)
  await handle.focus()
  await page.keyboard.press('ArrowRight')
  await expect(handle).toHaveAttribute('aria-valuenow', '212')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect(handle).toHaveAttribute('aria-valuenow', '180')
  expect(await width(rail)).toBe(before - 16)
  await page.keyboard.press('Home')
  await expect(handle).toHaveAttribute('aria-valuenow', '120')
  await page.keyboard.press('End')
  await expect(handle).toHaveAttribute(
    'aria-valuenow',
    (await handle.getAttribute('aria-valuemax'))!,
  )
  await handle.dblclick()
  await expect(handle).toHaveAttribute('aria-valuenow', '196')
  expect(await width(rail)).toBe(before)
})

test('the notes handle resizes by drag, arrow keys, Home and End, and a double-click resets it', async ({
  page,
}) => {
  await page.goto('/')
  const frame = await newDocument(page, 'Slides')
  const notes = frame.locator('[data-notes-pane]')
  const handle = frame.locator('[data-notes-resize]')
  if (!(await handle.isVisible()))
    await notes.getByRole('button', { name: 'Show notes', exact: true }).click()
  await expect(handle).toHaveAttribute('aria-orientation', 'horizontal')
  await expect(handle).toHaveAttribute('aria-valuenow', '112')
  expect(await height(notes)).toBe(112)

  // up grows it
  await drag(page, handle, 0, -100)
  await expect(handle).toHaveAttribute('aria-valuenow', '212')
  expect(await height(notes)).toBe(212)
  await page.keyboard.press('ArrowUp')
  await expect(handle).toHaveAttribute('aria-valuenow', '228')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(handle).toHaveAttribute('aria-valuenow', '196')
  await page.keyboard.press('Home')
  await expect(handle).toHaveAttribute('aria-valuenow', '64')
  await page.keyboard.press('End')
  const top = (await handle.getAttribute('aria-valuemax'))!
  await expect(handle).toHaveAttribute('aria-valuenow', top)
  expect(Number(top)).toBeLessThanOrEqual(400)

  // Escape cancels a drag: the size goes back to the one chosen before it
  const box = (await handle.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 120, { steps: 4 })
  await expect(handle).not.toHaveAttribute('aria-valuenow', top)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(handle).toHaveAttribute('aria-valuenow', top)

  await handle.dblclick()
  await expect(handle).toHaveAttribute('aria-valuenow', '112')
  expect(await height(notes)).toBe(112)
})

test.describe('right to left', () => {
  test.use({ locale: 'ar' })

  test('the side panel widens towards the canvas, to the left', async ({ page }) => {
    await page.goto('/#/new/design')
    const frame = await editor(page, 'design')
    const handle = frame.locator('[data-panel-resize]')
    if (!(await handle.isVisible()))
      await frame.locator('button[aria-pressed="false"]').first().click()
    const panel = frame.locator('[data-side-panel]')
    await expect(panel).toBeVisible()
    await expect(handle).toHaveAttribute('aria-valuenow', '300')
    await drag(page, handle, -120, 0)
    await expect(handle).toHaveAttribute('aria-valuenow', '420')
    expect(await width(panel)).toBe(420)
    // the arrow towards the canvas, left, widens it too
    await handle.focus()
    await page.keyboard.press('ArrowLeft')
    await expect(handle).toHaveAttribute('aria-valuenow', '436')
  })
})
