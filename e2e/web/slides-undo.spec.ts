// SPDX-License-Identifier: Apache-2.0
// Undo steps around a text session and the colour picker (docs/spec/editors/design.md, Steps
// and sessions).
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

const canvas = '[data-artboard-page]:not([data-page-thumb] *)'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.slides').click()
})

test('a swatch click is one undo step', async ({ page }) => {
  const frame = await editor(page, 'slides')
  const shapes = frame.locator(`${canvas} [data-el-type="shape"]`)
  await frame
    .locator(canvas)
    .first()
    .click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('r')
  await expect(shapes).toHaveCount(1)
  // nothing selected: the toolbar shows the page's controls
  await page.keyboard.press('Escape')
  const well = frame.locator('[data-command="picker.color.Page background color"]')
  await expect(well).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await well.click()
  await frame.locator('.picker .swatch').last().click()
  await expect(well).toHaveCSS('background-color', 'rgb(255, 145, 77)')
  await page.keyboard.press('Escape')
  await expect(frame.locator('.picker')).toHaveCount(0)
  await frame
    .locator(canvas)
    .first()
    .click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+z')
  await expect(well).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(shapes).toHaveCount(1)
})

test('typing, then another slide and a new shape: Undo takes back one at a time', async ({
  page,
}) => {
  const frame = await editor(page, 'slides')
  const thumbs = frame.locator('[data-slide-rail] [data-page-thumb]')
  const shapes = frame.locator(`${canvas} [data-el-type="shape"]`)
  const words = frame.locator(canvas).getByText('Quarterly report')
  await frame
    .locator(canvas)
    .first()
    .click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+m')
  await expect(thumbs).toHaveCount(2)
  await thumbs.first().click()
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  await expect(frame.locator(`${canvas} [contenteditable="true"]`)).toBeFocused()
  await page.keyboard.type('Quarterly report')
  // the slide is changed with the box still open
  await thumbs.nth(1).click()
  await expect(words).toHaveCount(0)
  await frame
    .locator(canvas)
    .first()
    .click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('r')
  await expect(shapes).toHaveCount(1)
  await page.keyboard.press('Control+z')
  await expect(shapes).toHaveCount(0)
  await thumbs.first().click()
  await expect(words).toBeVisible()
  // from the second slide, Undo goes to the first, where it takes back the words
  await thumbs.nth(1).click()
  await expect(words).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(frame.locator(`${canvas} [data-el-type="text"]`).last()).toContainText(/heading/i)
  await expect(words).toHaveCount(0)
})
