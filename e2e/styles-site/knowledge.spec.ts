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
  await expect(page.locator('#conv-h ~ [data-cmap]')).toBeVisible()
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
  await page.goto('/conversions/heic-to-jpg')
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
    expect(href).toMatch(/^\/conversions\/[a-z0-9]+-to-[a-z0-9]+$/)
})

test('a conversion page shows steps, kept and changes', async ({ page }) => {
  await page.goto('/conversions/heic-to-jpg')
  await expect(page.locator('.steps li')).toHaveCount(3)
  await expect(page.locator('.kc .yes-row').first()).toBeVisible()
  await expect(page.locator('.kc .change-row').first()).toBeVisible()
  await expect(page.locator('.big-pair')).toHaveAttribute('aria-label', 'HEIC to JPG')
  // the other conversions from HEIC, as linked icons (Conversion diagrams)
  await expect(page.locator('.also a[href="/conversions/heic-to-png"]')).toBeVisible()
  await expect(page.locator('.also a[href="/conversions/heic-to-jpg"]')).toHaveCount(0)
  // the same intro cards under every hero, and no privacy block of its own
  await expect(page.locator('.glad-cards li')).toHaveCount(4)
  await expect(page.locator('.sec-privacy, .privacy')).toHaveCount(0)
})

test("the conversion map highlights a format's targets as links and clears with Escape", async ({
  page,
}) => {
  await page.goto('/conversions')
  const map = page.locator('[data-cmap]')
  await expect(map).toBeVisible()
  const png = map.locator('button[data-ext="png"]')
  // by keyboard: focus, Enter
  await png.focus()
  await page.keyboard.press('Enter')
  await expect(png).toHaveAttribute('aria-pressed', 'true')
  await expect(map.locator('.cmap-live')).toContainText('PNG converts to')
  const link = map.locator('.cmap-node[data-ext="jpg"] a.cmap-go')
  await expect(link).toHaveAttribute('href', '/conversions/png-to-jpg')
  await expect(link).toHaveAttribute('aria-label', 'PNG to JPG')
  // an arrow to each target in another box; a target beside it in its own box has its ring only
  const arrows = await map.locator('.cmap-arrows path.a').count()
  const own = await map.locator('.cmap-box:has(button[data-ext="png"]) a.cmap-go').count()
  expect(own).toBeGreaterThan(0)
  expect(arrows).toBe((await map.locator('a.cmap-go').count()) - own)
  expect(arrows).toBeGreaterThan(0)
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
    '/conversions/docx-to-pdf',
  )
  await map.locator('button[data-ext="docx"]').click()
  await expect(map.locator('a.cmap-go')).toHaveCount(0)
})

test('the conversion map keeps dimmed chips opaque and draws no arrow inside a box', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/conversions')
  const map = page.locator('[data-cmap]')
  await map.locator('button[data-ext="docx"]').click()
  const look = await page.evaluate(() => {
    const css = (s: string) => getComputedStyle(document.querySelector(s)!)
    const alpha = (c: string) => (c.startsWith('rgba') ? Number(c.slice(5, -1).split(',')[3]) : 1)
    return {
      dimOpacity: css('.cmap-node[data-ext="mp3"]').opacity,
      dimChip: alpha(css('.cmap-node[data-ext="mp3"] > :first-child').backgroundColor),
      heading: alpha(css('.cmap-box h3').backgroundColor),
      ring: css('.cmap-node[data-ext="pdf"] > :first-child').boxShadow,
    }
  })
  expect(look.dimOpacity).toBe('1')
  expect(look.dimChip).toBe(1)
  expect(look.heading).toBe(1)
  expect(look.ring).toContain('2px')
  // DOC, ODT and RTF sit in DOCX's own box: rings, no arrows
  const targets = await map.locator('a.cmap-go').count()
  const own = await map.locator('.cmap-box:has(button[data-ext="docx"]) a.cmap-go').count()
  expect(own).toBe(3)
  await expect(map.locator('.cmap-arrows path.a')).toHaveCount(targets - own)
})

test('on a phone the conversion map lists the targets under the chosen box and draws no arrows', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  const page = await context.newPage()
  await page.goto('/conversions')
  const map = page.locator('[data-cmap]')
  const docx = map.locator('button[data-ext="docx"]')
  await docx.tap()
  await expect(docx).toHaveAttribute('aria-pressed', 'true')
  await expect(map.locator('.cmap-arrows path.a')).toHaveCount(0)
  // the list follows the chosen box, its links are the conversion pages
  const list = map.locator('.cmap-list')
  await expect(list).toBeVisible()
  await expect(list.locator('a[href="/conversions/docx-to-pdf"]')).toBeVisible()
  expect(
    await list.evaluate((l) =>
      l.previousElementSibling?.contains(document.querySelector('button[data-ext="docx"]')),
    ),
  ).toBe(true)
  // touch targets: 44 px at least
  for (const h of await map
    .locator('.cmap-node > button, .cmap-node > span, .cmap-list a')
    .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height)))
    expect(h).toBeGreaterThanOrEqual(44)
  // boxes of few formats share a row
  const tops = await map
    .locator('.cmap-box')
    .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)))
  expect(new Set(tops).size).toBeLessThan(tops.length)
  await docx.tap()
  await expect(map.locator('.cmap-list')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await context.close()
})

test('the GladOffice intro is compact under the hero on a desktop and at the end on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const path of ['/knowledge', '/apps', '/conversions', '/formats/pdf']) {
    await page.goto(path)
    const glad = page.locator('.glad')
    const box = (await glad.boundingBox())!
    expect(box.height, path).toBeLessThanOrEqual(160)
    // right under the hero
    expect(
      await glad.evaluate((g) => g.previousElementSibling?.classList.contains('hero')),
      path,
    ).toBe(true)
  }
  // the hub opens on its three ways in, beside the h1
  await page.goto('/knowledge')
  await expect(page.locator('.hero .ways a')).toHaveCount(3)
  expect((await page.locator('#common-h').boundingBox())!.y).toBeLessThan(900)
  // a card's line on hover, word for word
  const first = page.locator('.glad-cards li').first()
  const line = first.locator('span')
  await expect(line).toHaveText(
    'Frontend-only, just static files: the whole app runs on your device, so no server ever sees your documents. Everything is local and not uploaded.',
  )
  expect((await line.boundingBox())?.height ?? 0).toBeLessThanOrEqual(1)
  await first.hover()
  expect((await line.boundingBox())!.height).toBeGreaterThan(20)
  await page.mouse.move(0, 0)
  await first.focus()
  expect((await line.boundingBox())!.height).toBeGreaterThan(20)
  // a phone: after the content, before the end call, with the lines shown
  await page.setViewportSize({ width: 390, height: 844 })
  for (const path of ['/conversions/heic-to-jpg', '/apps/text', '/formats']) {
    await page.goto(path)
    const order = await page.evaluate(() => {
      const top = (s: string) => document.querySelector(s)?.getBoundingClientRect().top ?? 0
      const blocks = [...document.querySelectorAll('main > .sec')]
      return {
        glad: top('.glad'),
        lastSec: blocks.at(-1)!.getBoundingClientRect().top,
        end: top('.endcta'),
      }
    })
    expect(order.glad, path).toBeGreaterThan(order.lastSec)
    if (order.end) expect(order.glad, path).toBeLessThan(order.end)
    expect(
      (await page.locator('.glad-cards li span').first().boundingBox())!.height,
    ).toBeGreaterThan(20)
  }
})

test("a format hero fits a 1440 x 900 screen and a conversion's glance lines up with its pair", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const ext of ['pdf', 'yaml', 'heic', 'docx', 'epub']) {
    await page.goto(`/formats/${ext}`)
    const r = await page.evaluate(() => {
      const b = (s: string) => document.querySelector(s)!.getBoundingClientRect()
      return { hero: b('.hero').bottom, text: b('.hero-text').top, panel: b('.hero .panel').top }
    })
    expect(r.hero, ext).toBeLessThanOrEqual(900)
    expect(Math.abs(r.text - r.panel), ext).toBeLessThanOrEqual(4)
  }
  for (const pair of ['heic-to-jpg', 'md-to-docx', 'docx-to-pdf']) {
    await page.goto(`/conversions/${pair}`)
    const r = await page.evaluate(() => {
      const b = (s: string) => document.querySelector(s)!.getBoundingClientRect()
      return { pair: b('.big-pair').top, glance: b('.hero .panel').top }
    })
    expect(Math.abs(r.pair - r.glance), pair).toBeLessThanOrEqual(4)
  }
})

test('long pages have jump links to their sections', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/conversions')
  const jumps = page.locator('.hero .jumps a')
  expect(await jumps.count()).toBeGreaterThan(10)
  for (const href of await jumps.evaluateAll((a) => a.map((x) => x.getAttribute('href')!)))
    await expect(page.locator(href), href).toHaveCount(1)
  // the map's box headings lead to the same lists
  await expect(page.locator('.cmap-box h3 a[href="#c-picture"]')).toHaveCount(1)
  // on a phone the lists fold, all but the first; a jump link opens its list
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/conversions')
  await expect(page.locator('details.cgroup[open]')).toHaveCount(1)
  await page.locator('.hero .jumps a[href="#c-picture"]').click()
  await expect(page.locator('details.cgroup:has(#c-picture)')).toHaveAttribute('open', '')
  // a format page: its sections in order; a long list shows eight and the rest on demand
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/formats/pdf')
  const toc = page.locator('nav.toc a')
  expect(await toc.count()).toBeGreaterThan(3)
  for (const href of await toc.evaluateAll((a) => a.map((x) => x.getAttribute('href')!)))
    await expect(page.locator(href), href).toHaveCount(1)
  const more = page.locator('.conv-more').first()
  await expect(more.locator('summary')).toContainText(/All \d+ conversions/)
  await expect(more.locator('a').first()).toBeHidden()
  // the lists sit under their boxes: the conversions into PDF on the left
  await expect(page.locator('.grid2 > div').first().locator('h3')).toHaveText(
    'Other formats to PDF',
  )
  await expect(page.locator('.cdia-box h3').first()).toHaveText('These become PDF')
  await expect(page.locator('.cdia-box h3').last()).toHaveText('PDF becomes')
  // a one-sided diagram: the box is as wide as its icons
  await page.goto('/formats/heic')
  await expect(page.locator('.cdia.cdia-one')).toHaveCount(1)
  const w = await page.locator('.cdia-box').evaluate((b) => b.getBoundingClientRect().width)
  expect(w).toBeLessThan(500)
  // related, grouped by kind
  const heads = await page.locator('.rel-groups h3').allTextContents()
  expect(heads).toEqual(['Related formats', 'Related conversions', 'Related apps'])
})

test('without script the conversion map is hidden and the lists remain', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto('/conversions')
  await expect(page.locator('[data-cmap]')).toBeHidden()
  await expect(page.locator('.conv a[href="/conversions/png-to-jpg"]')).toBeVisible()
  await context.close()
})

test('a format page draws its conversions as an interactive map', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/formats/png')
  const map = page.locator('[data-cmap]')
  await expect(map).toBeVisible()
  // the page's own format is chosen at once: what it converts to, linked, with arrows
  await expect(map.locator('button[data-ext="png"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(map.locator('.cmap-node[data-ext="jpg"] a.cmap-go')).toHaveAttribute(
    'href',
    '/conversions/png-to-jpg',
  )
  await expect(map.locator('.cmap-arrows path.a').first()).toBeAttached()
  // a format that converts to PNG leads to its own conversion page (by keyboard: the sticky
  // top bar may cover the chip)
  await map.locator('button[data-ext="jpg"]').focus()
  await page.keyboard.press('Enter')
  await expect(map.locator('.cmap-node[data-ext="png"] a.cmap-go')).toHaveAttribute(
    'href',
    '/conversions/jpg-to-png',
  )
  // only this format's conversions: a format unrelated to PNG is not on its map
  await expect(map.locator('.cmap-node[data-ext="mp3"]')).toHaveCount(0)
  await page.setViewportSize({ width: 360, height: 800 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test("an app page's conversions map links pages and opens the app for the rest", async ({
  page,
}) => {
  await page.goto('/apps/image')
  const map = page.locator('#conv-h ~ [data-cmap]')
  await expect(map).toBeVisible()
  await map.locator('button[data-ext="heic"]').focus()
  await page.keyboard.press('Enter')
  await expect(map.locator('.cmap-node[data-ext="jpg"] a.cmap-go')).toHaveAttribute(
    'href',
    '/conversions/heic-to-jpg',
  )
  // a conversion without a page of its own opens the app that does it
  for (const href of await map
    .locator('a.cmap-go')
    .evaluateAll((a) => a.map((x) => x.getAttribute('href'))))
    expect(href).toMatch(/^\/conversions\/[a-z0-9]+-to-[a-z0-9]+$|^\/#\/new\/image$/)
  const app = map.locator('a.cmap-app')
  if (await app.count()) await expect(app.first()).toHaveAttribute('href', '/#/new/image')
})

test('the conversion list is collapsed but in the HTML', async ({ page }) => {
  for (const [path, href] of [
    ['/formats/png', '/conversions/png-to-jpg'],
    ['/apps/image', '/conversions/heic-to-jpg'],
  ] as const) {
    await page.goto(path)
    const list = page.locator('details.conv-more')
    await expect(list).not.toHaveAttribute('open')
    await expect(list.locator(`a[href="${href}"]`)).toBeAttached()
    await expect(list.locator(`a[href="${href}"]`)).toBeHidden()
    await list.locator('summary').click()
    await expect(list.locator(`a[href="${href}"]`)).toBeVisible()
  }
})

test('conversion pages link to Batch convert, prefilled', async ({ page }) => {
  for (const [path, href] of [
    ['/conversions/heic-to-jpg', '/#/convert?to=jpg&from=heic,heif'],
    ['/conversions', '/#/convert'],
    ['/formats/png', '/#/convert?from=png'],
    ['/apps/image', '/#/convert'],
  ] as const) {
    await page.goto(path)
    const link = page.locator('.batch-line a')
    await expect(link).toHaveCount(1)
    await expect(link).toHaveAttribute('href', href)
    await expect(link).toHaveText('Convert many files at once: Batch convert')
  }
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
    '/conversions',
    '/apps/pdf',
    '/apps/ebook',
    '/formats/epub',
    '/conversions/heic-to-jpg',
    '/conversions/docx-to-pdf',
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
  for (const path of ['/knowledge', '/apps/pdf', '/formats/epub', '/conversions/docx-to-pdf']) {
    await page.goto(path, { waitUntil: 'load' })
    await page.evaluate(() => document.fonts.ready)
  }
  expect(foreign).toEqual([])
})

test('the JSON-LD of each page type parses and names its type', async ({ page }) => {
  for (const [path, type] of [
    ['/apps/pdf', 'SoftwareApplication'],
    ['/formats/epub', 'TechArticle'],
    ['/conversions/heic-to-jpg', 'HowTo'],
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
