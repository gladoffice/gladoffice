// SPDX-License-Identifier: Apache-2.0
// Layout rules that must hold in every language, on a desktop and on a phone:
// nothing scrolls sideways, no card text is cut off, the header fits, and
// right-to-left languages mirror the page. Rules, not screenshots, so they hold
// on every platform's fonts.
import { expect, test, type Page } from '@playwright/test'
import { LANGS, htmlDir } from '../../packages/i18n/src/index'
import { listHomeCards } from '../../apps/web/src/home-layout'
import { editor, fallbackFileApis, feature3d, featureSvg, featureVideo } from './helpers'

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
      '.create-card .card-title, .create-surface > .card-description, .section-heading h2',
    )) {
      if (el.scrollWidth > el.clientWidth + 1)
        found.push(`cut off: "${el.textContent?.trim()}" (${el.scrollWidth} > ${el.clientWidth})`)
    }
    // the format bubbles hang below their card, clear of every other card and the
    // template strip (docs/spec/shell.md, Format bubbles)
    const others = [...document.querySelectorAll<HTMLElement>('.create-card, .templates-section')]
    for (const bubble of document.querySelectorAll<HTMLElement>('.card-formats')) {
      const own = bubble.closest('.create-slot')!.querySelector('.create-card')
      const a = bubble.getBoundingClientRect()
      for (const other of others) {
        if (other === own) continue
        const b = other.getBoundingClientRect()
        if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
          found.push(`a format bubble overlaps ${other.className}: ${bubble.title}`)
      }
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
        await page.addInitScript(
          (value) => localStorage.setItem('gladoffice.ui.language', value),
          lang,
        )
        await page.goto('/')
        // the cards this build shows (docs/spec/architecture.md, Feature switches)
        await expect(page.locator('.create-card')).toHaveCount(
          listHomeCards(feature3d, featureSvg, featureVideo).length,
        )
        await expect(page.locator('html')).toHaveAttribute('dir', htmlDir(lang))
        await page.evaluate(() => document.fonts.ready)
        expect(await problems(page)).toEqual([])
      })
    }
  })
}

test.describe('Home on a desktop', () => {
  test('the create cards and template rows span the window on a wide screen', async ({ page }) => {
    await page.setViewportSize({ width: 2560, height: 1300 })
    await fallbackFileApis(page)
    await page.goto('/')
    await expect(page.locator('.templates-section [data-strip-row]')).toBeVisible()
    const box = async (selector: string) => (await page.locator(selector).first().boundingBox())!
    const panel = await box('.home-panel')
    const heading = await box('.home-heading')
    // the heading keeps to the centred column…
    expect(heading.width).toBeLessThanOrEqual(1372 + 1)
    // …while the cards and the whole template strip, its title row too, reach the gutter
    for (const selector of [
      '.create-grid',
      '.templates-section h2',
      '.templates-section [data-strip-row]',
    ]) {
      const row = await box(selector)
      expect(row.x, selector).toBeLessThan(heading.x - 300)
      expect(row.x + row.width, selector).toBeLessThanOrEqual(panel.x + panel.width + 1)
    }
    const seeAll = await box('.templates-section [data-see-all]')
    expect(seeAll.x + seeAll.width).toBeGreaterThan(heading.x + heading.width + 300)
    const cards = await page
      .locator('.create-card')
      .evaluateAll((all) => all.map((card) => Math.round(card.getBoundingClientRect().top)))
    // at most seven a row (shell.md, Balanced create rows): fourteen cards make 7 + 7, rows
    // that differ by at most one card, the fuller rows first, never a lonely card
    const rows = [...new Set(cards)].map((top) => cards.filter((value) => value === top).length)
    // the build's card count (feature switches): 13 make 7 + 6, 14 make 7 + 7
    const count = cards.length
    const lines = Math.ceil(count / 7)
    const balanced = Array.from(
      { length: lines },
      (_, i) => Math.floor(count / lines) + (i < count % lines ? 1 : 0),
    )
    expect(rows, `${count} cards in balanced rows of up to seven`).toEqual(balanced)
  })

  test('Templates show without scrolling on a laptop window', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 657 })
    await fallbackFileApis(page)
    await page.goto('/')
    const heading = page.locator('.templates-section h2')
    await expect(heading).toBeVisible()
    const top = (await heading.boundingBox())!
    expect(top.y + top.height).toBeLessThan(657)
  })

  // shell.md, Home › Compact create cards on short windows
  test('create cards are compact on a short desktop window and full on a tall one', async ({
    page,
  }) => {
    await fallbackFileApis(page)
    await page.goto('/')
    const card = page.locator('.create-card.docs')
    const description = page.locator('.create-surface:has(> .create-card.docs) > .card-description')
    const measure = async (width: number, height: number) => {
      await page.setViewportSize({ width, height })
      return {
        card: (await card.boundingBox())!.height,
        description: (await description.boundingBox())!.height,
      }
    }
    const tall = await measure(1366, 1000)
    const short = await measure(1366, 657)
    // two description lines on a tall window, exactly one on a short one
    expect(tall.description).toBeGreaterThan(10)
    expect(short.description).toBeGreaterThan(10)
    expect(short.description).toBeLessThan(tall.description - 10)
    await expect(description).toHaveText(/\S/)
    expect(short.card).toBeLessThan(tall.card - 20)
    // phone width: the same card at any height
    const phoneTall = await measure(390, 844)
    const phoneShort = await measure(390, 640)
    expect(phoneTall.description).toBeGreaterThan(10)
    expect(phoneShort).toEqual(phoneTall)
  })
})

test('the interface autospaces CJK and Latin; document content does not', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const autospace = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => getComputedStyle(el).getPropertyValue('text-autospace'))
  // browsers without the property report nothing; Chromium supports it
  test.skip((await autospace('html')) === '', 'text-autospace is not supported here')
  expect(await autospace('html')).toBe('normal')
  const code = await page.evaluate(() =>
    ['pre', 'code', 'kbd', 'samp'].map((tag) => {
      const element = document.body.appendChild(document.createElement(tag))
      const value = getComputedStyle(element).getPropertyValue('text-autospace')
      element.remove()
      return value
    }),
  )
  expect(new Set(code)).toEqual(new Set(['no-autospace']))
  await page.locator('.create-card.slides').click()
  const frame = page.frameLocator('iframe[data-editor-kind="slides"]').last()
  const slide = frame.locator('[data-artboard-page]:not([data-page-thumb] *)').first()
  await expect(slide).toBeVisible()
  expect(
    await slide.evaluate((el) => getComputedStyle(el).getPropertyValue('text-autospace')),
  ).toBe('no-autospace')
})

// The longest translations, where editor chrome is most likely to run out of room.
const longest = ['de', 'ru', 'fr', 'pl', 'nl', 'vi'] as const

test.describe('editor chrome in long languages', () => {
  for (const lang of longest) {
    test(`Sheets ribbon and Code & Text toolbar fit in ${lang}`, async ({ page }) => {
      await fallbackFileApis(page)
      await page.addInitScript(
        (value) => localStorage.setItem('gladoffice.ui.language', value),
        lang,
      )
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.goto('/')
      await page.locator('.create-card.sheets').click()
      const sheets = await editor(page, 'sheets')
      // ribbon tabs, not the quick-access buttons; pressing the open tab would fold the ribbon
      for (const tab of await sheets.locator('.ribbon-tab-list > button').all()) {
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
