// SPDX-License-Identifier: Apache-2.0
// Layouts and placeholders (docs/spec/editors.md): a new deck starts on a Title Slide,
// prompts show on the canvas only, slides are added with a layout, Change Layout moves
// placeholders by role and Ctrl+Enter goes to the next placeholder (PowerPoint for Windows).
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'New presentation', exact: true }).click()
})

const canvas = '[data-artboard-page]:not([data-page-thumb] *)'

test('a slide is added with a layout and its prompts show on the canvas only', async ({ page }) => {
  const frame = await editor(page, 'slides')
  // a new deck's first slide is a Title Slide with its two prompts
  await expect(frame.locator(`${canvas} [data-prompt]`)).toHaveCount(2)
  await expect(frame.locator(`${canvas} [data-prompt]`).first()).toContainText('Click to add title')
  await expect(frame.locator('[data-page-thumb] [data-prompt]')).toHaveCount(0)

  // New slide follows a title slide with Title and Content
  await frame.locator('[data-add-slide]').click()
  await expect(frame.locator(`${canvas} [data-prompt]`).last()).toContainText('Click to add text')

  // the menu adds a Comparison slide: five placeholders
  await frame.locator('[data-add-slide-layout]').click()
  await frame.locator('[data-layout-grid] [data-layout="comparison"]').click()
  await expect(frame.locator(`${canvas} [data-prompt]`)).toHaveCount(5)
  await expect(frame.locator('[data-slide-rail] [data-page-thumb]')).toHaveCount(3)

  // Change Layout to Title Only keeps the placeholders and moves the title
  await page.keyboard.press('Escape')
  await frame.locator('[data-change-layout]').click()
  await frame.locator('[data-layout-grid] [data-layout="title-only"]').click()
  await expect(frame.locator(`${canvas} [data-el-type="text"]`)).toHaveCount(5)
})

test('a click on an empty placeholder starts typing in it', async ({ page }) => {
  const frame = await editor(page, 'slides')
  const title = frame.locator(`${canvas} [data-el-type="text"]`).first()
  await frame.locator(`${canvas} [data-prompt]`).first().click()
  await page.keyboard.type('Annual report')
  await page.keyboard.press('Escape')
  await expect(title).toHaveText('Annual report')
})

test('leaving an empty placeholder keeps its prompt and adds no undo step', async ({ page }) => {
  const frame = await editor(page, 'slides')
  const undo = frame.getByRole('button', { name: /^Undo/ })
  await expect(undo).toBeDisabled()
  await frame.locator(`${canvas} [data-prompt]`).first().click()
  // click away without typing
  await frame.locator(`${canvas}`).click({ position: { x: 5, y: 5 } })
  await expect(frame.locator(`${canvas} [data-prompt]`)).toHaveCount(2)
  await expect(frame.locator(`${canvas} [data-prompt]`).first()).toContainText('Click to add title')
  await expect(undo).toBeDisabled()
})

test('Ctrl+Enter moves to the next placeholder, then to a new slide', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.locator(`${canvas} [data-prompt]`).first().dblclick()
  await page.keyboard.type('Annual report')
  await page.keyboard.press('Control+Enter')
  await page.keyboard.type('2026')
  await page.keyboard.press('Control+Enter')
  await expect(frame.locator('[data-slide-rail] [data-page-thumb]')).toHaveCount(2)
  await page.keyboard.type('Agenda')
  await page.keyboard.press('Escape')
  await expect(frame.locator(`${canvas} [data-el-type="text"]`).first()).toHaveText('Agenda')
})

test('Ctrl+Enter on a selected placeholder enters the next one and never starts the show', async ({
  page,
}) => {
  // PowerPoint for Windows' key; on a Mac ⌘Return starts the show (shortcuts.test.ts)
  test.skip(await page.evaluate(() => /mac/i.test(navigator.platform)), 'not a Mac key')
  const frame = await editor(page, 'slides')
  const show = frame.locator('[data-show-ink]')
  await frame.locator(`${canvas} [data-prompt]`).first().dblclick()
  await page.keyboard.type('Annual report')
  // the title stays selected, no longer edited
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+Enter')
  await expect(show).toHaveCount(0)
  await page.keyboard.type('2026')
  await page.keyboard.press('Escape')
  await expect(frame.locator(`${canvas} [data-el-type="text"]`).nth(1)).toHaveText('2026')
  // The last placeholder creates the New Slide layout and starts typing in its title.
  await page.keyboard.press('Control+Enter')
  await expect(frame.locator('[data-slide-rail] [data-page-thumb]')).toHaveCount(2)
  await expect(frame.locator(`${canvas} [data-prompt]`)).toHaveCount(1)
  await expect(frame.locator(`${canvas} [data-prompt]`)).toContainText('Click to add text')
  await page.keyboard.type('Second title slide')
  await page.keyboard.press('Escape')
  await expect(frame.locator(`${canvas} [data-el-type="text"]`).first()).toHaveText(
    'Second title slide',
  )
  await expect(show).toHaveCount(0)
})

test('the Slides Templates panel has no category, language or single-size filter', async ({
  page,
}) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Templates', exact: true }).click()
  await expect(frame.getByPlaceholder('Search templates')).toBeVisible()
  await expect(frame.getByRole('combobox', { name: 'Category' })).toHaveCount(0)
  await expect(frame.getByRole('combobox', { name: 'Language of the design' })).toHaveCount(0)
  // a size filter shows only when presentations come in more than one size (editors.md,
  // Templates panel): never a single choice beside All sizes
  const all = frame.getByRole('button', { name: 'All sizes', exact: true })
  if (await all.count()) {
    const sizes = all.locator('xpath=..').getByRole('button')
    expect(await sizes.count()).toBeGreaterThanOrEqual(3)
    await expect(sizes.filter({ hasText: '1920×1080' })).toHaveCount(1)
  }
})
