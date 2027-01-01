// SPDX-License-Identifier: Apache-2.0
// New links (docs/spec/shell.md, New links): /new/<type> opens a new, unsaved document.
import { expect, test, type Page } from '@playwright/test'
import {
  editor,
  fallbackFileApis,
  feature3d,
  featureSvg,
  featureVideo,
  saveDownload,
} from './helpers'
import { listHomeCards } from '../../apps/web/src/home-layout'

/** Home's create cards in this build (architecture.md, Feature switches) */
const cardCount = listHomeCards(feature3d, featureSvg, featureVideo).length

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** the app replaced the new link's address with the new tab's own route */
const tabRoute = (page: Page) => expect(page).toHaveURL(/\/#\/[0-9a-f]{8}-[0-9a-f-]{27}$/)

test('/new/doc opens a new document', async ({ page }) => {
  await page.goto('/new/doc')
  await editor(page, 'docs')
  await expect(page.locator('.tab.docs[aria-selected="true"]')).toHaveCount(1)
  await expect(page.locator('.tab')).toHaveCount(1)
  await tabRoute(page)
  // Back returns to Home and does not make another document
  await page.goBack()
  await expect(page).toHaveURL(/\/#\/home$/)
  await expect(page.locator('.tab')).toHaveCount(1)
})

test('/new/xlsx saves as .xlsx', async ({ page }, testInfo) => {
  await page.goto('/new/XLSX')
  await editor(page, 'sheets')
  const saved = await saveDownload(page, testInfo, 'book.xlsx')
  expect(saved.download.suggestedFilename()).toBe('Untitled spreadsheet.xlsx')
})

test('/new/pptx saves as .pptx', async ({ page }, testInfo) => {
  await page.goto('/new/pptx')
  await editor(page, 'slides')
  await expect(page.locator('.tab.slides[aria-selected="true"]')).toHaveCount(1)
  const saved = await saveDownload(page, testInfo, 'deck.pptx')
  expect(saved.download.suggestedFilename()).toBe('Untitled presentation.pptx')
  expect(saved.bytes.subarray(0, 2).toString()).toBe('PK')
})

test('/new/md saves as .md', async ({ page }) => {
  await page.goto('/new/md')
  const code = await editor(page, 'code')
  // Code & Text has an iframe of its own (the Markdown preview): use its menu directly
  const download = page.waitForEvent('download')
  await code.locator('.gladoffice-file-menu-trigger').click()
  await code.getByRole('menuitem', { name: /^Save As…/ }).click()
  expect((await download).suggestedFilename()).toBe('Untitled text.md')
})

test('/new/music opens a new song', async ({ page }) => {
  await page.goto('/new/music')
  await editor(page, 'music')
  await expect(page.locator('.tab.music[aria-selected="true"]')).toHaveCount(1)
  await tabRoute(page)
})

test('a new link typed in the address bar opens a document in the open app', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => (location.hash = '#/new/song'))
  await editor(page, 'music')
  await tabRoute(page)
})

test('an unknown /new type opens Home', async ({ page }) => {
  await page.goto('/new/nothing')
  await expect(page.locator('.create-card')).toHaveCount(cardCount)
  await expect(page).toHaveURL(/\/#\/home$/)
  await expect(page.locator('.tab')).toHaveCount(0)
  // html is no alias
  await page.goto('/new/html')
  await expect(page.locator('.create-card')).toHaveCount(cardCount)
  await expect(page.locator('.tab')).toHaveCount(0)
})

test("a viewer's new link without a click opens the Other viewers/editors page", async ({
  page,
}) => {
  // a link typed or opened from elsewhere carries no click or key, so no file picker may open
  // (viewers.md, The viewer frame); Playwright's own input can leave the page activated, so
  // the page is told it is not
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'userActivation', {
      value: { isActive: false, hasBeenActive: false },
      configurable: true,
    }),
  )
  await page.goto('/new/paged')
  await expect(page.locator('.viewers-page')).toBeVisible()
  await expect(page).toHaveURL(/\/#\/viewers$/)
  await expect(page.locator('.tab')).toHaveCount(0)
  // the viewer's button there asks for a file of its formats
  const chooser = page.waitForEvent('filechooser')
  await page.locator('.viewer-choice.paged').click()
  expect(await (await chooser).element().getAttribute('accept')).toContain('.djvu')
})

test('/new opens Home', async ({ page }) => {
  await page.goto('/new')
  await expect(page.locator('.create-card')).toHaveCount(cardCount)
  await expect(page.locator('.tab')).toHaveCount(0)
})
