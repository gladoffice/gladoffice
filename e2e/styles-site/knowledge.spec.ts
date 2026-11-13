// SPDX-License-Identifier: Apache-2.0
// The Knowledge site in a browser (docs/spec/knowledge-site.md, Acceptance), against
// dist-knowledge (knowledge.config.ts). Any request to another origin fails the test.
import { expect, test, type Page } from '@playwright/test'

async function guard(page: Page): Promise<string[]> {
  const foreign: string[] = []
  await page.route('**/*', (route) => {
    const url = route.request().url()
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('data:')) return route.continue()
    foreign.push(url)
    return route.abort()
  })
  return foreign
}

test('an app page shows its hero, features, conversions and FAQ', async ({ page }) => {
  await page.goto('/apps/pdf')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Edit, sign and convert PDFs')
  // the GladOffice intro: a lead and four cards, no privacy section of its own (owner, 2026-11-13)
  await expect(page.locator('.glad-line')).toContainText(
    'GladOffice is a free and open-source office suite that runs in your browser.',
  )
  await expect(page.locator('.glad-cards li')).toHaveCount(4)
  await expect(page.locator('.glad-cards li').first()).toContainText('Nothing leaves your device')
  await expect(page.locator('.sec-privacy')).toHaveCount(0)
  await expect(page.locator('.feat')).toHaveCount(12)
  await expect(page.locator('.conv li').first()).toBeVisible()
  await expect(page.locator('.conv')).toContainText('PDF to DOCX')
  const faq = page.locator('.faq details')
  await expect(faq.first()).toBeVisible()
  await faq.first().locator('summary').click()
  await expect(faq.first().locator('.a')).toBeVisible()
})

test("an app page's hero fits a 1440 x 900 screen with both columns ending together", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  // the pages with the longest Opens and Saves rows (owner, 2026-11-13)
  for (const app of ['text', 'image', 'doc', 'video', 'audio']) {
    await page.goto(`/apps/${app}`)
    const box = await page.evaluate(() => {
      const r = (s: string) => document.querySelector(s)!.getBoundingClientRect()
      return {
        left: r('.hero-text').bottom,
        right: r('.hero .panel').bottom,
        hero: r('.hero').bottom,
      }
    })
    expect(Math.abs(box.left - box.right), app).toBeLessThanOrEqual(24)
    expect(box.hero, app).toBeLessThanOrEqual(900)
  }
  // "+N more" opens in place, without script
  await page.goto('/apps/text')
  const more = page.locator('.more-chips details').first()
  await expect(more.locator('.chips a').first()).toBeHidden()
  await more.locator('summary').click()
  await expect(more.locator('.chips a').first()).toBeVisible()
})

test("the Open button goes to the app's new link", async ({ page }) => {
  await page.goto('/apps/pdf')
  await expect(page.locator('.hero .btn')).toHaveText('Open PDF')
  await expect(page.locator('.hero .btn')).toHaveAttribute('href', '/#/new/pdf')
  await page.goto('/convert/heic-to-jpg')
  await expect(page.locator('.hero .btn')).toHaveText('Open Image')
  await expect(page.locator('.hero .btn')).toHaveAttribute('href', '/#/new/image')
  await page.goto('/formats/epub')
  await expect(page.locator('.hero .btn')).toHaveAttribute('href', '/#/new/ebook')
})

test('a format page links to its apps and conversions', async ({ page }) => {
  await page.goto('/formats/epub')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('EPUB')
  const apps = page.locator('#apps-h').locator('xpath=ancestor::section')
  await expect(apps.getByRole('link', { name: 'E-book' })).toHaveAttribute('href', '/apps/ebook')
  // every conversion row links to its page
  for (const href of await page
    .locator('.conv a')
    .evaluateAll((a) => a.map((x) => x.getAttribute('href'))))
    expect(href).toMatch(/^\/convert\/[a-z0-9]+-to-[a-z0-9]+$/)
})

test('a conversion page shows steps, kept and changes', async ({ page }) => {
  await page.goto('/convert/heic-to-jpg')
  await expect(page.locator('.steps li')).toHaveCount(4)
  await expect(page.locator('.kc .yes-row').first()).toBeVisible()
  await expect(page.locator('.kc .change-row').first()).toBeVisible()
  await expect(page.locator('.big-pair')).toHaveAttribute('aria-label', 'HEIC to JPG')
  // the other conversions from HEIC, as linked icons (Conversion diagrams)
  await expect(page.locator('.also a[href="/convert/heic-to-png"]')).toBeVisible()
  await expect(page.locator('.also a[href="/convert/heic-to-jpg"]')).toHaveCount(0)
  // the same intro cards under every hero, and no privacy block of its own
  await expect(page.locator('.glad-cards li')).toHaveCount(4)
  await expect(page.locator('.sec-privacy, .privacy')).toHaveCount(0)
})

test("the conversion map highlights a format's targets as links and clears with Escape", async ({
  page,
}) => {
  await page.goto('/convert')
  const map = page.locator('[data-cmap]')
  await expect(map).toBeVisible()
  const png = map.locator('button[data-ext="png"]')
  // by keyboard: focus, Enter
  await png.focus()
  await page.keyboard.press('Enter')
  await expect(png).toHaveAttribute('aria-pressed', 'true')
  await expect(map.locator('.cmap-live')).toContainText('PNG converts to')
  const link = map.locator('.cmap-node[data-ext="jpg"] a.cmap-go')
  await expect(link).toHaveAttribute('href', '/convert/png-to-jpg')
  await expect(link).toHaveAttribute('aria-label', 'PNG to JPG')
  const arrows = await map.locator('.cmap-arrows path.a').count()
  expect(arrows).toBe(await map.locator('a.cmap-go').count())
  expect(arrows).toBeGreaterThan(1)
  // a format it does not convert to is dimmed and not a link
  await expect(map.locator('.cmap-node[data-ext="mp3"] a')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(png).toHaveAttribute('aria-pressed', 'false')
  await expect(png).toBeFocused()
  await expect(map.locator('a.cmap-go')).toHaveCount(0)
  await expect(map.locator('.cmap-arrows path.a')).toHaveCount(0)
  // a click chooses, a second click on the same format clears
  await map.locator('button[data-ext="docx"]').click()
  await expect(map.locator('.cmap-node[data-ext="pdf"] a.cmap-go')).toHaveAttribute(
    'href',
    '/convert/docx-to-pdf',
  )
  await map.locator('button[data-ext="docx"]').click()
  await expect(map.locator('a.cmap-go')).toHaveCount(0)
})

test('without script the conversion map is hidden and the lists remain', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto('/convert')
  await expect(page.locator('[data-cmap]')).toBeHidden()
  await expect(page.locator('.conv a[href="/convert/png-to-jpg"]')).toBeVisible()
  await context.close()
})

test('a format page draws its conversions as linked icons', async ({ page }) => {
  await page.goto('/formats/png')
  const boxes = page.locator('.cdia .cdia-box')
  await expect(boxes).toHaveCount(2)
  await expect(boxes.first().locator('a[href="/convert/jpg-to-png"]')).toBeVisible()
  await expect(boxes.last().locator('a[href="/convert/png-to-jpg"]')).toBeVisible()
  await expect(page.locator('.cdia .cdia-arrow')).toHaveCount(2)
  // stacked on a phone, still without sideways scrolling
  await page.setViewportSize({ width: 360, height: 800 })
  const [a, b] = await boxes.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top))
  expect(b!).toBeGreaterThan(a!)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('the knowledge pages follow the theme switch', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/apps/ebook')
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  const light = await bg()
  await page.locator('#theme-button').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await bg()).not.toBe(light)
  // the choice is the main site's: it holds on the next page
  await page.goto('/formats/epub')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

test('no knowledge page scrolls sideways at 390 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const path of [
    '/knowledge',
    '/apps',
    '/formats',
    '/convert',
    '/apps/pdf',
    '/apps/ebook',
    '/formats/epub',
    '/convert/heic-to-jpg',
    '/convert/docx-to-pdf',
    '/de/apps/pdf',
  ]) {
    await page.goto(path)
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(wide, path).toBeLessThanOrEqual(0)
  }
})

test('the language menu opens the same page in another language', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/formats/epub')
  await page.locator('#language-button').hover()
  const deutsch = page.locator('#language-list a').filter({ hasText: 'Deutsch' })
  await expect(deutsch).toHaveAttribute('href', '/de/formats/epub')
  await deutsch.click()
  await expect(page).toHaveURL(/\/de\/formats\/epub$/)
  await expect(page.locator('html')).toHaveAttribute('lang', 'de')
  // a fallback page: the English body, the English canonical
  await expect(page.locator('main')).toHaveAttribute('lang', 'en')
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    'https://gladoffice.com/formats/epub',
  )
  // About opens in place
  await page.locator('#about-button').click()
  await expect(page.locator('#about-dialog')).toBeVisible()
})

test('a knowledge page makes no request to another origin', async ({ page }) => {
  const foreign = await guard(page)
  for (const path of ['/knowledge', '/apps/pdf', '/formats/epub', '/convert/docx-to-pdf']) {
    await page.goto(path, { waitUntil: 'load' })
    await page.evaluate(() => document.fonts.ready)
  }
  expect(foreign).toEqual([])
})

test('the JSON-LD of each page type parses and names its type', async ({ page }) => {
  for (const [path, type] of [
    ['/apps/pdf', 'SoftwareApplication'],
    ['/formats/epub', 'TechArticle'],
    ['/convert/heic-to-jpg', 'HowTo'],
    ['/apps', 'CollectionPage'],
    ['/knowledge', 'CollectionPage'],
  ] as const) {
    await page.goto(path)
    const blocks = await page
      .locator('script[type="application/ld+json"]')
      .evaluateAll((s) => s.map((x) => x.textContent ?? ''))
    expect(blocks, path).toHaveLength(1)
    const graph = JSON.parse(blocks[0]!)['@graph'] as { '@type': string }[]
    const types = graph.map((n) => n['@type'])
    expect(types, path).toContain('BreadcrumbList')
    expect(types, path).toContain(type)
  }
})
