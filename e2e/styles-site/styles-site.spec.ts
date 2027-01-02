// SPDX-License-Identifier: Apache-2.0
// The style site in a browser (docs/spec/styles-site.md, Acceptance). Our picture, font and
// thumbnail sites are other origins: guard.ts answers their requests empty and refuses any
// other site; the tests that read `outsideRequests` fail on a request to one.
import { expect, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { LANGS } from '../../packages/i18n/src/index'
import { allowClipboard, clipboardTestOptions } from '../web/helpers'
import { waitForLanguageMenu } from '../web/bar-menu-helpers'
import { copiedText, recordClipboardWrites } from '../web/helpers/clipboard'
import { gladDocument } from '../web/glad-file'
import { resolveStyle } from '../../packages/stylepick/src/engine/resolve'
import zhStyles from '../../apps/styles-site/src/i18n/zh'
import zhSite from '../../apps/web/site/zh'
import { brandText } from '../../apps/web/src/wordmark'
import { CATEGORY_ORDER } from '../../apps/styles-site/src/lib/template-groups'
import {
  occasionDates,
  type OccasionData,
} from '../../packages/templates/src/calendars/occasion-dates'
import { outsideRequests, test } from './guard'

const OCCASION_DATES = JSON.parse(
  readFileSync(
    join(__dirname, '../../packages/templates/occasions/calendars/occasion-dates-1901-2100.json'),
    'utf8',
  ),
) as OccasionData

/** the shared Select: its list opened and the row picked (the trigger carries the value) */
async function choose(trigger: Locator, value: string): Promise<void> {
  await trigger.click()
  await trigger.page().locator(`[role="option"][data-value="${value}"]`).click()
}

// Firefox reads the clipboard through its testing preference, not a permission
test.use(clipboardTestOptions)

test('search finds a style and opens its page', async ({ page }) => {
  const foreign = outsideRequests(page)
  // the header's search, on a style page (on Home the browser's own search takes its place)
  await page.goto('/styles/bauhaus')
  const box = page.getByRole('combobox', { name: 'Search styles' })
  await box.click()
  await box.fill('ukiyo')
  const hit = page.getByRole('option').first()
  await expect(hit).toContainText(/Ukiyo/i)
  await box.press('Enter')
  await expect(page).toHaveURL(/\/ukiyo-e$/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Ukiyo/i)
  // in another language, by its English name
  await page.goto('/fr/styles/bauhaus')
  await page.locator('header.shell-bar').getByRole('combobox').fill('woodcut')
  await expect(page.getByRole('option').first()).toBeVisible()
  expect(foreign).toEqual([])
})

test('what is typed before the search has loaded shows its results once it has', async ({
  page,
}) => {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(/\/Search[^/]*\.js$/, async (route) => {
    await held
    await route.fallback()
  })
  const asked = page.waitForRequest(/\/Search[^/]*\.js$/)
  // WebKit's load event waits for the held script
  await page.goto('/styles/bauhaus', { waitUntil: 'commit' })
  await asked
  await page.locator('header.shell-bar').getByRole('combobox').pressSequentially('ukiyo')
  release()
  await expect(page.getByRole('option').first()).toContainText(/Ukiyo/i)
})

test('a list closed with Esc stays closed when the synonyms arrive', async ({ page }) => {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  let script = () => {}
  const scriptHeld = new Promise<void>((resolve) => (script = resolve))
  await page.route(/\/Search[^/]*\.js$/, async (route) => {
    await scriptHeld
    await route.fallback()
  })
  await page.route(/\/synonyms-[^/]*\.json$/, async (route) => {
    await held
    await route.fallback()
  })
  await page.goto('/styles/bauhaus', { waitUntil: 'commit' })
  const field = page.locator('header.shell-bar').getByRole('combobox')
  await field.pressSequentially('ukiyo')
  script()
  await expect(page.getByRole('option').first()).toBeVisible()
  await field.press('Escape')
  await expect(field).toHaveAttribute('aria-expanded', 'false')
  const arrived = page.waitForResponse(/\/synonyms-[^/]*\.json$/)
  release()
  await (await arrived).finished()
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))))
  await expect(field).toHaveAttribute('aria-expanded', 'false')
})

test('a template card links to its preview and its Use link opens the template', async ({
  page,
}) => {
  const foreign = outsideRequests(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/styles/woodcut')
  const item = page.locator('.template-cards > li').first()
  const card = item.locator('a.template-link')
  const use = item.locator('a.template-use')
  const id = await use.getAttribute('data-template')
  // the app is on the same origin (docs/spec/styles-site.md, Addresses)
  await expect(card).toHaveAttribute('href', `/?lang=en#/templates/${id}`)
  await expect(card).toHaveAttribute('title', 'Preview this template in GladOffice')
  await expect(use).toHaveAttribute('href', `/new?template=${id}&lang=en`)
  await expect(use).toHaveAttribute('title', 'Use this template in GladOffice')
  await expect(use).toHaveText('Use')
  for (const link of [card, use]) {
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    await expect(link).toHaveCSS('cursor', 'pointer')
  }
  await expect(use).toHaveAccessibleName(/Use the template .+ \(opens in a new tab\)/)
  // siblings, never nested
  expect(await item.locator('a a').count()).toBe(0)
  // the whole card is the preview link: a click on the thumbnail or the category opens it
  await item.scrollIntoViewIfNeeded()
  const box = (await item.boundingBox())!
  const hit = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x!, y!)?.closest('a')?.className,
    [box.x + box.width / 2, box.y + box.height / 3],
  )
  expect(hit).toBe('template-link')
  const meta = (await item.locator('.template-category').boundingBox())!
  expect(
    await page.evaluate(
      ([x, y]) => document.elementFromPoint(x!, y!)?.closest('a')?.className,
      [meta.x + 2, meta.y + meta.height / 2],
    ),
  ).toBe('template-link')
  // and Use is above it
  const u = (await use.boundingBox())!
  expect(
    await page.evaluate(
      ([x, y]) => document.elementFromPoint(x!, y!)?.closest('a')?.className,
      [u.x + u.width / 2, u.y + u.height / 2],
    ),
  ).toBe('template-use')
  // Tab reaches the card, then its Use
  await card.focus()
  await page.keyboard.press('Tab')
  await expect(use).toBeFocused()
  // in another language
  await page.goto('/ja/styles/woodcut')
  const ja = page.locator('.template-cards > li').first()
  const jaId = await ja.locator('a.template-use').getAttribute('data-template')
  await expect(ja.locator('a.template-link')).toHaveAttribute(
    'href',
    `/?lang=ja#/templates/${jaId}`,
  )
  await expect(ja.locator('a.template-use')).toHaveAttribute(
    'href',
    `/new?template=${jaId}&lang=ja`,
  )
  expect(await page.locator('.template-use').count()).toBeGreaterThan(10)
  expect(foreign).toEqual([])
})

test('a style page reads without JavaScript and switches language', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto('/styles/bauhaus')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Bauhaus/)
  await expect(page.locator('.template-use').first()).toBeVisible()
  // the main site's language menu, a native disclosure of links
  await page.locator('details.language-menu summary').click()
  await waitForLanguageMenu(page)
  await page.locator('details.language-menu').getByRole('link', { name: '日本語' }).click()
  await expect(page).toHaveURL(/\/ja\/styles\/bauhaus$/)
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja')
  await context.close()
})

test("the theme toggle switches the style's light and dark colours", async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/styles/vaporwave')
  const ground = () =>
    page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--s-ground').trim(),
    )
  const light = await ground()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.locator('#theme-button').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const dark = await ground()
  expect(dark).not.toBe(light)
  // the choice is kept on the next page
  await page.goto('/styles/woodcut')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

test.describe('narrow site pages', () => {
  test.use({ hasTouch: true, contextOptions: { reducedMotion: 'reduce' } })
  for (const width of [320, 280]) {
    test(`pages have no sideways scrolling at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 640 })
      const expectFits = async (path: string) => {
        await page.evaluate(() => document.fonts.ready)
        const overflow = await page.evaluate(() =>
          [
            document.documentElement,
            document.body,
            ...document.querySelectorAll<HTMLElement>(
              '.browse-search, .browse-panel, .prompt-tools, .frame-bar',
            ),
          ]
            .filter((element) => element.getClientRects().length)
            .filter((element) => element.scrollWidth > element.clientWidth)
            .map(
              (element) => `${element.className}: ${element.scrollWidth} > ${element.clientWidth}`,
            ),
        )
        expect(overflow, path).toEqual([])
      }
      for (const path of [
        '/styles/',
        '/styles/calendar',
        '/styles/favourites',
        '/zh/styles/woodcut',
        '/styles/rubberhose',
        '/styles/bauhaus',
        '/styles/vaporwave',
        '/de/styles/ukiyo-e',
      ]) {
        await page.goto(path)
        await expect(page.locator('main')).toBeVisible()
        if (path === '/styles/calendar') {
          await expect(page.locator('.calendar-layout')).toBeVisible()
        } else if (await page.locator('.browse').count()) {
          await expect(page.locator('body')).toHaveClass(/browse-live/)
          await page.locator('.browse-toggle').click()
          await expect(page.locator('.browse-panel')).toBeVisible()
        }
        await expectFits(path)
        const prompt = page.locator('.prompt')
        if (await prompt.count()) {
          await prompt.scrollIntoViewIfNeeded()
          await expect(prompt.locator('.prompt-tools')).toBeVisible()
          await expectFits(path)
        }
        await page.locator('body > .site-footer').scrollIntoViewIfNeeded()
        await expectFits(path)
      }
    })
  }
})

test('long words never widen a page, in any language, from 390 to 1440 px', async ({ page }) => {
  // 21 page loads at six widths: WebKit takes about 2 min on a busy machine
  test.setTimeout(240_000)
  // gaussian-splat's narrow facts column (the screen composition) and prof-law's long
  // German labels overflowed once
  const paths = ['/styles/gaussian-splat', '/styles/prof-law', '/styles/bauhaus']
  for (const lang of ['', 'de/', 'fr/', 'es/', 'it/', 'pt/', 'ja/']) {
    for (const path of paths) {
      const url = `/${lang}${path.slice(1)}`
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto(url)
      for (const width of [390, 768, 900, 1024, 1200, 1440]) {
        await page.setViewportSize({ width, height: 900 })
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        )
        expect(overflow, `${url} at ${width} px`).toBeLessThanOrEqual(0)
      }
    }
  }
})

// --- Home's browser (Browsing the styles) ---------------------------------------------------

/** Home with its browser running */
async function browser(page: Page, path = '/styles/') {
  await page.goto(path)
  await expect(page.locator('body.browse-live')).toBeVisible()
}
const cards = (page: Page) => page.locator('.browse .style-card')
const total = async (page: Page) =>
  ((await (await page.request.get('/styles/browse-en.json')).json()) as unknown[]).length

test('a filter narrows the styles and Back restores them', async ({ page }) => {
  const foreign = outsideRequests(page)
  await browser(page)
  const all = await total(page)
  await expect(page.locator('.browse-count')).toHaveText(`${all.toLocaleString('en')} styles`)
  await expect(cards(page)).toHaveCount(48)
  // Home's bar has no search box: the browser's own is the one
  await expect(page.locator('header.shell-bar .search')).toHaveCount(0)
  // a family opens its page
  await page.locator('.browse .family-tab', { hasText: 'Painting' }).click()
  await expect(page).toHaveURL(/\/styles\/c\/painting$/)
  await expect(page.locator('body.browse-live')).toBeVisible()
  await expect(page.locator('.browse .family-tab', { hasText: 'Painting' })).toHaveAttribute(
    'aria-current',
    'true',
  )
  const painting = Number((await page.locator('.browse-count').textContent())!.match(/\d+/)![0])
  expect(painting).toBeLessThan(all)
  // the default order mixes the families: no family headings, the most templates first
  await expect(page.locator('.browse .family h2')).toHaveCount(0)
  // a sub-category opens its page, where another filter narrows it in place
  await page.locator('.browse-side .subs .sub-tab', { hasText: 'East Asian painting' }).click()
  await expect(page).toHaveURL(/\/styles\/c\/painting\/east-asian-painting$/)
  await expect(page.locator('.browse')).toBeVisible()
  const sub = await cards(page).count()
  expect(sub).toBeLessThan(painting)
  await choose(page.locator('[data-filter="complexity"]'), '1')
  await expect(page).toHaveURL(/\/c\/painting\/east-asian-painting\?complexity=1$/)
  expect(await cards(page).count()).toBeLessThanOrEqual(sub)
  // a mood axis narrows the family's page in place
  await browser(page, '/styles/c/painting')
  const before = await cards(page).count()
  await page.locator('[data-axis="luminance"] input').fill('2')
  await expect(page).toHaveURL(/mood=luminance:2/)
  expect(await cards(page).count()).toBeLessThan(before)
  // Back, Back: the filters come off in order
  await page.goBack()
  await expect(page).toHaveURL(/\/c\/painting$/)
  await expect(page.locator('[data-axis="luminance"] input')).toHaveValue('0')
  await expect(cards(page)).toHaveCount(before)
  // clearing goes back to Home
  await page.getByRole('button', { name: 'Clear filters' }).first().click()
  await expect(page).toHaveURL(/\/styles\/$/)
  await expect(cards(page)).toHaveCount(48)
  // every control has a pointer cursor
  for (const control of ['[data-filter="era"]', '.browse .family-tab', '[data-axis="era"] input'])
    await expect(page.locator(control).first()).toHaveCSS('cursor', 'pointer')
  expect(foreign).toEqual([])
})

test('the home search box finds styles by name', async ({ page }) => {
  await browser(page)
  const box = page.getByRole('searchbox', { name: 'Search styles' })
  await box.fill('ukiyo')
  await expect(page).toHaveURL(/\?q=ukiyo$/)
  await expect(cards(page).first()).toContainText(/Ukiyo/i)
  // with a filter that excludes it, nothing; the "no styles" message offers to clear
  await page.locator('.browse .family-tab', { hasText: 'Photography' }).click()
  await expect(page.locator('.browse-none')).toContainText('No styles found')
  await page.goBack()
  await expect(cards(page).first()).toContainText(/Ukiyo/i)
  // in French, by the English name; the header form's ?q= opens with the query
  await browser(page, '/fr/styles/?q=woodcut')
  await expect(page.getByRole('searchbox')).toHaveValue('woodcut')
  // the list is empty until the language's search index has loaded
  await expect.poll(() => cards(page).count()).toBeGreaterThan(0)
})

test('the pager moves through the pages', async ({ page }) => {
  await browser(page)
  const first = await cards(page).first().getAttribute('href')
  await page.locator('.browse .pager').getByRole('link', { name: 'Next page' }).click()
  await expect(page).toHaveURL(/\/page\/2$/)
  await expect(page.locator('.browse .pager [aria-current="page"]')).toHaveText('2')
  expect(await cards(page).first().getAttribute('href')).not.toBe(first)
  await page.goBack()
  await expect(page).toHaveURL(/\/$/)
  await expect(cards(page).first()).toHaveAttribute('href', first!)
  // a static page opened directly is the same page in the browser
  await browser(page, '/styles/page/3')
  await expect(page.locator('.browse .pager [aria-current="page"]')).toHaveText('3')
  // a family's page has its own static pages; a filtered list pages in the query
  await browser(page, '/styles/c/crafts-folk')
  await page.locator('.browse .pager').getByRole('link', { name: 'Page 2', exact: true }).click()
  await expect(page).toHaveURL(/\/c\/crafts-folk\/page\/2$/)
  await expect(cards(page)).toHaveCount(48)
  // changing a filter goes back to page 1
  await choose(page.locator('[data-filter="complexity"]'), '5')
  await expect(page).toHaveURL(/\/c\/crafts-folk\?complexity=5$/)
  // a filtered list changes in place: the keyboard goes on from the new page's first style
  await browser(page, '/styles/?complexity=3')
  await page.locator('.browse .pager').getByRole('link', { name: 'Next page' }).press('Enter')
  await expect(page).toHaveURL(/complexity=3&page=2$/)
  await expect(cards(page).first()).toBeFocused()
})

test('a shared address opens with its filters selected', async ({ page }) => {
  await browser(page, '/zh/styles/c/art-movements?era=1920s-1930s&complexity=4&mood=boldness:1')
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hans')
  await expect(page.locator('.browse .family-tab[aria-current="true"]')).toContainText('艺术流派')
  await expect(page.locator('[data-filter="era"]')).toHaveAttribute('value', '1920s-1930s')
  await expect(page.locator('[data-filter="complexity"]')).toHaveAttribute('value', '4')
  await expect(page.locator('[data-axis="boldness"] input')).toHaveValue('1')
  // the picker's own labels, in the page's language
  await expect(
    page.locator('.browse-field', { has: page.locator('[data-filter="era"]') }),
  ).toContainText('年代')
  expect(await cards(page).count()).toBeGreaterThan(0)
  // a stale value is dropped; an older family link in the query opens the family's page
  await browser(page, '/styles/page/2?family=painting&era=nope#f-painting')
  await expect(page).toHaveURL(/\/styles\/c\/painting$/)
  // on a phone the panel is open when the address holds filters
  await page.setViewportSize({ width: 360, height: 740 })
  await browser(page, '/styles/?use=business&complexity=2')
  await expect(page.locator('.browse-panel')).toBeVisible()
  await expect(page.locator('.browse-toggle')).toHaveAttribute('aria-expanded', 'true')
})

test('without JavaScript the static pages link every style', async ({ browser: b }) => {
  // it loads every page of the list in turn: most of the 60 s on a slow machine
  test.slow()
  const context = await b.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  const all = await total(page)
  const seen = new Set<string>()
  let path: string | null = '/zh/styles/'
  let pages = 0
  while (path) {
    await page.goto(path)
    pages++
    // the browser's layout with the static list, without its search and filters
    await expect(page.locator('.browse-search')).toBeHidden()
    await expect(page.locator('.browse-panel')).toBeHidden()
    await expect(page.locator('.browse-static .catalogue')).toBeVisible()
    for (const href of await page
      .locator('.browse-static .style-card')
      .evaluateAll((list) => list.map((a) => a.getAttribute('href'))))
      seen.add(href!)
    const next = page.locator('link[rel="next"]')
    path = (await next.count()) ? await next.getAttribute('href') : null
    if (path) path = new URL(path).pathname
  }
  expect(pages).toBe(Math.ceil(all / 48))
  expect(seen.size).toBe(all)
  expect([...seen].every((h) => h.startsWith('/zh/styles/'))).toBe(true)
  // the family tabs link their pages, as with JavaScript
  await page.goto('/styles/')
  const tab = page.locator('.families .family-tab', { hasText: 'Photography' })
  await expect(tab).toHaveAttribute('href', '/styles/c/photography')
  await context.close()
})

test('on a phone the filters fold behind a button', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await browser(page)
  const panel = page.locator('.browse-panel')
  await expect(panel).toBeHidden()
  const toggle = page.locator('.browse-toggle')
  await expect(toggle).toHaveCSS('cursor', 'pointer')
  await toggle.click()
  await expect(panel).toBeVisible()
  await choose(page.locator('[data-filter="use"]'), 'business')
  await expect(toggle).toContainText('1')
  for (const path of [
    '/styles/',
    '/styles/?use=business',
    '/styles/page/2',
    '/ja/styles/c/painting',
  ]) {
    await page.goto(path)
    await expect(page.locator('.browse')).toBeVisible()
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow, path).toBeLessThanOrEqual(0)
    const gutter = (await page.locator('.browse-search input').boundingBox())!.x
    expect(gutter, path).toBeGreaterThanOrEqual(16)
  }
})

test('the bar on a phone shows the whole logo, or below that its mark alone', async ({ page }) => {
  // the mark is as wide as the logo is tall; the wordmark ends at the picture's edge
  for (const [width, whole] of [
    [390, true],
    [360, true],
    [320, false],
  ] as const)
    for (const path of ['/styles/', '/styles/bauhaus']) {
      await page.setViewportSize({ width, height: 740 })
      await page.goto(path)
      const logo = (await page.locator('.shell-bar .gladoffice-logo').boundingBox())!
      const shown = (await page.locator('.shell-bar .brand-logo').boundingBox())!
      expect(shown.width, `${path} at ${width}`).toBeCloseTo(whole ? logo.width : logo.height, 0)
      const slash = (await page.locator('.shell-section-slash').boundingBox())!
      expect(slash.x, `${path} at ${width}`).toBeGreaterThanOrEqual(shown.x + shown.width)
    }
})

// --- style pages: facts, notes, prompt, similar styles -------------------------------------

test("a style page's facts link to Home with their filter", async ({ page }) => {
  await page.goto('/zh/styles/bauhaus')
  const facts = page.locator('.facts a.fact')
  const hrefs = await facts.evaluateAll((list) => list.map((a) => a.getAttribute('href')))
  expect(hrefs).toContain('/zh/styles/?era=1920s-1930s')
  for (const use of ['culture-arts', 'business', 'education'])
    expect(hrefs).toContain(`/zh/styles/?use=${use}`)
  expect(hrefs).toContain('/zh/styles/c/graphic-design')
  await expect(page.locator('.top-family a.top-sub')).toHaveAttribute(
    'href',
    '/zh/styles/c/graphic-design/modernist-graphic',
  )
  // a use opens Home with that filter selected
  await page.locator('.facts a.fact[href="/zh/styles/?use=business"]').click()
  await expect(page.locator('.browse')).toBeVisible()
  await expect(page).toHaveURL(/\/zh\/styles\/\?use=business$/)
  await expect(page.locator('[data-filter="use"]')).toHaveAttribute('value', 'business')
  // the family opens its page
  await page.goBack()
  await page.locator('.facts a.fact').first().click()
  await expect(page.locator('.browse')).toBeVisible()
  await expect(page).toHaveURL(/\/zh\/styles\/c\/graphic-design$/)
})

test("the sidebar opens the chosen family's sub-categories and highlights the current one", async ({
  page,
}) => {
  const foreign = outsideRequests(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await browser(page)
  const side = page.locator('.browse-side')
  // closed until a family is chosen
  await expect(side.locator('.sub-tab')).toHaveCount(0)
  await side.locator('.family-tab', { hasText: 'Painting' }).click()
  await expect(page).toHaveURL(/\/c\/painting$/)
  await expect(page.locator('body.browse-live')).toBeVisible()
  const subs = side.locator('.subs .sub-tab')
  await expect(subs).toHaveCount(5)
  await expect(subs.first()).toContainText('East Asian painting')
  // each with its count, which add up to the family's
  const counts = (await subs.locator('span').allTextContents()).map(Number)
  const family = Number(await side.locator('.family-tab[aria-current="true"] span').textContent())
  expect(counts.reduce((a, b) => a + b, 0)).toBe(family)
  // only the chosen family is open
  await side.locator('.family-tab', { hasText: 'Drawing' }).click()
  await expect(page).toHaveURL(/\/c\/drawing$/)
  await expect(side.locator('.subs')).toHaveCount(1)
  await expect(side.locator('.subs .sub-tab', { hasText: 'East Asian painting' })).toHaveCount(0)
  // a sub-category: its page, the one item highlighted, its family open but not current
  await page.goto('/styles/c/painting/east-asian-painting')
  await expect(page.locator('body.browse-live')).toBeVisible()
  const current = side.locator('[aria-current]:visible')
  await expect(current).toHaveCount(1)
  await expect(current).toHaveAttribute('aria-current', 'page')
  await expect(current).toContainText('East Asian painting')
  await expect(side.locator('.family-tab.open')).toContainText('Painting')
  // its styles only, without a family heading (the page's own heading names it)
  await expect(page.locator('.browse-count')).toHaveText(`${counts[0]} styles`)
  await expect(page.locator('.browse .family h2')).toHaveCount(0)
  // a family from a sub-category's page opens that family's page
  await side.locator('.family-tab', { hasText: 'Photography' }).click()
  await expect(page).toHaveURL(/\/styles\/c\/photography$/)
  await expect(page.locator('.browse')).toBeVisible()
  // an older address with the sub-category in the query opens its page
  await page.goto('/zh/styles/?family=painting&sub=east-asian-painting')
  await expect(page).toHaveURL(/\/zh\/styles\/c\/painting\/east-asian-painting$/)
  await expect(page.locator('.sub-tab[aria-current="page"]').first()).toBeAttached()
  expect(foreign).toEqual([])
})

test("a family's chevron shows its sub-categories without choosing it", async ({ page }) => {
  const foreign = outsideRequests(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await browser(page, '/styles/c/painting')
  const side = page.locator('.browse-side')
  const url = page.url()
  const count = await page.locator('.browse-count').textContent()
  const first = await cards(page).first().getAttribute('href')
  // "All styles" (and Favourites above it) have none; a family's is a real button after its count
  await expect(side.locator('.families > .family-tab')).toHaveCount(2)
  await expect(side.locator('.families > .family-tab').first()).toHaveClass(/\bfav-tab\b/)
  const show = side.getByRole('button', { name: 'Show the sub-categories of Drawing' })
  await expect(show).toHaveAttribute('aria-expanded', 'false')
  await expect(show).toHaveCSS('cursor', 'pointer')
  const box = (await show.boundingBox())!
  expect(box.width).toBeGreaterThanOrEqual(24)
  expect(box.height).toBeGreaterThanOrEqual(24)
  await show.click()
  const hide = side.getByRole('button', { name: 'Hide the sub-categories of Drawing' })
  await expect(hide).toHaveAttribute('aria-expanded', 'true')
  const list = page.locator(`#${await hide.getAttribute('aria-controls')}`)
  await expect(list).toBeVisible()
  expect(await list.locator('.sub-tab').count()).toBeGreaterThan(1)
  // the address, the chosen family and the styles stay as they were
  expect(page.url()).toBe(url)
  await expect(page.locator('.browse-count')).toHaveText(count!)
  await expect(cards(page).first()).toHaveAttribute('href', first!)
  await expect(side.locator('.family-tab[aria-current="true"]')).toContainText('Painting')
  // several open at once: the chosen one and the ones opened
  await expect(side.locator('.subs')).toHaveCount(2)
  await side.getByRole('button', { name: 'Show the sub-categories of Photography' }).click()
  await expect(side.locator('.subs')).toHaveCount(3)
  // a link in an opened list opens its sub-category's page
  await list.locator('.sub-tab').first().click()
  await expect(page).toHaveURL(/\/styles\/c\/drawing\/[a-z-]+$/)
  // a phone: the row of chips only, no chevrons, no sideways scroll
  await page.setViewportSize({ width: 320, height: 740 })
  await expect(page.locator('.sub-toggle:visible')).toHaveCount(0)
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
  expect(foreign).toEqual([])
})

test('the chevron opens and closes a family from the keyboard, and the choice holds across pages', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await browser(page)
  const side = page.locator('.browse-side')
  const toggle = side.locator('.sub-toggle[aria-controls="subs-drawing"]')
  // the next stop after the family's link
  await side.locator('.family-tab', { hasText: 'Drawing' }).focus()
  await page.keyboard.press('Tab')
  await expect(toggle).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('#subs-drawing')).toBeVisible()
  await page.keyboard.press('Space')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('#subs-drawing')).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  // a sub-category's page: Drawing still open, beside the chosen Painting
  await page.goto('/styles/c/painting/east-asian-painting')
  await expect(page.locator('body.browse-live')).toBeVisible()
  await expect(page.locator('#subs-drawing')).toBeVisible()
  await expect(page.locator('#subs-painting')).toBeVisible()
  // the chosen family can be closed, and choosing it by its name opens it again
  await side.getByRole('button', { name: 'Hide the sub-categories of Painting' }).click()
  await expect(page.locator('#subs-painting')).toHaveCount(0)
  await side.locator('.family-tab', { hasText: 'Painting' }).click()
  await expect(page).toHaveURL(/\/styles\/c\/painting$/)
  await expect(page.locator('#subs-painting')).toBeVisible()
  // and back on Home, Drawing is still open
  await page.goto('/styles/')
  await expect(page.locator('body.browse-live')).toBeVisible()
  await expect(page.locator('#subs-drawing')).toBeVisible()
  await expect(page.locator('#subs-painting')).toHaveCount(0)
})

test("on a phone the chosen family's sub-categories are a row of chips", async ({ page }) => {
  for (const width of [390, 320, 280]) {
    await page.setViewportSize({ width, height: 740 })
    await browser(page, '/styles/c/crafts-folk/toys-play')
    // the sidebar's open list is for wide screens; a phone has the row of chips
    await expect(page.locator('.browse-side .subs')).toBeHidden()
    const row = page.locator('.browse .subs-row')
    await expect(row).toBeVisible()
    const chips = row.locator('.sub-tab')
    expect(await chips.count()).toBe(11)
    for (const chip of await chips.all()) {
      const box = await chip.boundingBox()
      if (box) expect(box.height).toBeGreaterThanOrEqual(44)
    }
    // the current chip is scrolled into view
    const current = row.locator('[aria-current="page"]')
    const box = (await current.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    // the row scrolls, never the page
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow, String(width)).toBeLessThanOrEqual(0)
    await expect(row).toHaveCSS('overflow-x', 'auto')
  }
  // a chip opens its page
  await page.locator('.browse .subs-row .sub-tab').first().click()
  await expect(page).toHaveURL(/\/styles\/c\/crafts-folk\/embroidery-lace$/)
})

test('a sub-category page lists its styles under its breadcrumb and heading', async ({
  browser: b,
}) => {
  // read without JavaScript: the static page
  const context = await b.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto('/zh/styles/c/painting/east-asian-painting')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('东方绘画')
  await expect(page).toHaveTitle(/^东方绘画 · /)
  const crumbs = page.getByRole('navigation', { name: /./ }).filter({ has: page.locator('ol') })
  await expect(crumbs.first().locator('li')).toHaveText(['绘画', '东方绘画'])
  await expect(crumbs.first().locator('a').first()).toHaveAttribute('href', '/zh/styles/c/painting')
  const cardsHere = page.locator('.browse-static .style-card')
  expect(await cardsHere.count()).toBeGreaterThan(5)
  // the family's sub-categories as links, this one current
  const row = page.locator('.browse-side .subs-row')
  await expect(row.locator('[aria-current="page"]')).toContainText('东方绘画')
  await expect(row.locator('.sub-tab')).toHaveCount(5)
  await context.close()
})

test("a family page lists its styles without JavaScript, and the style page's family crumb opens it", async ({
  browser: b,
}) => {
  const context = await b.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto('/zh/styles/ukiyo-e')
  await page.locator('nav.top-family a').first().click()
  await expect(page).toHaveURL(/\/zh\/styles\/c\/printmaking$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('版画与印刷')
  await expect(page).toHaveTitle(/^版画与印刷 · GladOffice$/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    /\/zh\/styles\/c\/printmaking$/,
  )
  // its styles only, in the default order, 48 to a page, and its family current with its
  // sub-categories open
  const rows = (await (await page.request.get('/styles/browse-zh.json')).json()) as string[][]
  const own = rows.filter((r) => r[2]!.startsWith('printmaking/')).map((r) => `/zh/styles/${r[0]}`)
  const hrefs = await page
    .locator('.browse-static .style-card')
    .evaluateAll((list) => list.map((a) => a.getAttribute('href')))
  expect(hrefs).toEqual(own.slice(0, 48))
  await expect(page.locator('.families .family-tab[aria-current="true"]')).toContainText(
    '版画与印刷',
  )
  expect(await page.locator('.browse-side .subs-row .sub-tab').count()).toBeGreaterThan(1)
  // a family with more than a page: its own further pages
  await page.goto('/styles/c/crafts-folk')
  const next = page.locator('.browse-static .pager').getByRole('link', { name: 'Next page' })
  await expect(next).toHaveAttribute('href', '/styles/c/crafts-folk/page/2')
  await next.click()
  await expect(page).toHaveTitle(/^Crafts and folk art · Page 2 of \d+ · GladOffice$/)
  await context.close()
})

test("the crumbs over a style page's hero are on top at their centre and read at 4.5:1", async ({
  page,
}) => {
  // ukiyo-e: the poster composition, a huge name over the landscape
  for (const scheme of ['light', 'dark'] as const)
    for (const width of [1280, 390]) {
      await page.emulateMedia({ colorScheme: scheme })
      await page.setViewportSize({ width, height: 700 })
      await page.goto('/zh/styles/ukiyo-e')
      const links = page.locator('nav.top-family a')
      await expect(links).toHaveCount(2)
      for (const link of await links.all()) {
        // the centre of each of its lines (a long name wraps)
        const topmost = await link.evaluate((a) =>
          [...a.getClientRects()].every((r) => {
            const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
            return !!hit && a.contains(hit)
          }),
        )
        expect(topmost, `${scheme} ${width}`).toBe(true)
      }
      // the sub crumb against what is right behind it: the trail's own plate
      const ratio = await page.locator('a.top-sub').evaluate((a) => {
        const rgb = (c: string) =>
          c
            .match(/[\d.]+/g)!
            .slice(0, 3)
            .map(Number)
        const lum = (c: string) => {
          const [r, g, b] = rgb(c).map((v) => {
            const s = v / 255
            return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
          })
          return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
        }
        let back: Element | null = a
        while (back && getComputedStyle(back).backgroundColor.match(/[\d.]+/g)?.[3] === '0')
          back = back.parentElement
        const [l1, l2] = [
          lum(getComputedStyle(a).color),
          lum(getComputedStyle(back!).backgroundColor),
        ]
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
      })
      expect(ratio, `${scheme} ${width}`).toBeGreaterThanOrEqual(4.5)
      // both crumbs alike
      const colours = await links.evaluateAll((list) => list.map((a) => getComputedStyle(a).color))
      expect(colours[1]).toBe(colours[0])
    }
})

test('a style page has a breadcrumb and names its family and sub-category', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/zh/styles/ethiopian-modernism')
  const crumbs = page.locator('nav.crumbs')
  await expect(crumbs.locator('li')).toHaveText(['艺术流派', '各地现代主义', '埃塞俄比亚现代主义'])
  await expect(crumbs.locator('li').last()).toHaveAttribute('aria-current', 'page')
  await expect(crumbs.locator('a').nth(1)).toHaveAttribute(
    'href',
    '/zh/styles/c/art-movements/regional-modernisms',
  )
  // the facts' family field: family › sub-category, both links
  const field = page.locator('.facts > div').first()
  await expect(field.locator('a.fact')).toHaveText(['艺术流派', '各地现代主义'])
  await field.locator('a.fact').nth(1).click()
  await expect(page).toHaveURL(/\/zh\/styles\/c\/art-movements\/regional-modernisms$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('各地现代主义')
  await expect(page.locator('.browse-side .subs .sub-tab[aria-current="page"]')).toContainText(
    '各地现代主义',
  )
})

test("Start blank → poster opens a blank poster in the style's palette and fonts", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/styles/ukiyo-e')
  const section = page.locator('section.templates')
  await expect(section.getByRole('heading', { level: 2 })).toHaveText('In GladOffice')
  await expect(section.locator('h2 svg.glad-mark')).toHaveAttribute('aria-hidden', 'true')
  await expect(section.getByRole('heading', { level: 3 })).toHaveText([
    'Templates in this style',
    'Start blank in this style',
  ])
  // the same twelve formats in the same order on every style page
  await expect(section.locator('a.blank-format')).toHaveText([
    'Presentation',
    'Website',
    'Mobile app',
    'Flyer',
    'Résumé',
    'Invitation',
    'Infographic',
    'Poster',
    'Business card',
    'Certificate',
    'Social post',
    'Story',
  ])
  const poster = section.getByRole('link', {
    name: 'Start a new poster in Ukiyo-e in GladOffice (opens in a new tab)',
  })
  await expect(poster).toHaveText('Poster')
  await expect(poster).toHaveAttribute('title', 'Start a new poster in Ukiyo-e in GladOffice')
  await expect(poster).toHaveAttribute('href', '/new?format=poster&style=ukiyo-e&lang=en')
  await expect(poster).toHaveAttribute('target', '_blank')
  await expect(poster).toHaveAttribute('rel', 'noopener noreferrer')
  // the rest needs the app on this origin, as on gladoffice.com: the app's own preview server
  // answers /styles/ from dist-styles (Local review); the style site served alone has no app
  const home = await page.request.get('/')
  test.skip(!home.ok() || !(await home.text()).includes('id="app"'), 'no app on this origin')
  await context.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true })
  })
  const [tab] = await Promise.all([context.waitForEvent('page'), poster.click()])
  const frame = tab.frameLocator('iframe[data-editor-kind="design"]')
  await expect(frame.locator('.artboard-viewport [data-artboard-page]').first()).toBeVisible({
    timeout: 60_000,
  })
  await expect(tab.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0)
  const next = tab.waitForEvent('download')
  await frame.locator('.artboard-root').press('Control+s')
  const doc = await gladDocument(await readFile((await (await next).path())!))
  const style = resolveStyle('ukiyo-e')
  expect([doc.width, doc.height]).toEqual([1296, 1728])
  // the palette: the style's colour option, its ground on the page; the fonts: its pairing
  expect(doc.design?.items.colour).toBe(style.items.colour)
  expect(doc.design?.items.fonts).toBe(style.items.fonts)
  const grounds = [doc.colorScheme?.light.ground, doc.colorScheme?.dark.ground]
  expect(grounds.map((g) => g?.toLowerCase())).toContain(
    String(doc.pages[0]!.background).toLowerCase(),
  )
  const title = doc.pages[0]!.elements.find(
    (el) => el.type === 'text' && el.placeholder === 'title',
  )
  expect(title).toMatchObject({ fontFamily: style.values.fonts.heading.family })
})

test('Start blank → business card opens a blank business card in the style', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000)
  await page.goto('/styles/bauhaus')
  const card = page.getByRole('link', {
    name: 'Start a new business card in Bauhaus in GladOffice (opens in a new tab)',
  })
  await expect(card).toHaveAttribute('href', '/new?format=business-card&style=bauhaus&lang=en')
  const home = await page.request.get('/')
  test.skip(!home.ok() || !(await home.text()).includes('id="app"'), 'no app on this origin')
  await context.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true })
  })
  const [tab] = await Promise.all([context.waitForEvent('page'), card.click()])
  const frame = tab.frameLocator('iframe[data-editor-kind="design"]')
  await expect(frame.locator('.artboard-viewport [data-artboard-page]').first()).toBeVisible({
    timeout: 60_000,
  })
  await expect(tab.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0)
  const next = tab.waitForEvent('download')
  await frame.locator('.artboard-root').press('Control+s')
  const doc = await gladDocument(await readFile((await (await next).path())!))
  const style = resolveStyle('bauhaus')
  expect([doc.width, doc.height]).toEqual([525, 300])
  expect(doc.design?.items.colour).toBe(style.items.colour)
  expect(doc.design?.items.fonts).toBe(style.items.fonts)
})

test('templates come by category in a fixed order, ten or five at most each, singles under Other, with See all in the gallery', async ({
  page,
}) => {
  await page.goto('/styles/swiss')
  const groups = page.locator('section.templates .template-group')
  expect(await groups.count()).toBeGreaterThan(5)
  // presentation first; presentation and website hold ten cards at most, the others five
  const first = groups.first()
  await expect(first.getByRole('heading', { level: 4 })).toHaveText(/^Presentation \d+$/)
  const order: number[] = []
  for (const group of await groups.all()) {
    const category = (await group.getAttribute('aria-labelledby'))!.replace(/^tg-/, '')
    if (category === 'other') continue
    order.push(CATEGORY_ORDER.indexOf(category))
    const n = Number(
      (await group.locator('.template-group-count').textContent())!.replace(/\D/g, ''),
    )
    expect(n).toBeGreaterThan(1)
    const size = category === 'presentation' || category === 'website' ? 10 : 5
    const shown = await group.locator('.template-cards > li').count()
    expect(shown).toBe(Math.min(n, size))
    const all = group.locator('a.template-all')
    if (n > size) {
      await expect(all).toHaveText(new RegExp(`^See all ${n} .+ templates$`))
      await expect(all).toHaveAttribute(
        'href',
        `/?lang=en#/templates?category=${category}&style=swiss`,
      )
      await expect(all).not.toHaveAttribute('target', /./)
    } else await expect(all).toHaveCount(0)
  }
  expect(order).not.toContain(-1)
  expect(order).toEqual([...order].sort((a, b) => a - b))
  // its one photo collage is under Other, the last group
  const other = groups.last()
  await expect(other).toHaveAttribute('aria-labelledby', 'tg-other')
  await expect(other.getByRole('heading', { level: 4 })).toHaveText('Other 1')
  await expect(other.locator('.template-cards > li')).toHaveCount(1)
  await expect(other.locator('a.template-all')).toHaveCount(0)
  // the thumbnails stay lazy
  for (const img of await page.locator('.template-thumb img').all())
    await expect(img).toHaveAttribute('loading', 'lazy')
  // a style with more than five singles: Other shows five, then the gallery with the style alone
  await page.goto('/styles/art-deco')
  const deco = page.locator('section.templates .template-group').last()
  await expect(deco.getByRole('heading', { level: 4 })).toHaveText(/^Other \d+$/)
  await expect(deco.locator('.template-cards > li')).toHaveCount(5)
  const total = (await page.locator('.templates-count').textContent())!.replace(/\D/g, '')
  await expect(deco.locator('a.template-all')).toHaveText(
    `See all ${total} templates in this style`,
  )
  await expect(deco.locator('a.template-all')).toHaveAttribute(
    'href',
    '/?lang=en#/templates?style=art-deco',
  )
  // no category with two templates: one list, no heading
  await page.goto('/styles/bidriware')
  await expect(page.locator('section.templates .template-group')).toHaveCount(0)
  await expect(page.locator('section.templates h4')).toHaveCount(0)
  await expect(page.locator('section.templates .template-cards > li')).toHaveCount(4)
})

test('a style page notes that its defaults and its templates can be changed', async ({ page }) => {
  await page.goto('/styles/vaporwave')
  await expect(page.locator('.defaults-note')).toHaveText(
    'These are the style’s default fonts and colours; you can change them in the GladOffice editor.',
  )
  await expect(page.locator('.templates-note')).toHaveText(
    'Templates are shown in their original language and colours; you can change both in the GladOffice editor.',
  )
  // the notes come after the colours and after the template cards
  const below = (a: string, b: string) =>
    page.evaluate(
      ([x, y]) =>
        !!(
          document.querySelector(x!)!.compareDocumentPosition(document.querySelector(y!)!) &
          Node.DOCUMENT_POSITION_FOLLOWING
        ),
      [a, b],
    )
  expect(await below('.palette', '.defaults-note')).toBe(true)
  expect(await below('.template-cards', '.templates-note')).toBe(true)
  // the live preview has no caption; its frame keeps its accessible title
  await expect(page.locator('.top-preview.live figcaption')).toHaveCount(0)
  await expect(page.locator('.top-preview.live iframe')).toHaveAttribute(
    'title',
    /^Live preview of the website template /,
  )
  await page.goto('/ja/styles/vaporwave')
  await expect(page.locator('.templates-note')).not.toBeEmpty()
})

test('a style page shows its prompt, copies it, and links similar styles', async ({
  page,
  context,
}) => {
  await allowClipboard(context)
  await recordClipboardWrites(page)
  await page.goto('/styles/woodcut')
  const text = page.locator('.prompt-text')
  await expect(text).toHaveValue(/## Palette/)
  // the island starts when the prompt comes into view
  await text.scrollIntoViewIfNeeded()
  const button = page.getByRole('button', { name: 'Copy prompt' })
  await expect(button).toHaveCSS('cursor', 'pointer')
  await button.click()
  await expect(page.locator('[data-prompt-copy]')).toHaveText('Copied')
  expect(await copiedText(page)).toBe(await text.inputValue())
  // what Copy copies ends with the design guide (docs/spec/styles-site.md, Prompt, Design guide)
  await expect(text).toHaveValue(/\n## Design guide\n/)
  // in French, the French prompt
  await page.goto('/fr/styles/woodcut')
  await expect(page.locator('.prompt-text')).toHaveValue(/## Palette/)
  await page.locator('.prompt').scrollIntoViewIfNeeded()
  await expect(page.locator('[data-prompt-copy]')).toHaveText('Copier l’instruction')
  // similar styles: eight cards to other style pages
  const similar = page.locator('.similar .style-card')
  await expect(similar).toHaveCount(8)
  await expect(similar.first()).toHaveAttribute('href', /^\/fr\/styles\/[a-z0-9-]+$/)
  // without JavaScript the text is there and the button is not
  const plain = await page.context().browser()!.newContext({ javaScriptEnabled: false })
  const p = await plain.newPage()
  await p.goto('/styles/woodcut')
  await expect(p.locator('.prompt-text')).toBeVisible()
  await expect(p.locator('.prompt-text')).toHaveValue(/## Palette/)
  await expect(p.locator('[data-prompt-copy]')).toBeHidden()
  await expect(p.locator('.prompt-lang')).toBeHidden()
  await plain.close()
})

test('the prompt can be edited, restored, and shown in another language or for a kind', async ({
  page,
  context,
}) => {
  const foreign = outsideRequests(page)
  await allowClipboard(context)
  await recordClipboardWrites(page)
  await page.goto('/styles/rubberhose')
  const section = page.locator('section.prompt')
  await section.scrollIntoViewIfNeeded()
  const text = section.locator('textarea.prompt-text')
  // the controls appear once the prompt carries the design guide (docs/spec/styles-site.md,
  // Prompt, Design guide)
  await expect(section.getByRole('button', { name: 'Copy prompt' })).toBeVisible()
  const original = await text.inputValue()
  expect(original).toMatch(/^# /)
  expect(original).toContain('\n## Design guide\n')
  // resizable and editable; Copy copies the edited text
  expect(await text.evaluate((el) => getComputedStyle(el).resize)).toBe('vertical')
  const restore = section.getByRole('button', { name: 'Restore original prompt' })
  await expect(restore).toBeHidden()
  await text.fill(`${original}\nMy own line.`)
  await expect(restore).toBeVisible()
  await expect(restore).toHaveCSS('cursor', 'pointer')
  await section.getByRole('button', { name: 'Copy prompt' }).click()
  await expect.poll(() => copiedText(page)).toBe(`${original}\nMy own line.`)
  await restore.click()
  await expect(text).toHaveValue(original)
  await expect(restore).toBeHidden()
  // another language: all 21 interface languages in menu order (docs/spec/styles-site.md,
  // `the prompt language select lists all 21 languages and shares data buckets`)
  const language = section.getByRole('combobox', { name: 'Language of the prompt' })
  await expect(language).toHaveAttribute('value', 'en')
  await expect(language).toHaveCSS('cursor', 'pointer')
  await language.click()
  expect(
    await page
      .locator('[role="option"]')
      .evaluateAll((list) => list.map((o) => (o as HTMLElement).dataset.value)),
  ).toEqual([...LANGS])
  await page.locator('[role="option"][data-value="ja"]').click()
  await expect(text).toHaveValue(/## /)
  await expect(text).not.toHaveValue(original)
  await expect(text).toHaveValue(/[ぁ-んァ-ン一-龯]/)
  // made for a kind: that kind's opening line and page plan (docs/spec/stylepick.md, the
  // `user` prompt: "Design a website in the … style.")
  const kind = section.getByRole('combobox', { name: 'Made for' })
  await expect(kind).toHaveAttribute('value', 'any')
  await choose(language, 'en')
  await expect(text).toHaveValue(original)
  await choose(kind, 'site')
  await expect(text).toHaveValue(/Design a website in the .+ style\./)
  await expect(text).toHaveValue(/The hero as /)
  await choose(kind, 'deck')
  await expect(text).toHaveValue(/Plan the slides/)
  await choose(kind, 'any')
  await expect(text).toHaveValue(original)
  // every page language has its own prompt (docs/spec/styles-site.md, `every page language
  // gets its own prompt frame with the data language`); the choices above are remembered
  // (Remembered options), so forget them first
  await page.evaluate(() => localStorage.removeItem('gladoffice.styles.promptOptions'))
  await page.goto('/de/styles/rubberhose')
  await page.locator('section.prompt').scrollIntoViewIfNeeded()
  await expect(page.locator('[data-prompt-copy]')).toBeVisible()
  await expect(page.locator('.prompt-lang')).toHaveAttribute('value', 'de')
  await choose(page.locator('.prompt-kind'), 'poster')
  await expect(page.locator('.prompt-text')).toHaveValue(/Gestalten Sie ein Plakat im Stil /)
  expect(foreign).toEqual([])
})

test('the template, prompt and similar-styles sections come in order with headings of one size', async ({
  page,
}) => {
  await page.goto('/styles/rubberhose')
  const order = await page
    .locator('main > .style-body > section')
    .evaluateAll((list) => list.map((el) => el.className.split(' ')[0]))
  expect(order.slice(-3)).toEqual(['templates', 'prompt', 'similar'])
  const sizes = await page
    .locator('section.templates h2, section.prompt h2, section.similar h2')
    .evaluateAll((list) => list.map((h) => getComputedStyle(h).fontSize))
  expect(sizes).toHaveLength(3)
  expect(new Set(sizes).size).toBe(1)
  await expect(page.locator('section.similar h2')).toHaveText('More styles like this')
})

test('Home paints its final layout first: the sidebar in the first frame and no layout shift', async ({
  page,
}) => {
  // one font from the first frame on: a web font that arrives after it wraps names anew, a shift
  // of its own that depends on the system's fonts (GitHub's Linux falls back to DejaVu)
  await page.route('**/*.woff2', (route) => route.abort())
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => {
    const w = window as unknown as { shift: number }
    w.shift = 0
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & {
        value: number
        hadRecentInput: boolean
      })[])
        if (!e.hadRecentInput) w.shift += e.value
    }).observe({ type: 'layout-shift', buffered: true })
  })
  // the browser's index held back: what shows first is the page as drawn on the server
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/styles/browse-en.json', async (route) => {
    await held
    await route.continue()
  })
  await page.goto('/styles/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('body.browse-live')).toHaveCount(0)
  // the first look, before the browser has its index: the sidebar beside the list
  const side = await page.locator('.browse-side').boundingBox()
  const first = await page.locator('.browse-results .style-card').first().boundingBox()
  expect(side && side.width).toBeGreaterThan(200)
  expect(first!.x).toBeGreaterThan(side!.x + side!.width)
  await page.screenshot()
  await expect(page.locator('.browse-side .family-tab').first()).toBeInViewport()
  release()
  await expect(page.locator('body.browse-live')).toBeVisible()
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(500)
  // the browser's start moved nothing
  const after = (await page.locator('.browse-results .style-card').first().boundingBox())!
  expect(after.x).toBe(first!.x)
  expect(after.y).toBe(first!.y)
  expect(await page.evaluate(() => (window as unknown as { shift: number }).shift)).toBeLessThan(
    0.01,
  )
})

test('Home does not move when its web font arrives after the first paint', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/Inter-*.woff2', async (route) => {
    await held
    await route.continue()
  })
  await page.goto('/styles/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('body.browse-live')).toBeVisible()
  // the first screen's rows: the sidebar's families and the cards
  const rows = () =>
    page.locator('.browse-side .family-tab, .browse-results .style-card').evaluateAll((list) =>
      list
        .map((el) => el.getBoundingClientRect())
        .filter((box) => box.top < innerHeight)
        .map((box) => [Math.round(box.top), Math.round(box.height)]),
    )
  const loaded = (family: string) =>
    page.evaluate(
      (name) =>
        [...document.fonts].some(
          (f) => f.family.replace(/["']/g, '') === name && f.status === 'loaded',
        ),
      family,
    )
  // Firefox uses the scaled face only once something has loaded it (font-fallback.css)
  await expect.poll(() => loaded('Inter fallback')).toBe(true)
  const fallback = await rows()
  expect(fallback.length).toBeGreaterThan(10)
  expect(await loaded('Inter')).toBe(false)
  release()
  await expect.poll(() => loaded('Inter')).toBe(true)
  await page.evaluate(() => document.fonts.ready)
  expect(await rows()).toEqual(fallback)
})

test("a style page's top does not move when the style's fonts arrive after the first paint", async ({
  page,
  browserName,
}) => {
  test.skip(browserName === 'firefox', 'passes over the scaled face while the web font loads')
  await page.setViewportSize({ width: 412, height: 823 })
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  // Art Deco's fonts, from the repository: the font site is not asked in a test
  await page.route(/\/(?:lato|limelight)\/[^/]+\.woff2$/, async (route) => {
    await held
    await route.fulfill({
      path: join(
        __dirname,
        '../../packages/fonts/hosted',
        ...route.request().url().split('/').slice(-2),
      ),
      contentType: 'font/woff2',
      headers: { 'access-control-allow-origin': '*' },
    })
  })
  await page.goto('/styles/art-deco', { waitUntil: 'domcontentloaded' })
  const arrived = () =>
    page.evaluate(() =>
      ['Limelight', 'Lato'].map((name) =>
        [...document.fonts].some(
          (f) => f.family.replace(/["']/g, '') === name && f.status === 'loaded',
        ),
      ),
    )
  const tops = () =>
    page
      .locator('.top-title h1, .top-also, .top-preview')
      .evaluateAll((list) => list.map((el) => Math.round(el.getBoundingClientRect().top)))
  // the bar's own font is in, so only the style's fonts can move the page from here on
  await page.evaluate(() => document.fonts.load('16px Inter'))
  const before = await tops()
  expect(before.length).toBe(4)
  expect(await arrived()).toEqual([false, false])
  release()
  await expect.poll(arrived).toEqual([true, true])
  await page.evaluate(() => document.fonts.ready)
  const after = await tops()
  // less than a line of the text
  for (const [i, top] of after.entries()) expect(Math.abs(top - before[i]!)).toBeLessThan(4)
  // nor do the name's row and the preview's bar grow when the page's script shows their buttons
  await expect(page.locator('.top-fav')).toBeVisible()
  await expect(page.locator('.frame-scheme')).toBeVisible()
  const heights = await page.locator('.top-name, .frame-bar').evaluateAll((rows) => {
    const now = () => rows.map((row) => row.clientHeight)
    const shown = now()
    for (const row of rows)
      for (const el of row.querySelectorAll<HTMLElement>('.top-fav, .frame-btn, .frame-lang-wrap'))
        el.hidden = true
    return { shown, hidden: now() }
  })
  expect(heights.shown).toHaveLength(2)
  expect(heights.hidden).toEqual(heights.shown)
})

test('the search box keeps its width beside the longest occasion status', async ({ page }) => {
  const longest = {
    en: 'engagement-in-science-for-sustainable-development-day',
    fr: 'engagement-in-science-for-sustainable-development-day',
    de: 'engagement-in-science-for-sustainable-development-day',
    es: 'international-day-against-drug-abuse-and-illicit-trafficking',
  }
  const status = page.locator('.browse-search .occasion-link')
  // One load per language and one read per width: the widths are container queries on the
  // search row, which a resize lays out as a fresh load would, and a load per width is too
  // slow for WebKit.
  for (const [lang, id] of Object.entries(longest)) {
    await page.goto(`${lang === 'en' ? '' : `/${lang}`}/styles/?occasion=${id}`)
    for (const width of [1440, 1280, 1024, 900, 768]) {
      await page.setViewportSize({ width, height: 800 })
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)
      await expect(status).toBeVisible()
      const { box, pad, link, row, icon } = await page.evaluate(() => {
        const rect = (selector: string) => {
          const r = document.querySelector(selector)!.getBoundingClientRect()
          return { x: r.x, width: r.width, height: r.height }
        }
        return {
          box: rect('#browse-q'),
          pad: parseFloat(getComputedStyle(document.querySelector('#browse-q')!).paddingLeft),
          link: rect('.browse-search .occasion-link'),
          row: rect('.browse-search'),
          icon: rect('.browse-q-icon'),
        }
      })
      const at = `${lang} ${width}`
      expect(box.width, at).toBeGreaterThanOrEqual(239)
      // the status in one line, inside the row
      expect(link.height, at).toBeLessThanOrEqual(48)
      expect(link.x + link.width, at).toBeLessThanOrEqual(row.x + row.width + 1)
      // the magnifier sits inside the box, before the text
      expect(icon.x, at).toBeGreaterThan(box.x)
      expect(icon.x + icon.width, at).toBeLessThan(box.x + pad)
    }
  }
})

test('the sticky sidebar and day card show their last item when scrolled to their end', async ({
  page,
}) => {
  for (const [width, height] of [
    [1440, 800],
    [1280, 700],
  ] as const) {
    await page.setViewportSize({ width, height })
    for (const [path, pane, last] of [
      ['/styles/', '.browse-side', '.browse-panel > :last-child'],
      ['/styles/calendar?occasion=all-saints-day', '.day-card', '.day-sheet > :last-child'],
    ] as const) {
      await page.goto(path)
      await expect(page.locator(last)).toBeVisible()
      // at the page's top, the pane scrolled to its end
      const bottom = await page.locator(pane).evaluate((el, item) => {
        window.scrollTo(0, 0)
        el.scrollTop = el.scrollHeight
        const box = el.getBoundingClientRect()
        const end = el.querySelector(item)!.getBoundingClientRect()
        return { pane: box.bottom, item: end.bottom, top: box.top, view: innerHeight }
      }, last)
      expect(bottom.pane, `${path} ${width}x${height}`).toBeLessThanOrEqual(bottom.view)
      expect(bottom.item, `${path} ${width}x${height}`).toBeLessThanOrEqual(bottom.view)
    }
  }
})

test("the day card's sheet shows all four sides in every shape language", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  // pill (borderless controls), sketchy, paper and the default look
  for (const id of ['all-saints-day', 'chinese-new-year', 'bloomsday', 'none']) {
    await page.goto(`/styles/calendar?occasion=${id}`)
    const sheet = page.locator('.day-sheet')
    await expect(sheet).toBeVisible()
    const sides = await sheet.evaluate((el) => {
      const cs = getComputedStyle(el)
      return ['Top', 'Right', 'Bottom', 'Left'].map((side) => ({
        width: parseFloat(cs.getPropertyValue(`border-${side.toLowerCase()}-width`)),
        colour: cs.getPropertyValue(`border-${side.toLowerCase()}-color`),
      }))
    })
    for (const side of sides) {
      expect(side.width, id).toBeGreaterThan(0)
      expect(side.colour, id).not.toMatch(/^(transparent|rgba\(0, 0, 0, 0\))$/)
    }
    // the card's scroller leaves room around the sheet's sides
    const card = (await page.locator('.day-card').boundingBox())!
    const box = (await sheet.boundingBox())!
    expect(box.x - card.x, id).toBeGreaterThanOrEqual(8)
    expect(card.x + card.width - (box.x + box.width), id).toBeGreaterThanOrEqual(8)
  }
})

test('the home page opens with the browser, without a hero', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/styles/')
  await expect(page.locator('.wall, .home-intro, .home-count')).toHaveCount(0)
  // one heading for screen readers and search engines, none on screen
  const h1 = page.getByRole('heading', { level: 1 })
  await expect(h1).toHaveCount(1)
  expect((await h1.boundingBox())!.width).toBeLessThanOrEqual(1)
  // the search box and the filters start right under the top bar, no occasion band
  await expect(page.locator('.day-card')).toHaveCount(0)
  // the day's status comes after its sheet and, when long, narrows the box: measure after it
  const calendar = page.getByRole('link', { name: /Occasion templates — open the calendar$/ })
  await expect(calendar).toBeVisible()
  const bar = (await page.locator('header.shell-bar').boundingBox())!
  const search = (await page.locator('#browse-q').boundingBox())!
  expect(search.y).toBeLessThan(bar.y + bar.height + 40)
  // not the full width: the occasion status and its calendar icon to its right
  const gear = (await calendar.boundingBox())!
  expect(gear.x).toBeGreaterThan(search.x + search.width)
  expect(Math.abs(gear.y + gear.height / 2 - (search.y + search.height / 2))).toBeLessThan(6)
  // the further pages keep their compact heading
  await page.goto('/styles/page/2')
  await expect(page.locator('section.home-top-page')).toBeVisible()
})

test("the top bar is the main site's: language menu, theme switch, Download & storage into the app", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/zh/styles/woodcut')
  const bar = page.locator('header.shell-bar')
  // the site links, Styles current
  const nav = bar.locator('nav.site-nav')
  // the site links in the Information menu's order (on a phone the theme switch follows)
  await expect(nav.locator('a:not(.site-nav-tool)')).toHaveText([
    zhSite.navStyles,
    zhSite.navHelp,
    zhSite.navDocs,
    zhSite.navLicenses,
    zhSite.navPrivacy,
    zhSite.navAbout,
    brandText(zhSite.openApp),
  ])
  await expect(nav.locator('[aria-current="page"]')).toHaveAttribute('href', '/zh/styles/')
  // Help right after Styles, then Docs (docs/spec/help-site.md, Name; docs-site.md, Top bar)
  await expect(nav.getByRole('link', { name: zhSite.navHelp })).toHaveAttribute('href', '/zh/help')
  await expect(nav.getByRole('link', { name: zhSite.navDocs })).toHaveAttribute('href', '/docs')
  await expect(nav.locator('a').nth(5)).toHaveAttribute('href', '/zh/about')
  // the language menu lists the style site's 21 languages, each the same page
  // (docs/spec/styles-site.md, `the site supports all 21 interface languages in menu order`)
  await bar.locator('#language-button').hover()
  const languages = bar.locator('#language-list a')
  await expect(languages).toHaveCount(LANGS.length)
  await expect(languages.filter({ hasText: 'Italiano' })).toHaveAttribute(
    'href',
    '/it/styles/woodcut',
  )
  await page.mouse.move(0, 400)
  // Download & storage links the app's Install dialog; no About, no Information (shell.md)
  await expect(bar.locator('#download-button + #github-link')).toBeVisible()
  await expect(bar.locator('#download-button')).toHaveAttribute('href', '/#/install')
  await expect(page.locator('#about-button, #about-dialog, #info-button')).toHaveCount(0)
  // the theme switch, stored for the whole origin
  await bar.locator('#theme-button').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await page.evaluate(() => localStorage.getItem('gladoffice.ui.theme'))).toBe('dark')
  await expect(bar.locator('#github-link')).toHaveAttribute('target', '_blank')
})

test('on a wide screen the filters sit in a sidebar beside the results', async ({ page }) => {
  for (const width of [1440, 1920]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/styles/')
    await expect(page.locator('body.browse-live')).toBeVisible()
    const side = (await page.locator('.browse-side').boundingBox())!
    const results = (await page.locator('.browse-results').boundingBox())!
    expect(side.x + side.width).toBeLessThanOrEqual(results.x)
    expect(side.width).toBeGreaterThanOrEqual(250)
    expect(side.width).toBeLessThanOrEqual(310)
    // the families as a list, the filters stacked, no Filters button
    await expect(page.locator('.browse-side .families .family-tab').first()).toBeVisible()
    await expect(page.locator('.browse-side [data-filter="era"]')).toBeVisible()
    await expect(page.locator('.browse-toggle')).toBeHidden()
    const tops = await page
      .locator('.browse-side .browse-field')
      .evaluateAll((list) => list.map((el) => el.getBoundingClientRect().top))
    expect(tops).toEqual([...tops].sort((a, b) => a - b))
    // full width: the results fill the rest, more columns on a wider screen
    const columns = await page
      .locator('.browse-results .style-cards')
      .first()
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)
    expect(columns).toBeGreaterThanOrEqual(width === 1440 ? 4 : 6)
    expect(width - (results.x + results.width)).toBeLessThan(80)
    // it stays where it starts, under the top bar, while the results scroll (sticky where
    // it starts; docs/spec/styles-site.md, `the sticky sidebar and day card show their
    // last item when scrolled to their end`)
    await page.evaluate(() => window.scrollTo(0, 600))
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600)
    expect((await page.locator('.browse-side').boundingBox())!.y).toBeCloseTo(side.y, 0)
    await page.evaluate(() => window.scrollTo(0, 0))
  }
})

test('the top bar names the style site and holds its search, folding to an icon on a phone', async ({
  page,
}) => {
  const foreign = outsideRequests(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/zh/styles/rubberhose')
  const bar = page.locator('header.shell-bar')
  // the logo, then "/ Styles", in one link to the style site's home
  const brand = bar.locator('a.brand')
  await expect(brand).toHaveCount(1)
  await expect(brand).toHaveAttribute('href', '/zh/styles/')
  const section = brand.locator('.shell-section')
  await expect(section).toHaveText(zhSite.navStyles)
  const logo = (await brand.locator('.gladoffice-logo').boundingBox())!
  const s = (await section.boundingBox())!
  expect(s.x).toBeGreaterThan(logo.x + logo.width)
  await expect(brand.locator('.shell-section-slash')).toHaveText('/')
  // the search box is in the bar, and the old bar is gone
  const box = bar.getByRole('combobox')
  await expect(box).toBeVisible()
  expect((await box.boundingBox())!.width).toBeGreaterThan(160)
  await expect(page.locator('div.bar')).toHaveCount(0)
  // the bar stays at the top as the page scrolls
  await page.mouse.wheel(0, 1500)
  await expect.poll(async () => (await bar.boundingBox())?.y).toBe(0)
  // Home: "/ Styles" is the current page; the browser keeps its own search box
  await page.goto('/styles/')
  await expect(bar.locator('a.brand')).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('#browse-q')).toBeVisible()
  // a phone: the search is a 32 px field until focused, then it spans the bar
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 700 })
    await page.goto('/styles/rubberhose')
    const field = bar.getByRole('combobox', { name: 'Search styles' })
    const folded = (await field.boundingBox())!
    expect(folded.width, `${width}`).toBeLessThanOrEqual(40)
    // the Menu holds the bar's icons on a phone; the page's own tools stay (shell.md, Header)
    for (const control of ['#bar-menu-button', '.toc-button'])
      await expect(bar.locator(control), control).toBeVisible()
    for (const control of ['#language-button', '.site-navigation-button', '#theme-button'])
      await expect(bar.locator(control), control).toBeHidden()
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow, `${width}`).toBeLessThanOrEqual(0)
    await field.click()
    const fieldWidth = async () => (await field.boundingBox())?.width ?? NaN
    await expect.poll(fieldWidth).toBeGreaterThan(width - 120)
    await field.fill('woodcut')
    await expect(page.getByRole('option').first()).toBeVisible()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect.poll(fieldWidth).toBeLessThanOrEqual(40)
  }
  expect(foreign).toEqual([])
})

test("the brand link goes to the style site's home in the page language", async ({ page }) => {
  const foreign = outsideRequests(page)
  for (const [width, path, home, name] of [
    [1280, '/zh/styles/rubberhose', '/zh/styles/', zhStyles.siteName],
    [1280, '/styles/bauhaus', '/styles/', 'GladOffice Styles'],
    [320, '/zh/styles/woodcut', '/zh/styles/', zhStyles.siteName],
    [280, '/styles/rubberhose', '/styles/', 'GladOffice Styles'],
  ] as const) {
    await page.setViewportSize({ width, height: 700 })
    await page.goto(path)
    const brand = page.locator('header.shell-bar').getByRole('link', { name, exact: true })
    // no version tooltip on the style site (owner decision, 2026-11-02)
    await expect(brand, path).not.toHaveAttribute('title', /./)
    await expect(brand, path).not.toHaveAttribute('aria-current', 'page')
    // one unit: the logo's mark, the slash and "Styles" all show, side by side
    for (const part of ['.brand-logo', '.shell-section-slash', '.shell-section'])
      await expect(brand.locator(part), `${path} ${part}`).toBeVisible()
    // one focus ring and one hover background around the whole link
    await brand.focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    await expect(brand).toBeFocused()
    expect(await brand.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid')
    await brand.locator('.shell-section').hover()
    await expect
      .poll(() => brand.evaluate((el) => getComputedStyle(el).backgroundColor))
      .not.toBe('rgba(0, 0, 0, 0)')
    await brand.click()
    await expect.poll(() => new URL(page.url()).pathname, path).toBe(home)
    await expect(page.locator('header.shell-bar a.brand')).toHaveAttribute('aria-current', 'page')
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow, `${width} ${path}`).toBeLessThanOrEqual(0)
    // the GitHub link is in the bar above 650 px, in the Menu at 650 and narrower
    // (docs/spec/shell.md, Header › Narrow bar)
    if (width > 650) await expect(page.locator('#github-link'), `${width}`).toBeVisible()
    else await expect(page.locator('#bar-menu-button'), `${width}`).toBeVisible()
  }
  expect(foreign).toEqual([])
})

test("a style page's top bar wears the style's colours in both schemes", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const colour = (selector: string, prop: 'backgroundColor' | 'color') =>
    page
      .locator(selector)
      .first()
      .evaluate((el, p) => getComputedStyle(el)[p as 'color'], prop)
  const variable = (name: string) =>
    page.evaluate((n) => {
      const probe = document.createElement('i')
      probe.style.color = `var(${n})`
      document.body.append(probe)
      const c = getComputedStyle(probe).color
      probe.remove()
      return c
    }, name)
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    for (const id of ['rubberhose', 'vaporwave', 'woodcut']) {
      await page.goto(`/styles/${id}`)
      expect(await colour('header.shell-bar', 'backgroundColor'), `${id} ${scheme}`).toBe(
        await variable('--s-surface'),
      )
      expect(await colour('header.shell-bar .shell-section', 'color'), `${id} ${scheme}`).toBe(
        await variable('--s-text'),
      )
      expect(await colour('header.shell-bar #download-button', 'color'), `${id} ${scheme}`).toBe(
        await variable('--s-muted'),
      )
    }
  }
  // Home wears today's style (Today's style), its bar too
  await page.goto('/styles/?today=2027-01-14')
  expect(await colour('header.shell-bar', 'backgroundColor')).toBe(await variable('--s-surface'))
})

test("Home wears today's style before the first paint, with the occasion status and its menu", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  // what the page wears in the first frame: the first animation frame comes before the first paint
  await page.addInitScript(() => {
    const w = window as unknown as { atBody?: string | null }
    requestAnimationFrame(() => {
      try {
        const root = document.documentElement
        const surface = getComputedStyle(root).getPropertyValue('--s-surface')
        w.atBody = surface ? root.getAttribute('data-today') : 'no theme'
      } catch (e) {
        w.atBody = `error ${e}`
      }
    })
  })
  await page.goto('/styles/?today=2027-01-14')
  // the day's sheet (by its date) is in place in the first frame, which may come after `load`
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { atBody?: string }).atBody ?? ''))
    .toMatch(/^(0114|world-logic-day)$/)
  const root = page.locator('html')
  await expect(root).toHaveAttribute('data-today', 'world-logic-day')
  expect(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--today-shape').trim(),
    ),
  ).toMatch(/^(sharp|soft|pill|ink|brutal|paper|sketchy|pixel|glass)$/)

  const status = page.locator('.occasion-long')
  await expect(status).toHaveText('Using today’s template “World Logic Day”')
  // the status and its calendar icon: one link to the calendar
  const gear = page.getByRole('link', { name: /Occasion templates — open the calendar$/ })
  await expect(gear).toHaveAttribute('href', '/styles/calendar')
  await expect(gear).toContainText('Using today’s template “World Logic Day”')
  await expect(gear.locator('svg')).toBeVisible()
  await expect(gear).toHaveAttribute('aria-expanded', 'false')
  // hover opens it; the items that apply
  await gear.hover()
  await expect(gear).toHaveAttribute('aria-expanded', 'true')
  const menu = page.getByRole('menu', { name: 'Occasion templates' })
  await expect(menu.getByRole('menuitem').first()).toHaveText('Use the default look (no occasion)')
  await expect(menu.getByRole('menuitem', { name: /^Calendar/ })).toHaveAttribute(
    'href',
    '/styles/calendar',
  )
  // the template in GladOffice: one row, Preview and Use, each named in full
  const use = menu.getByRole('menuitem', {
    name: 'Use the “World Logic Day” website template in GladOffice (opens in a new tab)',
  })
  await expect(use).toHaveText('Use')
  await expect(use).toHaveAttribute('href', /^\/new\?template=website-[a-z0-9-]+&lang=en$/)
  await expect(use).toHaveAttribute('target', '_blank')
  await expect(use).toHaveAttribute('rel', 'noopener noreferrer')
  const preview = menu.getByRole('menuitem', {
    name: /^Preview the “World Logic Day” website template in GladOffice/,
  })
  await expect(preview).toHaveText('Preview')
  await expect(preview).toHaveAttribute(
    'title',
    'Preview the “World Logic Day” website template in GladOffice',
  )
  await expect(preview).toHaveAttribute('href', /^\/\?lang=en#\/templates\/website-[a-z0-9-]+$/)
  await expect(menu.locator('.g-open .occasion-open-label')).toHaveText(
    '“World Logic Day” website template in GladOffice:',
  )
  await expect(menu.locator('.g-open .glad-mark')).toHaveCount(1)
  // the arrow keys reach both buttons of the row
  await preview.focus()
  await page.keyboard.press('ArrowDown')
  await expect(use).toBeFocused()
  // Escape closes it, even opened by hovering
  await page.keyboard.press('Escape')
  await expect(gear).toHaveAttribute('aria-expanded', 'false')
  // the default look: the theme goes, the status too, the icon alone stays the link
  await page.mouse.move(0, 400)
  await gear.hover()
  await menu.getByRole('menuitem', { name: 'Use the default look (no occasion)' }).click()
  await expect(root).not.toHaveAttribute('data-today')
  await expect(status).toHaveCount(0)
  await page.reload()
  await expect(root).not.toHaveAttribute('data-today')
  await expect(gear).toHaveText('Occasion templates — open the calendar')
  await page.mouse.move(0, 400)
  await gear.hover()
  await menu.getByRole('menuitem', { name: /^Back to today’s template/ }).click()
  await expect(root).toHaveAttribute('data-today', 'world-logic-day')
  // keyboard focus opens the menu; Enter follows the link to the calendar
  await page.mouse.move(0, 400)
  await page.keyboard.press('Escape')
  await gear.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(gear).toBeFocused()
  await expect(gear).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('ArrowDown')
  await expect(menu.getByRole('menuitem').first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(gear).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/styles\/calendar/)

  // an unknown occasion leaves the default look
  await page.goto('/styles/?occasion=no-such-day')
  await expect(root).not.toHaveAttribute('data-today')
  // an occasion in the address: shown and said so in the page language, and stored
  await page.goto('/zh/styles/?occasion=halloween')
  await expect(root).toHaveAttribute('data-today', 'halloween')
  await expect(status).toContainText('万圣节')
  await page.goto('/zh/styles/')
  await expect(root).toHaveAttribute('data-today', 'halloween')
  // every width keeps the page inside the screen
  for (const width of [360, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/styles/?today=2026-04-05')
    await expect(gear).toBeVisible()
    await gear.focus()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    )
  }
})

test('a choice in the menu holds on every page but a style page', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/styles/?occasion=halloween&today=2027-01-14')
  const root = page.locator('html')
  await expect(root).toHaveAttribute('data-today', 'halloween')
  // the calendar and a missing page wear it; the top bar has no occasion icon on any page
  for (const path of ['/styles/calendar?today=2027-01-14', '/styles/no-such-style']) {
    await page.goto(path)
    await expect(root).toHaveAttribute('data-today', 'halloween')
    await expect(page.locator('header.shell-bar .occasion')).toHaveCount(0)
  }
  await page.goto('/styles/calendar?today=2027-01-14')
  await expect(page.locator('.day-card .day-name')).toHaveText('Halloween')
  // a style page wears its own style, without the occasion
  await page.goto('/styles/woodcut')
  await expect(root).not.toHaveAttribute('data-today')
  await expect(
    page.getByRole('link', { name: /Occasion templates — open the calendar$/ }),
  ).toHaveCount(0)
})

test('without JavaScript Home and the calendar keep the default look and no occasion menu', async ({
  browser: b,
}) => {
  const context = await b.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  for (const path of ['/styles/', '/styles/calendar']) {
    await page.goto(path)
    expect(await page.locator('html').getAttribute('data-today')).toBeNull()
    await expect(page.locator('.occasion')).toHaveCount(0)
    expect(
      await page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--s-surface'),
      ),
    ).toBe('')
  }
  await expect(page.locator('.calendar-noscript')).toBeVisible()
  await context.close()
})

test("the calendar lists the occasions of a month and makes one the site's choice; the day card shows its day; This month only moves the month", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/styles/calendar?month=2026-04&today=2026-04-05')
  await expect(page.locator('.calendar-live')).toHaveText('April 2026')
  // the page's heading for screen readers and search engines only, taking no room: the month
  // and its day card start right under the top bar
  const h1 = page.getByRole('heading', { level: 1 })
  await expect(h1).toHaveText('Calendar of occasions')
  expect((await h1.boundingBox())!.height).toBeLessThanOrEqual(1)
  const barBottom = await page
    .locator('header.shell-bar')
    .evaluate((el) => el.getBoundingClientRect().bottom)
  const layoutTop = await page
    .locator('.calendar-layout')
    .evaluate((el) => el.getBoundingClientRect().top)
  expect(layoutTop - barBottom).toBeLessThan(4)
  // the month's header: previous, the title, next, then This month (owner, 2026-11-02)
  const monthBar = page.locator('.calendar-bar')
  await expect(monthBar.locator(':scope > button').last()).toHaveText('This month')
  const xs = await Promise.all(
    ['.calendar-previous', '.calendar-heading', '.calendar-next', '.calendar-this-month'].map(
      async (sel) => (await monthBar.locator(sel).boundingBox())!.x,
    ),
  )
  expect(xs).toEqual([...xs].sort((a, b) => a - b))
  await expect(page.locator('#calendar-month, #calendar-year')).toHaveCount(2)
  // the title's month and year are its own lists: the keyboard reaches and changes the month
  const monthPick = page.getByRole('combobox', { name: 'Month' })
  await monthPick.focus()
  await expect(monthPick).toHaveAttribute('value', '3')
  await monthPick.press('ArrowDown')
  await expect(page.locator('[role="option"][data-value="3"]')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page.locator('.calendar-live')).toHaveText('May 2026')
  await expect(page.locator('.calendar-heading')).toHaveAccessibleName('May 2026')
  await page.getByRole('button', { name: 'Previous month' }).click()
  await expect(page.locator('.calendar-live')).toHaveText('April 2026')
  // the year opens on the year shown
  await expect(page.getByRole('combobox', { name: 'Year' })).toHaveAttribute('value', '2026')
  // the weekday heads centred over their columns
  expect(
    await page
      .locator('.calendar-weekdays li')
      .first()
      .evaluate((el) => getComputedStyle(el).textAlign),
  ).toBe('center')
  // a movable occasion of the year beside the day's fixed one
  const day5 = page.locator('.calendar-day').nth(4)
  await expect(day5.locator('.calendar-occasion', { hasText: 'Easter' })).toBeVisible()
  await expect(day5.locator('.calendar-occasion')).not.toHaveCount(1)
  // one Easter only: the Western (the Orthodox date of 2026-04-12 is not listed)
  await expect(
    page.locator('.calendar-day').nth(11).locator('.calendar-occasion', { hasText: 'Easter' }),
  ).toHaveCount(0)
  // the day in other calendars: 18 Nisan 5786, 17 Shawwal 1447, the second month's 18th
  const block = page.locator('.day-card')
  await expect(block.locator('.day-row', { hasText: 'Hebrew' }).locator('dd')).toHaveText(
    /Nisan 5786/,
  )
  await expect(
    block.locator('.day-row', { hasText: 'Islamic (Umm al-Qura)' }).locator('dd'),
  ).toHaveText('Shawwal 17, 1447')
  await expect(block.locator('.day-row', { hasText: 'Chinese calendar' }).locator('dd')).toHaveText(
    'Month 2, day 18',
  )
  // the day card: today's template, its day. A page knows the movable days of its build's year
  // and the next alone (docs/spec/styles-site.md, Today's style), so this is this year's Easter
  const year = new Date().getFullYear()
  const easter = new Date(`${year}-${occasionDates(OCCASION_DATES, 'easter', year)[0]}`)
  const today = easter.toISOString().slice(0, 10)
  const words = (options: Intl.DateTimeFormatOptions, date = easter) =>
    date.toLocaleDateString('en', { ...options, timeZone: 'UTC' })
  const thisMonth = words({ month: 'long', year: 'numeric' })
  const easterMonth = `/styles/calendar?month=${today.slice(0, 7)}&today=${today}`
  await page.goto(easterMonth)
  await expect(block.locator('.day-name')).toHaveText('Easter')
  await expect(block.locator('.day-number')).toHaveText(String(easter.getUTCDate()))
  await expect(block.locator('.day-month')).toHaveText(thisMonth)
  await expect(block.locator('.day-weekday')).toHaveText('Sunday')
  // beside the month, in view (under the top bar) while the month scrolls
  const cardBox = (await block.boundingBox())!
  const monthBox = (await page.locator('.calendar').boundingBox())!
  expect(cardBox.x).toBeGreaterThan(monthBox.x + monthBox.width)
  await page.setViewportSize({ width: 1280, height: 640 })
  await page.mouse.move(400, 400)
  await page.mouse.wheel(0, 200)
  const bar = (await page.locator('header.shell-bar').boundingBox())!
  await expect
    .poll(async () => Math.round(((await block.boundingBox())?.y ?? NaN) - bar.height))
    .toBe(12)
  await page.mouse.wheel(0, -200)
  await page.setViewportSize({ width: 1280, height: 900 })
  // a year far from the vocabulary's 2026-2030: Chinese New Year 1950 on 17 February
  await page.goto('/styles/calendar?month=1950-02')
  await expect(
    page
      .locator('.calendar-day')
      .nth(16)
      .locator('.calendar-occasion', { hasText: 'Chinese New Year' }),
  ).toBeVisible()
  await page.goto(easterMonth)
  // choosing one shows its template's style here and says so, with its day
  // the day's sheet is named by its date first, then by the occasion
  await expect(page.locator('html')).toHaveAttribute('data-today', 'easter')
  // the month's first day, or its second when Easter is the first (every day has an occasion)
  const other = new Date(easter)
  other.setUTCDate(easter.getUTCDate() === 1 ? 2 : 1)
  const first = page
    .locator('.calendar-day')
    .nth(other.getUTCDate() - 1)
    .locator('.calendar-occasion')
    .first()
  const name = (await first.textContent())!.trim()
  await first.click()
  await expect(page.locator('html')).not.toHaveAttribute('data-today', 'easter')
  const chosen = await page.locator('html').getAttribute('data-today')
  expect(chosen).not.toBeNull()
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await expect(page).not.toHaveURL(/occasion=/)
  await expect(block.locator('.day-name')).toHaveText(name)
  await expect(block.locator('.day-number')).toHaveText(String(other.getUTCDate()))
  await expect(block.locator('.day-weekday')).toHaveText(words({ weekday: 'long' }, other))
  await expect(
    block.getByRole('button', { name: /^Back to today’s template “Easter”/ }),
  ).toBeVisible()
  // the change actions in the row of Template in use: to its right, or on a line above it
  // when the card is too narrow for both
  const label = await block.locator('.day-in-use .day-label').boundingBox()
  for (const action of await block.locator('.day-in-use .day-changes button').all()) {
    const box = (await action.boundingBox())!
    expect(box.x >= label!.x + label!.width - 1 || box.y + box.height <= label!.y + 1).toBe(true)
  }
  await expect(block.locator('.day-in-use .day-changes button')).toHaveCount(2)
  // the choice holds on Home
  await page.goto(`/styles/?today=${today}`)
  await expect(page.locator('html')).toHaveAttribute('data-today', chosen!)
  await expect(page.locator('.occasion-long')).toHaveText(`Using the “${name}” template`)
  // "Show this occasion's month" moves the calendar to the card's day
  await page.goto(`/styles/calendar?month=1950-05&today=${today}`)
  await block.getByRole('link', { name: 'Show this occasion’s month' }).click()
  await expect(page.locator('.calendar-live')).toHaveText(thisMonth)
  await expect(block.getByRole('link', { name: 'Show this occasion’s month' })).toHaveCount(0)
  // the next month, the year select and This month, which keeps the choice
  const next = new Date(Date.UTC(year, easter.getUTCMonth() + 1))
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page.locator('.calendar-live')).toHaveText(
    words({ month: 'long', year: 'numeric' }, next),
  )
  await choose(page.locator('#calendar-year'), '1950')
  await expect(page.locator('.calendar-live')).toHaveText(`${words({ month: 'long' }, next)} 1950`)
  await page.getByRole('button', { name: 'This month', exact: true }).click()
  await expect(page.locator('.calendar-live')).toHaveText(thisMonth)
  await expect(page.locator('html')).toHaveAttribute('data-today', chosen!)
  await expect(block.locator('.day-name')).toHaveText(name)
  // back to today's template, from the card
  await block.getByRole('button', { name: /^Back to today’s template “Easter”/ }).click()
  await expect(page.locator('html')).toHaveAttribute('data-today', 'easter')
  await expect(block.locator('.day-name')).toHaveText('Easter')
  expect(await page.evaluate(() => localStorage.getItem('gladoffice.styles.occasion'))).toBeNull()
  // narrow: the card above the month, nothing sideways
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    const card = (await block.boundingBox())!
    const month = (await page.locator('.calendar').boundingBox())!
    expect(card.y + card.height).toBeLessThanOrEqual(month.y)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    )
  }
})

test('a star on a card and on the style page keeps the style in Favourites', async ({ page }) => {
  const foreign = outsideRequests(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/styles/')
  // the sidebar's Favourites entry, above All styles, with its count
  const entry = page.locator('.browse-side .fav-tab')
  await expect(entry.locator('[data-fav-count]')).toHaveText('0')
  const first = page.locator('.style-cards > li').first()
  const star = first.locator('button[data-fav]')
  const id = (await star.getAttribute('data-fav'))!
  await expect(star).toBeVisible()
  await expect(star).toHaveAttribute('aria-pressed', 'false')
  await expect(star).toHaveCSS('cursor', 'pointer')
  // straight on the picture, no round background, its own edge and halo; the target 38 px
  await expect(star).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(star).toHaveCSS('box-shadow', 'none')
  await expect(star.locator('svg')).toHaveCSS('filter', /drop-shadow.*drop-shadow/)
  expect((await star.boundingBox())!.width).toBeGreaterThanOrEqual(38)
  // beside the card's link, never inside it
  await expect(first.locator('a.style-card button')).toHaveCount(0)
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await expect(star).toHaveAttribute('aria-label', /^Remove .+ from favourites$/)
  await expect(entry.locator('[data-fav-count]')).toHaveText('1')
  // the style page's own star, beside its name
  await page.goto(`/styles/${id}`)
  const top = page.locator('.top-fav')
  await expect(top).toHaveAttribute('aria-pressed', 'true')
  await top.click()
  await expect(top).toHaveAttribute('aria-pressed', 'false')
  await top.click()
  // the Favourites page lists it; taking it out empties the list at once
  await page.goto('/styles/favourites')
  await expect(page.locator('.browse-side .fav-tab')).toHaveAttribute('aria-current', 'true')
  const cards = page.locator('.browse-results .style-card')
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toHaveAttribute('href', `/styles/${id}`)
  await page.locator(`.browse-results button[data-fav="${id}"]`).click()
  await expect(cards).toHaveCount(0)
  await expect(page.locator('[data-favourites-empty]')).toContainText('No favourites yet.')
  expect(foreign).toEqual([])
})
