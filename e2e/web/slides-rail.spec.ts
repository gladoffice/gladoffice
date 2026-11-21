// SPDX-License-Identifier: Apache-2.0
// The slides rail and the Slide Sorter (docs/spec/editors.md, Slides rail and views).
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'New presentation', exact: true }).click()
})

test('cut, copy and paste slides', async ({ page }) => {
  const frame = await editor(page, 'slides')
  const thumbs = frame.locator('[data-slide-rail] [data-page-thumb]')
  await thumbs.first().click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Copy', exact: true }).click()
  await thumbs.first().click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Paste', exact: true }).click()
  await expect(thumbs).toHaveCount(2)
  await thumbs.first().click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Paste: keep source formatting' }).click()
  await expect(thumbs).toHaveCount(3)
  await thumbs.first().click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Delete slide' }).click()
  await expect(thumbs).toHaveCount(2)
  // keys in the rail
  await thumbs.nth(1).focus()
  await page.keyboard.press('Control+v')
  await expect(thumbs).toHaveCount(3)
  await page.keyboard.press('Control+x')
  await expect(thumbs).toHaveCount(2)
})

test('the slide sorter reorders and opens slides', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.locator('[data-add-slide]').click()
  await frame.getByRole('button', { name: 'Slide Sorter', exact: true }).click()
  const grid = frame.locator('[data-slide-sorter]')
  await expect(grid.locator('[data-sorter-slide]')).toHaveCount(2)
  await grid.locator('[data-sorter-slide="1"]').dragTo(grid.locator('[data-sorter-slide="0"]'))
  await grid.locator('[data-sorter-slide="1"]').dblclick()
  await expect(grid).toHaveCount(0)
  // the title slide, now second, is the one being edited
  await expect(frame.getByRole('button', { name: 'Page 2 / 2' })).toBeVisible()
  await expect(
    frame.locator('[data-artboard-page]:not([data-page-thumb] *) [data-prompt]'),
  ).toHaveCount(2)
})

test('outline view lists the slides and reading view plays in the window', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.locator('[data-add-slide]').click()
  await frame.locator('[data-outline-toggle]').click()
  const outline = frame.locator('[data-outline-view]')
  await expect(outline.locator('[data-outline-slide]')).toHaveCount(2)
  await outline.locator('[data-outline-slide="0"]').click()
  await expect(outline).toHaveCount(0)
  await expect(frame.getByRole('button', { name: 'Page 1 / 2' })).toBeVisible()

  await frame.locator('[data-reading-view]').click()
  await expect(frame.locator('[data-show-ink]')).toBeVisible()
  expect(await frame.locator('body').evaluate(() => document.fullscreenElement)).toBeNull()
  await page.keyboard.press('Escape')
  await expect(frame.locator('[data-show-ink]')).toHaveCount(0)
})

test('the ruler and the gridlines show from the slide menu', async ({ page }) => {
  const frame = await editor(page, 'slides')
  const shell = frame.locator('.artboard-viewport')
  await shell.click({ button: 'right', position: { x: 8, y: 8 } })
  await frame.getByRole('menuitem', { name: 'Show gridlines' }).click()
  await expect(frame.locator('[data-gridlines]')).toBeVisible()
  await shell.click({ button: 'right', position: { x: 8, y: 8 } })
  await frame.getByRole('menuitem', { name: 'Show ruler' }).click()
  await expect(frame.locator('[data-ruler]')).toBeVisible()
})

test('several slides are chosen with Shift and Ctrl and deleted together', async ({ page }) => {
  const frame = await editor(page, 'slides')
  for (let i = 0; i < 3; i++) await frame.locator('[data-add-slide]').click()
  const thumbs = frame.locator('[data-slide-rail] [data-page-thumb]')
  await expect(thumbs).toHaveCount(4)
  await thumbs.nth(1).click()
  await thumbs.nth(2).click({ modifiers: ['Shift'] })
  await thumbs.nth(3).click({ modifiers: ['ControlOrMeta'] })
  await expect(frame.locator('[data-slide-rail] [data-chosen]')).toHaveCount(3)
  await thumbs.nth(3).click({ button: 'right' })
  await frame.getByRole('menuitem', { name: /^Delete/ }).click()
  await expect(thumbs).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(thumbs).toHaveCount(4)
})

test('sections group slides in the rail and fold away', async ({ page }) => {
  const frame = await editor(page, 'slides')
  for (let i = 0; i < 2; i++) await frame.locator('[data-add-slide]').click()
  const thumbs = frame.locator('[data-slide-rail] [data-page-thumb]')
  await thumbs.nth(1).click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Add section' }).click()
  const name = frame.getByRole('textbox', { name: 'Section name' })
  await name.fill('Results')
  await name.press('Enter')
  await expect(frame.locator('[data-section]')).toHaveCount(2)
  await expect(frame.locator('[data-section="Results"]')).toContainText('(2)')
  // folding the first section hides its slide (the current one stays)
  await thumbs.nth(1).click()
  await frame.locator('[data-section="Default Section"] button').first().click()
  await expect(thumbs).toHaveCount(2)
})

test('guides drag, snap and drag off', async ({ page }) => {
  const frame = await editor(page, 'slides')
  const shell = frame.locator('.artboard-viewport')
  await shell.click({ button: 'right', position: { x: 8, y: 8 } })
  await frame.getByRole('menuitem', { name: 'Show guides' }).click()
  const guides = frame.locator('[data-guide]')
  await expect(guides).toHaveCount(2)
  const vertical = frame.locator('[data-guide="v"]')
  const box = (await vertical.boundingBox())!
  const slide = (await frame
    .locator('[data-artboard-page]:not([data-page-thumb] *)')
    .boundingBox())!
  // move it, then drag it off the slide: gone
  await page.mouse.move(box.x + box.width / 2, slide.y + 40)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 - 60, slide.y + 40, { steps: 4 })
  await page.mouse.up()
  const moved = (await vertical.boundingBox())!
  expect(moved.x).toBeLessThan(box.x - 30)
  await page.mouse.move(moved.x + moved.width / 2, slide.y + 40)
  await page.mouse.down()
  await page.mouse.move(slide.x - 40, slide.y + 40, { steps: 6 })
  await page.mouse.up()
  await expect(guides).toHaveCount(1)
})
