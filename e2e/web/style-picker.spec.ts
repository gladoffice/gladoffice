// SPDX-License-Identifier: Apache-2.0
// The style picker (docs/spec/editors.md, Style picker), on stylepick's real picker data,
// as the gallery's Style filter opens it. The filter itself: template-filters.spec.ts; the
// editors' Design panel: design-panel.spec.ts.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { fallbackFileApis, repoRoot } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

/** the gallery's style picker, open */
async function galleryPicker(page: Page) {
  // every category: the most styles with templates
  await page
    .getByRole('link', { name: /^See all / })
    .first()
    .click()
  const gallery = page.getByRole('dialog', { name: 'Template library' })
  await gallery.getByRole('button', { name: 'Style', exact: true }).click()
  const picker = gallery.locator('[data-style-picker]')
  await expect(picker.locator('[data-style-card]').first()).toBeVisible({ timeout: 20_000 })
  return { gallery, picker }
}

test("the magnifier shows a style's pictures full size", async ({ page }) => {
  const { gallery, picker } = await galleryPicker(page)
  // a sub-category lists its styles (those with templates)
  const tree = picker.locator('[data-style-categories]')
  await tree.getByRole('button', { name: 'Printmaking', exact: true }).click()
  const subs = tree.locator('.ml-6 button')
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
  await card.hover()
  const zoom = card.locator('[data-zoom="scene"]')
  await expect(zoom).toBeVisible()
  await zoom.click()
  const box = gallery.locator('[data-style-lightbox]')
  await expect(box).toBeVisible()
  const name = await card.getByRole('button').first().getAttribute('aria-label')
  await expect(box.getByRole('heading')).toHaveText(name!)
  const img = box.locator('img')
  await expect(img).toHaveAttribute('src', /woodcut--scene/)
  await expect(img).not.toHaveAttribute('src', /thumb/)
  // the whole picture, 3:2, never cropped
  await expect(img).toHaveCSS('object-fit', 'contain')
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1200)
  const size = await img.boundingBox()
  expect(Math.abs(size!.width / size!.height - 1.5)).toBeLessThan(0.02)
  await box.getByRole('button', { name: 'Next picture' }).click()
  await expect(img).not.toHaveAttribute('src', /woodcut--scene/)
  await page.keyboard.press('ArrowLeft')
  await expect(img).toHaveAttribute('src', /woodcut--scene/)
  // Escape closes the lightbox only
  await page.keyboard.press('Escape')
  await expect(box).toHaveCount(0)
  await expect(picker).toBeVisible()
  // a click outside closes it too, and Choose this style picks the style
  await zoom.focus()
  await page.keyboard.press('Enter')
  await expect(box).toBeVisible()
  // on the scrim beside the dialog
  const dialog = (await box.boundingBox())!
  await page.mouse.click(dialog.x - 8, dialog.y + dialog.height / 2)
  await expect(box).toHaveCount(0)
  await expect(picker).toBeVisible()
  await card.hover()
  await zoom.click()
  await box.getByRole('button', { name: 'Choose this style' }).click()
  await expect(picker).toHaveCount(0)
  await expect(gallery.locator('[data-filter-chip="style"]')).toContainText(name!)
})

test('Copy prompt copies Markdown from a style card and its lightbox', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Clipboard permissions are granted in Chromium')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const prompts: string[] = []
  page.on('request', (request) => {
    if (/\/prompt\/[^/]+\/\d+\.json/.test(request.url())) prompts.push(request.url())
  })
  const { gallery, picker } = await galleryPicker(page)
  await picker.getByRole('searchbox', { name: 'Search styles' }).fill('woodcut')
  const card = picker.locator('[data-style-card="woodcut"]')
  await expect(card).toBeVisible()
  expect(prompts).toEqual([])
  const copy = card.getByRole('button', { name: 'Copy prompt', exact: true })
  const cardBox = (await card.boundingBox())!
  const copyBox = (await copy.boundingBox())!
  expect(copyBox.y + copyBox.height).toBeLessThanOrEqual(cardBox.y + cardBox.height)
  await copy.click()
  await expect(gallery.getByRole('status')).toHaveText('Copied — paste it anywhere')
  const text = await page.evaluate(() => navigator.clipboard.readText())
  expect(text).toContain('# Linocut and woodcut')
  expect(text).toContain('## Palette')
  expect(text).toContain('{subject}')
  expect(text).not.toContain('For Chinese')
  expect(prompts.some((url) => /\/prompt\/en\//.test(url))).toBe(true)
  await expect(picker).toBeVisible()
  await expect(gallery.locator('[data-filter-chip="style"]')).toHaveCount(0)
  await page.evaluate(() => navigator.clipboard.writeText(''))
  await card.hover()
  await card.locator('[data-zoom="scene"]').click()
  const lightbox = gallery.locator('[data-style-lightbox]')
  await lightbox.getByRole('button', { name: 'Copy prompt', exact: true }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(text)
  await expect(lightbox).toBeVisible()
})

test("a style's description shows in the interface language", async ({ page }) => {
  // the French interface (docs/spec/stylepick.md 7.2, editors.md Style picker › Description)
  const fr = JSON.parse(
    readFileSync(join(repoRoot, 'packages/stylepick/data/descriptions/fr.json'), 'utf8'),
  ) as Record<string, string>
  const buckets: string[] = []
  page.on('request', (request) => {
    if (/\/describe\//.test(request.url())) buckets.push(request.url())
  })
  await page.evaluate(() => localStorage.setItem('gladoffice-lang', 'fr'))
  await page.reload()
  await page
    .getByRole('link', { name: /^Voir tous les / })
    .first()
    .click()
  const gallery = page.getByRole('dialog', { name: 'Bibliothèque de modèles' })
  await gallery.getByRole('button', { name: 'Style', exact: true }).click()
  const picker = gallery.locator('[data-style-picker]')
  await picker.locator('input[type="search"]').fill('woodcut')
  const card = picker.locator('[data-style-card="woodcut"]')
  await expect(card).toBeVisible({ timeout: 20_000 })
  await card.hover()
  const bar = picker.locator('[data-style-description="woodcut"]')
  await expect(bar).toContainText(fr.woodcut!, { timeout: 15_000 })
  expect(buckets.length).toBeGreaterThan(0)
  expect(buckets.every((url) => /\/describe\/fr\//.test(url))).toBe(true)
  // the lightbox shows it too
  await card.locator('[data-zoom]').first().click()
  await expect(gallery.locator('[data-lightbox-description]')).toHaveText(fr.woodcut!)
})
