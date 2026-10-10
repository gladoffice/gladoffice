// SPDX-License-Identifier: Apache-2.0
// The slides rail and the Slide Sorter (docs/spec/editors.md, Slides rail and views).
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'New Slides', exact: true }).click()
})

test('cut, copy and paste slides', async ({ page }) => {
  const frame = await editor(page, 'slides')
  const thumbs = frame.locator('[data-slide-rail] [data-page-thumb]')
  await thumbs.first().click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Copy', exact: true }).click()
  await thumbs.first().click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Paste', exact: true }).click()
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
  await expect(frame.locator('[data-oab-page]:not([data-page-thumb] *) [data-prompt]')).toHaveCount(
    2,
  )
})
