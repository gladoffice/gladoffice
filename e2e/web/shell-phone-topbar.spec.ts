// SPDX-License-Identifier: Apache-2.0
// The app's top bar on phones (docs/spec/shell.md, Header › Narrow bar and Phones with
// documents open).
import { expect, test, type Page } from '@playwright/test'
import { dropFile, editor } from './helpers'
import { clickReachable, expectReachable, startMobile } from './mobile-reachability-helpers'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, actionTimeout: 10_000 })

const coarse = (page: Page) => page.evaluate(() => matchMedia('(pointer: coarse)').matches)
const box = async (page: Page, selector: string) =>
  (await page.locator(selector).first().boundingBox())!

test('on a phone with a document open the active tab and its close button fit beside the bar controls', async ({
  page,
}) => {
  await startMobile(page, 'en')
  await dropFile(
    page,
    `Phone-${'long-filename-'.repeat(8)}.txt`,
    Buffer.from('Phone text'),
    'text/plain',
  )
  await editor(page, 'code')
  for (const width of [390, 320]) {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await page.setViewportSize({ width, height: 844 })
      const label = `${width} ${colorScheme}`
      // the logo shows its mark only; the bar's icons are in the Menu
      expect((await box(page, '.brand')).width, label).toBeLessThanOrEqual(40)
      await expect(page.locator('header #github-link'), label).toBeHidden()
      await expect(page.locator('header #bar-menu-button'), label).toBeVisible()
      const strip = await box(page, '.tab-strip')
      const tab = await box(page, '.tab[aria-selected="true"]')
      const close = await box(page, '.tab[aria-selected="true"] .tab-close')
      // the active tab, close button included, lies wholly inside the strip
      expect(tab.x, label).toBeGreaterThanOrEqual(strip.x - 0.5)
      expect(tab.x + tab.width, label).toBeLessThanOrEqual(strip.x + strip.width + 0.5)
      expect(close.x + close.width, label).toBeLessThanOrEqual(tab.x + tab.width + 0.5)
      await expectReachable(page.locator('.tab[aria-selected="true"] .tab-close'))
      // its title is truncated, not gone
      const title = page.locator('.tab[aria-selected="true"] .tab-title')
      expect((await title.boundingBox())!.width, label).toBeGreaterThan(10)
      expect(await title.evaluate((el) => el.scrollWidth > el.clientWidth), label).toBe(true)
      // every remaining control is in the window, after the strip
      for (const control of await page
        .locator('.shell-tools > :is(.icon-button, details):visible')
        .all()) {
        const rect = (await control.boundingBox())!
        expect(rect.x, label).toBeGreaterThanOrEqual(strip.x + strip.width - 0.5)
        expect(rect.x + rect.width, label).toBeLessThanOrEqual(width + 0.5)
        if (await coarse(page)) expect(Math.round(rect.width), label).toBeGreaterThanOrEqual(32)
      }
      if (await coarse(page)) {
        expect(Math.round(close.width), label).toBeGreaterThanOrEqual(44)
        expect(Math.round(close.height), label).toBeGreaterThanOrEqual(44)
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth), label).toBe(width)
    }
  }
  await clickReachable(page.locator('.tab[aria-selected="true"] .tab-close'))
  await expect(page.locator('.tab')).toHaveCount(0)
  await expect(page.locator('header #bar-menu-button')).toBeVisible()
})

test('on a phone the active tab shows its name beside another tab', async ({ page }) => {
  await startMobile(page, 'en')
  for (const name of ['Household budget', 'Holiday packing list']) {
    await dropFile(page, `${name}.txt`, Buffer.from(name), 'text/plain')
    await editor(page, 'code')
  }
  await expect(page.locator('.tab')).toHaveCount(2)
  const active = '.tab[aria-selected="true"]'
  await expect(page.locator(active)).toContainText('Holiday')
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expect
      .poll(async () => {
        const [strip, tab] = [await box(page, '.tab-strip'), await box(page, active)]
        return tab.x >= strip.x - 0.5 && tab.x + tab.width <= strip.x + strip.width + 0.5
      }, `${width}`)
      .toBe(true)
    // at 390 px a word or so; the narrowest strip has its 120 px only
    const title = await box(page, `${active} .tab-title`)
    expect(title.width, `${width}`).toBeGreaterThan(width === 390 ? 40 : 10)
  }
})

for (const lang of ['en', 'ar'] as const)
  test(`on a phone a tap on the middle of a tab behind brings it to the front, and one on its × closes it (${lang})`, async ({
    page,
  }) => {
    await startMobile(page, lang)
    for (const name of ['a', 'b']) {
      await dropFile(page, `${name}.txt`, Buffer.from(name), 'text/plain')
      await editor(page, 'code')
    }
    const first = page.locator('.tab', { hasText: 'a.txt' })
    await expect(first).toHaveAttribute('aria-selected', 'false')
    await first.tap()
    await expect(first).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('.tab')).toHaveCount(2)
    const second = page.locator('.tab', { hasText: 'b.txt' })
    await expect(second).toHaveAttribute('aria-selected', 'false')
    await second.locator('.tab-close').tap()
    await expect(second).toHaveCount(0)
    await expect(first).toHaveAttribute('aria-selected', 'true')
  })

test('on a phone with four documents open the tabs scroll and the "+" and Menu stay in the window', async ({
  page,
}) => {
  // docs/spec/shell.md, Header › New tab and Phones with documents open
  await startMobile(page, 'en')
  for (let i = 1; i <= 4; i++) {
    await dropFile(page, `Phone tab ${i}.txt`, Buffer.from(`tab ${i}`), 'text/plain')
    await editor(page, 'code')
  }
  await expect(page.locator('.tab')).toHaveCount(4)
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    const label = `${width}`
    const strip = page.locator('.tab-strip')
    expect(await strip.evaluate((el) => el.scrollWidth > el.clientWidth), label).toBe(true)
    for (const selector of ['#bar-open-button', 'header #bar-menu-button']) {
      await expect(page.locator(selector), `${label} ${selector}`).toBeVisible()
      const rect = await box(page, selector)
      expect(rect.x, `${label} ${selector}`).toBeGreaterThanOrEqual(0)
      expect(rect.x + rect.width, `${label} ${selector}`).toBeLessThanOrEqual(width + 0.5)
    }
    // the "+" follows the strip, the Menu comes after it
    const plus = await box(page, '#bar-open-button')
    const stripBox = await box(page, '.tab-strip')
    expect(plus.x, label).toBeGreaterThanOrEqual(stripBox.x + stripBox.width - 0.5)
    expect((await box(page, 'header #bar-menu-button')).x, label).toBeGreaterThanOrEqual(
      plus.x + plus.width - 0.5,
    )
    expect(await page.evaluate(() => document.documentElement.scrollWidth), label).toBe(width)
  }
})

test('narrowing the window to a phone keeps the active tab and its close button in view', async ({
  page,
}) => {
  // docs/spec/shell.md, Tabs › The active tab stays in view
  await startMobile(page, 'en')
  await page.setViewportSize({ width: 1280, height: 844 })
  for (let i = 1; i <= 4; i++) {
    await dropFile(page, `N${i}.txt`, Buffer.from(`n ${i}`), 'text/plain')
    await editor(page, 'code')
  }
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('N4')
  await page.setViewportSize({ width: 320, height: 844 })
  const inView = async () => {
    const strip = await box(page, '.tab-strip')
    // the whole tab, its leading edge and its close button
    const tab = await box(page, '.tab[aria-selected="true"]')
    return tab.x >= strip.x - 0.5 && tab.x + tab.width <= strip.x + strip.width + 0.5
  }
  await expect.poll(inView).toBe(true)
})

test('a tab renamed while the window narrows keeps a usable field in view', async ({ page }) => {
  // docs/spec/shell.md, Header › Tabs › Names and The active tab stays in view
  await startMobile(page, 'en')
  await page.setViewportSize({ width: 1280, height: 844 })
  for (let i = 1; i <= 4; i++) {
    await dropFile(page, `R${i}.txt`, Buffer.from(`r ${i}`), 'text/plain')
    await editor(page, 'code')
  }
  await page.locator('.tab[aria-selected="true"] .tab-title').dblclick()
  const field = page.locator('.tab-rename')
  await expect(field).toBeFocused()
  await page.setViewportSize({ width: 320, height: 844 })
  // as wide as a tab at least, and wholly in the strip: the other tabs scroll instead
  await expect
    .poll(async () => {
      const strip = await box(page, '.tab-strip')
      const rect = await box(page, '.tab-rename')
      return (
        rect.width >= 99.5 &&
        rect.x >= strip.x - 0.5 &&
        rect.x + rect.width <= strip.x + strip.width + 0.5
      )
    })
    .toBe(true)
  await expect(field).toBeFocused()
})

test("the app's Home keeps the wordmark on a phone until a document opens, its icons in the Menu", async ({
  page,
}) => {
  await startMobile(page, 'en')
  const icons = [
    '.language-menu',
    '#theme-button',
    '#ai-button',
    '.info-menu',
    '#download-button',
    '#settings-button',
    '#github-link',
  ]
  const menu = page.locator('header #bar-menu-button')
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    for (const icon of icons)
      await expect(page.locator(`header ${icon}`), `${width} ${icon}`).toBeHidden()
    await expect(menu, `${width}`).toBeVisible()
    const button = (await menu.boundingBox())!
    expect(button.x + button.width, `${width}`).toBeLessThanOrEqual(width)
    if (await coarse(page)) expect(Math.round(button.height), `${width}`).toBeGreaterThanOrEqual(44)
    expect((await box(page, '.brand')).width, `${width}`).toBeGreaterThan(80)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  // from 651 px the bar shows its icons and keeps the wordmark with a document open
  await dropFile(page, 'Wide.txt', Buffer.from('Wide text'), 'text/plain')
  await editor(page, 'code')
  await page.setViewportSize({ width: 651, height: 844 })
  await expect(menu).toBeHidden()
  await expect(page.locator('header #github-link')).toBeVisible()
  await expect(page.locator('header #download-button')).toBeVisible()
  expect((await box(page, '.brand')).width).toBeGreaterThan(80)
  await page.setViewportSize({ width: 639, height: 844 })
  await expect(page.locator('header #github-link')).toBeHidden()
  await expect(menu).toBeVisible()
  expect((await box(page, '.brand')).width).toBeLessThanOrEqual(40)
})
