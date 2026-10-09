// SPDX-License-Identifier: Apache-2.0
// Layout rules that must hold in every language, on a desktop and on a phone:
// nothing scrolls sideways, no card text is cut off, the header fits, and
// right-to-left languages mirror the page. Rules, not screenshots, so they hold
// on every platform's fonts.
import { expect, test, type Page } from '@playwright/test'
import { LANGS, htmlDir } from '../../packages/i18n/src/index'
import { fallbackFileApis } from './helpers'

const viewports = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
] as const

async function problems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = []
    const root = document.scrollingElement!
    if (root.scrollWidth > window.innerWidth + 1)
      found.push(`page scrolls sideways: ${root.scrollWidth} > ${window.innerWidth}`)
    // card text wraps; a single word too long for its card shows as overflow
    for (const el of document.querySelectorAll<HTMLElement>(
      '.create-card .card-title, .create-card .card-description, .create-card .card-action, .section-heading h2',
    )) {
      if (el.scrollWidth > el.clientWidth + 1)
        found.push(`cut off: "${el.textContent?.trim()}" (${el.scrollWidth} > ${el.clientWidth})`)
    }
    for (const el of document.querySelectorAll<HTMLElement>('header button, header a')) {
      const box = el.getBoundingClientRect()
      if (box.width && (box.left < -1 || box.right > window.innerWidth + 1))
        found.push(
          `header control outside the window: ${el.getAttribute('aria-label') ?? el.textContent}`,
        )
    }
    return found
  })
}

for (const viewport of viewports) {
  test.describe(`${viewport.name} layout`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } })

    for (const lang of LANGS) {
      test(`Home fits in ${lang}`, async ({ page }) => {
        await fallbackFileApis(page)
        await page.addInitScript((value) => localStorage.setItem('gladoffice-lang', value), lang)
        await page.goto('/')
        await expect(page.locator('.create-card')).toHaveCount(7)
        await expect(page.locator('html')).toHaveAttribute('dir', htmlDir(lang))
        await page.evaluate(() => document.fonts.ready)
        expect(await problems(page)).toEqual([])
      })
    }
  })
}

// The longest translations, where editor chrome is most likely to run out of room.
const longest = ['de', 'ru', 'fr', 'pl', 'nl', 'vi'] as const

test.describe('editor chrome in long languages', () => {
  for (const lang of longest) {
    test(`Sheets ribbon and Code & Text toolbar fit in ${lang}`, async ({ page }) => {
      await fallbackFileApis(page)
      await page.addInitScript((value) => localStorage.setItem('gladoffice-lang', value), lang)
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.goto('/')
      await page.locator('.create-card.sheets').click()
      const sheets = page.frameLocator('iframe[data-editor-kind="sheets"]').last()
      await expect(sheets.locator('.gladoffice-file-menu-trigger')).toBeVisible({ timeout: 30_000 })
      // ribbon tabs, not the quick-access buttons; pressing the open tab would fold the ribbon
      for (const tab of await sheets.locator('.ribbon-tabs > button:not(.qa-btn)').all()) {
        if (!(await tab.evaluate((el) => el.classList.contains('active')))) await tab.click()
        // groups fold a moment after the tab opens
        await expect
          .poll(() => sheets.locator('.ribbon').evaluate((el) => el.scrollWidth - el.clientWidth), {
            message: (await tab.textContent()) ?? '',
          })
          .toBeLessThanOrEqual(1)
      }
      await page.locator('header .brand').click()
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 800 })
        await page.locator('.create-card.code').click()
        const toolbar = page.locator('.editor-panel:not([hidden]) .code-toolbar')
        await expect(toolbar).toBeVisible()
        const overflow = await toolbar.evaluate((el) =>
          [...el.querySelectorAll<HTMLElement>('button, select')]
            .filter((c) => c.getBoundingClientRect().right > el.getBoundingClientRect().right + 1)
            .map((c) => c.textContent?.trim()),
        )
        expect(overflow, `${width}px`).toEqual([])
        await page.locator('header .brand').click()
      }
    })
  }
})
