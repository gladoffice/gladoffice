// SPDX-License-Identifier: Apache-2.0
// The template gallery finds a template by its id (docs/spec/shell.md, Home › Templates ›
// Search by id), on the real catalogue.
import { expect, test, type Page } from '@playwright/test'
import { fallbackFileApis, featureVideo, featureVideoOff } from './helpers'

const ID = 'video-how-a-battery-stores-energy-g35211'

/** the gallery's only card is the template, and it opens that template's preview */
async function findsIt(page: Page) {
  const cards = page.locator('#template-gallery').getByTestId('template-card')
  await expect(cards).toHaveCount(1, { timeout: 30_000 })
  await cards.first().click()
  await expect(page).toHaveURL(new RegExp(`#/templates/${ID}$`))
}

test('the gallery finds a template by its id in All and in its category', async ({ page }) => {
  test.skip(!featureVideo, featureVideoOff)
  await fallbackFileApis(page)
  await page.goto('/#/templates')
  const search = page.locator('#template-gallery [data-gallery-search]')
  await search.fill(` ${ID.toUpperCase()} `)
  await findsIt(page)

  // in another interface language, by its g-number, in its category
  await page.addInitScript(() => localStorage.setItem('gladoffice.ui.language', 'de'))
  await page.goto('/#/templates?category=video&q=g35211')
  // only the hash changed: load the page again, in German
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', /^de\b/)
  await findsIt(page)
})
