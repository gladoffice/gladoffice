// SPDX-License-Identifier: Apache-2.0
// Favourite styles shared by the app's gallery and the style site, which are one origin in
// production (docs/spec/editors.md, Style card, Favourites shared with the style site;
// docs/spec/styles-site.md, Favourites). Needs the app and the style site on one origin. A
// deploy merges no folders, but `vite preview` answers /styles/ from dist-styles/
// (docs/spec/styles-site.md, Local review), so build both and run against a preview:
//   bun run build:web
//   bun run build:styles-site
//   (cd apps/web && bunx vite preview --config vite.config.ts --port 4174 --strictPort)
//   GLADOFFICE_TEST_URL=http://127.0.0.1:4174 bunx playwright test \
//     -c e2e/web/playwright.config.ts style-favourites
// Skipped where /styles/ is not served.
import { expect, type Page } from '@playwright/test'
// the style site's pictures and fonts are on live sites (docs/testing/e2e.md, Site modes)
import { test } from '../styles-site/guard'
import { fallbackFileApis } from './helpers'

const KEY = 'gladoffice.styles.favourites'

test.beforeEach(async ({ page, request }) => {
  // a server without the style site answers with the app's own page (its SPA fallback)
  const site = await request.get('/styles/woodcut')
  const served = site.ok() && (await site.text()).includes('top-fav')
  test.skip(!served, 'the style site is not served on this origin')
  await fallbackFileApis(page)
})

/** the gallery's style picker, searched for one style */
async function pickerCard(page: Page, id: string, query: string) {
  // every category: the most styles with templates
  await page.goto('/#/templates')
  const gallery = page.getByRole('dialog', { name: 'Template library' })
  await gallery.getByRole('button', { name: 'Style', exact: true }).click()
  const picker = gallery.locator('[data-style-picker]')
  await picker.getByRole('searchbox', { name: 'Search styles' }).fill(query)
  const card = picker.locator(`[data-style-card="${id}"]`)
  await expect(card).toBeVisible()
  return { gallery, picker, card }
}

const stored = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]') as string[], KEY)

test('a style favourited in the gallery is a favourite on the style site and the other way round', async ({
  page,
  context,
}) => {
  // the gallery → the style site
  const { card } = await pickerCard(page, 'woodcut', 'woodcut')
  const star = card.locator('[data-favourite]')
  await expect(star).toHaveAttribute('aria-pressed', 'false')
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  expect(await stored(page)).toEqual(['woodcut'])

  const site = await context.newPage()
  await site.goto('/styles/woodcut')
  const top = site.locator('.top-fav[data-fav="woodcut"]')
  await expect(top).toBeVisible()
  await expect(top).toHaveAttribute('aria-pressed', 'true')
  // its Favourites view lists it, and the sidebar counts it
  await site.goto('/styles/')
  const entry = site.locator('.browse-side .fav-tab')
  await expect(entry.locator('[data-fav-count]')).toHaveText('1')
  await entry.click()
  await expect(site).toHaveURL(/\/styles\/favourites$/)
  await expect(entry).toHaveAttribute('aria-current', 'true')
  const cards = site.locator('.browse-results .style-card')
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toHaveAttribute('href', '/styles/woodcut')

  // the style site → the gallery: favourite another style on a card of Home
  await site.goto('/styles/')
  const homeStar = site.locator('.style-cards [data-fav]').first()
  const other = (await homeStar.getAttribute('data-fav'))!
  expect(other).not.toBe('woodcut')
  await homeStar.click()
  await expect(homeStar).toHaveAttribute('aria-pressed', 'true')
  expect(await stored(site)).toEqual([other, 'woodcut'])
  // the open gallery follows at once (the storage event)
  const picker = page.locator('[data-style-picker]')
  await picker.getByRole('searchbox', { name: 'Search styles' }).fill('')
  await picker.getByRole('tab', { name: 'Favorites' }).click()
  await expect(picker.locator('[data-style-card]')).toHaveCount(2)
  await expect(picker.locator('[data-style-card]').first()).toHaveAttribute(
    'data-style-card',
    other,
  )
  // and taking one out on the style site takes it out in the gallery
  await site.goto('/styles/favourites')
  await site.locator(`.browse-results [data-fav="woodcut"]`).click()
  await expect(site.locator('.browse-results .style-card')).toHaveCount(1)
  await expect(picker.locator('[data-style-card]')).toHaveCount(1)
  await site.close()
})

test('Details opens the style page in a new tab', async ({ page, context }) => {
  const { card, picker } = await pickerCard(page, 'woodcut', 'woodcut')
  const details = card.locator('[data-style-details]')
  await expect(details).toHaveAttribute('target', '_blank')
  await expect(details).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(details).toHaveAttribute('title', 'Open the style page in a new tab')
  const opened = context.waitForEvent('page')
  await details.click()
  const tab = await opened
  await tab.waitForLoadState()
  expect(new URL(tab.url()).pathname).toBe('/styles/woodcut')
  await expect(tab.getByRole('heading', { level: 1 })).toBeVisible()
  // the picker stays open and nothing was chosen
  await expect(picker).toBeVisible()
  await tab.close()
})

test("clicking a style card's body chooses the style", async ({ page }) => {
  const { card, picker, gallery } = await pickerCard(page, 'woodcut', 'woodcut')
  const choose = card.locator('[data-style-choose]')
  await expect(choose).toHaveAttribute('title', 'Choose this style')
  const name = (await card.locator('[data-style-name]').textContent())!.trim()
  await expect(choose).toHaveAttribute('aria-label', `Choose the style ${name}`)
  // a picture is the card's body too
  const picture = (await card.locator('[data-picture]').first().boundingBox())!
  await page.mouse.click(picture.x + picture.width / 2, picture.y + picture.height / 2)
  await expect(picker).toHaveCount(0)
  await expect(gallery.locator('[data-filter-chip="style"]')).toContainText(name)
})
