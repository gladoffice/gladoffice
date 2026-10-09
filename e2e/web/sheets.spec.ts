// SPDX-License-Identifier: Apache-2.0
// Sheets chrome in a browser window: the ribbon fits any width.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('a narrow window folds ribbon groups instead of scrolling them away', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 })
  await page.goto('/')
  await page.getByRole('button', { name: 'New Sheet', exact: true }).click()
  const frame = await editor(page, 'sheets')
  const ribbon = frame.locator('.ribbon')
  await expect(ribbon.locator('.ribbon-group.folded').first()).toBeVisible()
  const [scroll, client] = await ribbon.evaluate((el) => [el.scrollWidth, el.clientWidth])
  expect(scroll).toBeLessThanOrEqual(client)
  // The last group opens in full, and its commands work from there.
  const fold = ribbon.locator('.ribbon-group.folded .ribbon-group-fold').last()
  await fold.click()
  const pop = frame.locator('.ribbon-group-pop')
  await expect(pop).toBeVisible()
  const box = await pop.boundingBox()
  expect(box!.x + box!.width).toBeLessThanOrEqual(1024)
  await page.keyboard.press('Escape')
  await expect(pop).toHaveCount(0)
  // A wide window shows every group.
  await page.setViewportSize({ width: 1920, height: 700 })
  await expect(ribbon.locator('.ribbon-group.folded')).toHaveCount(0)
})

for (const [kind, action] of [
  ['sheets', 'New Sheet'],
  ['slides', 'New Slides'],
] as const) {
  test(`a new ${kind} document is not marked unsaved before any edit`, async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: action, exact: true }).click()
    await editor(page, kind)
    // Give late layout passes time to report; none of them is a user edit.
    await page.waitForTimeout(1500)
    await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveClass(/is-dirty/)
  })
}

test('an editor never pulls focus out of an open shell menu', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'New Sheet', exact: true }).click()
  const frame = await editor(page, 'sheets')
  // A ribbon tab press makes the grid re-select its cell a moment later.
  await frame.locator('.ribbon-tabs').getByRole('button', { name: 'Data', exact: true }).click()
  await page.locator('#language-button').click()
  await page.waitForTimeout(800)
  await expect(page.getByRole('menuitemradio', { name: 'Français', exact: true })).toBeVisible()
  await expect(page.locator('#language-button')).toBeFocused()
})
