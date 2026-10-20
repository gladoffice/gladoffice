// SPDX-License-Identifier: Apache-2.0
// The template gallery's Style and Looks filters (docs/spec/shell.md, Home › Templates ›
// Gallery filters), on the real catalogue and stylepick's picker data.
import { expect, test, type Locator } from '@playwright/test'
import { fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

/** the gallery's template count, once it has one */
async function count(gallery: Locator): Promise<number> {
  const text = gallery.getByTestId('template-count')
  await expect(text).toHaveText(/^\d+ templates?$/, { timeout: 30_000 })
  return Number((await text.textContent())!.split(' ')[0])
}

test('the gallery filters by a style and by looks, and Any style and Clear bring every template back', async ({
  page,
}) => {
  await page
    .locator('.templates-section')
    .getByRole('button', { name: 'Poster', exact: true })
    .click()
  const gallery = page.getByRole('dialog', { name: 'All templates' })
  const all = await count(gallery)
  expect(all).toBeGreaterThan(100)
  // nothing chosen at first, and no restyling in the gallery
  await expect(gallery.locator('[data-filter-chip]')).toHaveCount(0)
  await expect(gallery.locator('[data-style-bar]')).toHaveCount(0)

  // Style: the picker lists the styles posters have, with their counts
  const styleButton = gallery.getByRole('button', { name: 'Style', exact: true })
  await styleButton.click()
  const picker = gallery.locator('[data-style-picker]')
  const anyStyle = picker.locator('[data-as-designed]')
  await expect(anyStyle).toHaveText(/Any style/, { timeout: 20_000 })
  await expect(anyStyle).toHaveAttribute('aria-pressed', 'true')
  const first = picker.locator('[data-style-card]').first()
  await expect(first).toBeVisible({ timeout: 20_000 })
  const id = (await first.getAttribute('data-style-card'))!
  const n = (await first.locator('[data-template-count]').textContent())!.trim()
  const name = (await first.locator('p').first().textContent())!.trim()
  await first.locator('button[aria-label]').first().click()
  await expect(picker).toHaveCount(0)
  await expect(gallery.getByTestId('template-count')).toHaveText(
    Number(n) === 1 ? '1 template' : `${n} templates`,
  )
  await expect(gallery.locator('[data-filter-chip="style"]')).toContainText(name)
  expect(id).toBeTruthy()
  // the cards are the templates as designed: no styled previews
  await expect(gallery.locator('[data-style-preview]')).toHaveCount(0)

  // Any style: every template again
  await styleButton.click()
  await expect(anyStyle).toHaveAttribute('aria-pressed', 'false', { timeout: 20_000 })
  await anyStyle.click()
  await expect(picker).toHaveCount(0)
  expect(await count(gallery)).toBe(all)
  await expect(gallery.locator('[data-filter-chip]')).toHaveCount(0)

  // Looks: any of the chosen ones
  await gallery.getByRole('button', { name: 'Looks' }).click()
  const panel = gallery.getByRole('dialog', { name: 'Looks' })
  const boxes = panel.locator('[data-look]')
  await expect(boxes.first()).toBeVisible({ timeout: 20_000 })
  await boxes.nth(0).getByRole('checkbox').check()
  const one = await count(gallery)
  expect(one).toBeLessThan(all)
  await boxes.nth(1).getByRole('checkbox').check()
  const two = await count(gallery)
  expect(two).toBeGreaterThanOrEqual(one)
  await expect(gallery.locator('[data-filter-chip="look"]')).toHaveCount(2)
  await expect(gallery.locator('[data-looks-count]')).toHaveText('2')
  // not part of the search text
  await expect(gallery.getByPlaceholder('Search by name, tag or style')).toHaveValue('')
  // Clear empties the selection
  await panel.getByRole('button', { name: 'Clear' }).click()
  expect(await count(gallery)).toBe(all)
  await expect(gallery.locator('[data-filter-chip]')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  // Escape closed only the popover
  await expect(gallery).toBeVisible()
})
