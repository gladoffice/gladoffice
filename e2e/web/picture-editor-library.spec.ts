// SPDX-License-Identifier: Apache-2.0
// The picture library in the Picture tab (docs/spec/picture-editor.md, Picture library): the
// library browser finds a picture by a query and a kind, and Insert from picture library
// places it as a new layer, active, with the Move tool chosen, as one undo step.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('a library picture is found by a query and a kind and inserted as a layer', async ({ page }) => {
  await page.goto('/#/new/picture')
  const root = await editor(page, 'picture')
  await root.locator('[data-pe-image-menu]').click()
  await root.locator('[data-pe-command-libraryInsert]').click()
  const browser = root.locator('[data-pe-library]')
  const items = browser.locator('[data-pe-library-item]')
  // without a query: 60 pictures in a fixed order
  await expect(items).toHaveCount(60)
  await browser.locator('[data-pe-library-kind]').selectOption('texture')
  await browser.locator('[data-pe-library-search]').fill('paper')
  await expect(browser.locator('[data-pe-library-query="paper"]')).toBeVisible()
  await expect(items.first()).toBeVisible()
  await expect(browser.locator('[data-pe-library-item]:not([data-pe-library-item-kind="texture"])')).toHaveCount(0)
  const first = items.first()
  const title = (await first.getAttribute('aria-label'))!
  expect(title.length).toBeGreaterThan(0)
  await first.click()
  await expect(browser).toHaveCount(0)
  const layers = root.locator('[data-pe-layer]')
  await expect(layers).toHaveCount(2)
  await expect(root.locator('[data-pe-layer].pe-active')).toContainText(title)
  await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute('data-pe-tool', 'move')
  // one undo step
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(layers).toHaveCount(1)
})
