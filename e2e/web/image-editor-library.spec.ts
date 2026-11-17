// SPDX-License-Identifier: Apache-2.0
// The picture library in the Picture tab (docs/spec/image-editor.md, Picture library): the
// library browser finds a picture by a query and a kind, and Insert from picture library
// places it as a new layer, active, with the Move tool chosen, as one undo step.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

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
  const browser = root.locator('[data-pe-library]')
  const items = browser.locator('[data-pe-library-item]')
  // without a query: 60 pictures in a fixed order
  await expect(items).toHaveCount(60)
  await browser.locator('[data-pe-library-kind] select').selectOption('texture')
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

// Home's Image card count (docs/spec/shell.md, Library count buttons; image-editor.md, Image
// library): a new Image tab with the browser open; the choice becomes that tab's image
test("Home's image count opens the Image editor with the image library", async ({ page }) => {
  await page.goto('/#/home')
  const count = page.locator('.create-slot:has(.create-card.image) a.card-templates')
  await expect(count).toHaveText(/^[\d,]+ images$/)
  await expect(count).toHaveAttribute('href', '#/new/image?library')
  await count.click()
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="image"]')
  const browser = root.locator('[data-pe-library]')
  await expect(browser).toBeVisible()
  await expect(browser).toHaveAttribute('aria-label', 'Open from image library')
  const items = browser.locator('[data-pe-library-item]')
  await expect(items).toHaveCount(60)
  const name = (await items.first().getAttribute('data-pe-library-item'))!
  await items.first().click()
  await expect(browser).toHaveCount(0)
  // one Image tab, now the chosen picture: named after it, unsaved, without the start card
  const tabs = page.locator('.tab.image')
  await expect(tabs).toHaveCount(1)
  await expect(tabs.locator('.tab-title')).toHaveText(name)
  await expect(tabs).toHaveClass(/is-dirty/)
  await expect(root.locator('[data-pe-start]')).toHaveCount(0)
  await expect(root.locator('[data-pe-layer]')).toHaveCount(1)
})
