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
