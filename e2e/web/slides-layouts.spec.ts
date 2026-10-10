// SPDX-License-Identifier: Apache-2.0
// Layouts and placeholders (docs/spec/editors.md): a new deck starts on a Title Slide,
// prompts show on the canvas only, slides are added with a layout, Change Layout moves
// placeholders by role and Ctrl+Enter goes to the next placeholder.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'New Slides', exact: true }).click()
})

const canvas = '[data-oab-page]:not([data-page-thumb] *)'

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
