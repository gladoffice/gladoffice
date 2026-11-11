// SPDX-License-Identifier: Apache-2.0
// The Archive viewer (docs/spec/viewers.md, Archive): a dropped zip lists its entries and a
// text entry opens in Code & Text as an unsaved copy.
import { strToU8, zipSync } from 'fflate'
import { expect, test } from '@playwright/test'
import { dropFile, editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test("a zip's text entry opens in Code & Text from the Archive viewer", async ({ page }) => {
  await page.goto('/')
  const zip = zipSync({
    'notes/hello.txt': strToU8('Hello from the archive'),
    'readme.md': strToU8('# Read me'),
  })
  await dropFile(page, 'pack.zip', Buffer.from(zip), 'application/zip')
  const viewer = page.locator(
    '.editor-panel:not([hidden]) .editor-page[data-editor-kind="archive"]',
  )
  await expect(viewer).toBeVisible()
  const entry = viewer.locator('[role="treeitem"][data-path="notes/hello.txt"]')
  await expect(entry).toBeVisible()
  await entry.dblclick()
  const code = await editor(page, 'code')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('hello.txt')
  await expect(code.getByText('Hello from the archive')).toBeVisible()
})
