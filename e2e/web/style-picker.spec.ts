// SPDX-License-Identifier: Apache-2.0
// The style picker (docs/spec/editors.md, Style picker), on stylepick's real picker data,
// as the gallery's Style filter opens it. The filter itself: template-filters.spec.ts; the
// editors' Design panel: design-panel.spec.ts.
import { expect, test, type Page } from '@playwright/test'
import { fallbackFileApis } from './helpers'
import { tabKey } from './helpers/keyboard'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

/** the gallery's style picker, open */
async function galleryPicker(page: Page) {
  // every category: the most styles with templates
  await page.goto('/#/templates')
  const gallery = page.getByRole('dialog', { name: 'Template library' })
  await gallery.getByRole('button', { name: 'Style', exact: true }).click()
  const picker = gallery.locator('[data-style-picker]')
  await expect(picker.locator('[data-style-card]').first()).toBeVisible({ timeout: 20_000 })
  return { gallery, picker }
}

test("clicking a style card's body chooses the style", async ({ page }) => {
  const { gallery, picker } = await galleryPicker(page)
  // a sub-category lists its styles (those with templates)
  const tree = picker.locator('[data-style-categories]')
  await tree.getByRole('button', { name: 'Printmaking', exact: true }).click()
  const subs = tree.locator('[data-style-subcategories] button')
  await expect(subs.first()).toBeVisible()
  let listed = false
  for (let i = 0; i < (await subs.count()) && !listed; i++) {
    await subs.nth(i).click()
    listed = !/^0 /.test((await picker.locator('[data-style-count]').textContent()) ?? '0 ')
  }
  expect(listed).toBe(true)
  await expect(picker.locator('[data-style-card]').first()).toBeVisible({ timeout: 20_000 })
  await tree.locator('button[aria-pressed]').first().click()
  await picker.getByRole('searchbox', { name: 'Search styles' }).fill('woodcut')
  const card = picker.locator('[data-style-card="woodcut"]')
  await expect(card).toBeVisible({ timeout: 15_000 })
  // pictures, the name, and the row of count, More like this, favourite and Details; no
  // magnifier, Copy prompt or description bar
  await expect(card.locator('[data-picture]').first()).toBeVisible()
  const name = (await card.locator('[data-style-name]').textContent())!.trim()
  const controls = card.locator('[data-style-controls]')
  await expect(controls.locator('[data-template-count]')).toBeVisible()
  await expect(controls.locator('[data-similar]')).toBeVisible()
  await expect(controls.locator('[data-favourite]')).toBeVisible()
  await expect(controls.locator('[data-style-details]')).toBeVisible()
  await expect(card.locator('[data-zoom]')).toHaveCount(0)
  await expect(card.getByText('Copy prompt')).toHaveCount(0)
  await expect(picker.locator('[data-style-description-region]')).toHaveCount(0)
  for (const control of await card.locator('button, a').all())
    await expect(control).toHaveCSS('cursor', 'pointer')
  // the heart and More like this choose nothing
  await controls.locator('[data-favourite]').click()
  await expect(controls.locator('[data-favourite]')).toHaveAttribute('aria-pressed', 'true')
  await expect(picker).toBeVisible()
  // a click on the name (the card's body) chooses the style
  const nameBox = (await card.locator('[data-style-name]').boundingBox())!
  await expect(card.locator('[data-style-choose]')).toHaveAttribute('title', 'Choose this style')
  await page.mouse.click(nameBox.x + nameBox.width / 2, nameBox.y + nameBox.height / 2)
  await expect(picker).toHaveCount(0)
  await expect(gallery.locator('[data-filter-chip="style"]')).toContainText(name)
})

test('the style card chooses from the keyboard', async ({ page }) => {
  const { gallery, picker } = await galleryPicker(page)
  await picker.getByRole('searchbox', { name: 'Search styles' }).fill('woodcut')
  const card = picker.locator('[data-style-card="woodcut"]')
  await expect(card).toBeVisible({ timeout: 15_000 })
  const choose = card.locator('[data-style-choose]')
  await choose.focus()
  // Tab moves to the card's own controls, each a stop
  await page.keyboard.press(tabKey(page))
  await expect(card.locator('[data-similar]')).toBeFocused()
  await page.keyboard.press(tabKey(page))
  await expect(card.locator('[data-favourite]')).toBeFocused()
  await page.keyboard.press(tabKey(page))
  await expect(card.locator('[data-style-details]')).toBeFocused()
  await choose.focus()
  await page.keyboard.press('Space')
  await expect(picker).toHaveCount(0)
  await expect(gallery.locator('[data-filter-chip="style"]')).toBeVisible()
})
