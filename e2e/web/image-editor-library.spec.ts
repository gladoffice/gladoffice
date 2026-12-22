// SPDX-License-Identifier: Apache-2.0
// The image library in the Image tab (docs/spec/image-editor.md, Image library): the
// library browser finds a picture by a query and a kind, and Insert from image library
// places it as a new layer, active, with the Move tool chosen, as one undo step.
import { expect, test, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'
import { browserWritesWebp } from './helpers/webp'

/** the tab's name for a library picture: a .webp saves as PNG beside it where WebP cannot be written */
const tabName = async (page: Page, file: string) =>
  (await browserWritesWebp(page)) ? file : file.replace(/\.webp$/i, '.png')

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('a library picture is found by a query and a kind and inserted as a layer', async ({
  page,
}) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  await root.locator('[data-pe-image-menu]').click()
  await root.locator('[data-pe-command-libraryInsert]').click()
  // the shell's image library, its mode on Insert into this tab (libraries.md, 3)
  const browser = page.locator('#library-dialog')
  await expect(browser.locator('[data-library-mode] [role="combobox"]')).not.toHaveAttribute(
    'value',
    '',
  )
  const items = browser.locator('[data-pe-library-item]')
  // without a query: 60 pictures in a fixed order
  await expect(items).toHaveCount(60)
  await browser.locator('[data-pe-library-kind] [role="combobox"]').click()
  await browser.locator('[data-pe-library-kind] [role="option"][data-value="texture"]').click()
  await browser.locator('[data-pe-library-search]').fill('paper')
  await expect(browser.locator('[data-pe-library-query="paper"]')).toBeVisible()
  await expect(items.first()).toBeVisible()
  await expect(
    browser.locator('[data-pe-library-item]:not([data-pe-library-item-kind="texture"])'),
  ).toHaveCount(0)
  const first = items.first()
  const title = (await first.getAttribute('aria-label'))!
  expect(title.length).toBeGreaterThan(0)
  await first.click()
  await expect(browser).toHaveCount(0)
  // a layer of this image, no new tab
  await expect(page.locator('.tab')).toHaveCount(1)
  const layers = root.locator('[data-pe-layer]')
  await expect(layers).toHaveCount(2)
  await expect(root.locator('[data-pe-layer].pe-active')).toContainText(title)
  await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute(
    'data-pe-tool',
    'move',
  )
  // one undo step
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(layers).toHaveCount(1)
})

// Home's Image card count (docs/spec/libraries.md, 2): the shell's image library at
// `#/image-lib`; a picture chosen from Home opens as a new Image tab named after it
test("Home's image count opens the image library", async ({ page }) => {
  await page.goto('/#/home')
  const count = page.locator('.create-slot:has(.create-card.image) a.card-templates')
  await expect(count).toHaveText(/^[\d,]+ images$/)
  await expect(count).toHaveAttribute('href', '#/image-lib')
  await count.click()
  const browser = page.locator('#library-dialog')
  await expect(browser).toHaveAttribute('data-library', 'pictures')
  await expect(browser).toHaveAttribute('aria-label', 'Image library')
  const items = browser.locator('[data-pe-library-item]')
  await expect(items).toHaveCount(60)
  const name = (await items.first().getAttribute('data-pe-library-item'))!
  await items.first().click()
  await expect(browser).toHaveCount(0)
  // one Image tab, the chosen picture, named after it
  const tabs = page.locator('.tab.image')
  await expect(tabs).toHaveCount(1)
  await expect(tabs.locator('.tab-title')).toHaveText(await tabName(page, name))
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="image"]')
  await expect(root.locator('[data-pe-start]')).toHaveCount(0)
  await expect(root.locator('[data-pe-layer]')).toHaveCount(1)
})

// the start card's Image library (image-editor.md, Start card): New file for this blank tab,
// whose place the picture takes; no second tab is left behind
test("the start card's Image library replaces the blank tab with the picture", async ({ page }) => {
  await page.goto('/#/new/image')
  // the card itself: the `editor` helper would press Start drawing and take it away
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="image"]')
  const library = root.locator('[data-pe-start] [data-pe-start-library]')
  await expect(library).toBeVisible({ timeout: 30_000 })
  await expect(library).toHaveAttribute('href', /^#\/image-lib\?new=/)
  await library.click()
  const browser = page.locator('#library-dialog')
  await expect(page).toHaveURL(/#\/image-lib\?new=/)
  await expect(browser.locator('[data-library-mode] [role="combobox"]')).toHaveAttribute(
    'value',
    '',
  )
  const first = browser.locator('[data-pe-library-item]').first()
  const name = (await first.getAttribute('data-pe-library-item'))!
  await first.click()
  await expect(browser).toHaveCount(0)
  const tabs = page.locator('.tab')
  await expect(tabs).toHaveCount(1)
  await expect(tabs.locator('.tab-title')).toHaveText(await tabName(page, name))
  const picture = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="image"]')
  await expect(picture.locator('[data-pe-start]')).toHaveCount(0)
  await expect(picture.locator('[data-pe-layer]')).toHaveCount(1)
})
