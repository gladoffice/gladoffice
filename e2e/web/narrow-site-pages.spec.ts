// SPDX-License-Identifier: Apache-2.0
// docs/spec/quality.md, Narrow screens: run with the final all-browser E2E block.
import { expect, test, type Page } from '@playwright/test'

async function expectNoSidewaysScrolling(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  await expect
    .poll(() =>
      page.evaluate(() =>
        [
          ...document.querySelectorAll<HTMLElement>(
            'html, body, #home-panel, .template-gallery-body',
          ),
        ]
          .filter((element) => element.getClientRects().length)
          .filter((element) => element.scrollWidth > element.clientWidth)
          .map(
            (element) =>
              `${element.tagName}#${element.id}.${element.className}: ${element.scrollWidth} > ${element.clientWidth}`,
          ),
      ),
    )
    .toEqual([])
}

for (const width of [320, 280]) {
  test.describe(`${width} px site pages`, () => {
    test.use({
      viewport: { width, height: 640 },
      hasTouch: true,
      contextOptions: { reducedMotion: 'reduce' },
    })

    test(`Home and the template library have no sideways scrolling at ${width} px`, async ({
      page,
    }) => {
      await page.goto('/')
      const home = page.locator('#home-panel')
      await expect(home.locator('.create-card').first()).toBeVisible()
      await expect(home.locator('[data-strip-row]').first()).toBeVisible()
      await expectNoSidewaysScrolling(page)
      await home.locator('.site-footer').scrollIntoViewIfNeeded()
      await expectNoSidewaysScrolling(page)

      // Open the real library from Home, then search and see the matching cards.
      const search = home.locator('#template-search')
      await search.fill('poster')
      await search.press('Enter')
      const library = page.getByRole('dialog', { name: 'Template library', exact: true })
      await expect(library).toBeVisible()
      await expect(library.getByTestId('template-card').first()).toBeVisible()
      await expect(library.getByPlaceholder('Search by name, tag or style')).toHaveValue('poster')
      await expectNoSidewaysScrolling(page)
      await library.getByRole('button', { name: 'Close', exact: true }).click()
      await expect(library).not.toBeVisible()
      await expectNoSidewaysScrolling(page)
    })

    test(`site pages have no sideways scrolling at ${width} px`, async ({ page }) => {
      for (const prefix of ['', '/ar']) {
        for (const name of ['about', 'privacy', 'licenses', 'connector', '404']) {
          await page.goto(`${prefix}/${name}`)
          await expect(page.locator('main h1')).toBeVisible()
          await expectNoSidewaysScrolling(page)
          await page.locator('body > .site-footer').scrollIntoViewIfNeeded()
          await expectNoSidewaysScrolling(page)
        }
      }
    })
  })
}
