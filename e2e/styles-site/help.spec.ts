// SPDX-License-Identifier: Apache-2.0
// The Help site in a browser (docs/spec/help-site.md, Acceptance), against
// dist-help (help.config.ts).
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator } from '@playwright/test'
import { outsideRequests, test } from './guard'

test('an app page shows its hero, features, conversions and FAQ', async ({ page }) => {
  await page.goto('/help/apps/pdf')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Edit, sign and convert PDFs')
  // the GladOffice intro: a lead and four cards, no privacy section of its own (owner, 2026-11-13)
  await expect(page.locator('.glad-line')).toContainText(
    'GladOffice is a free and open-source office suite that runs in your browser.',
  )
  await expect(page.locator('.glad-cards li')).toHaveCount(4)
  await expect(page.locator('.glad-cards li').first()).toContainText('Nothing leaves your device')
  await expect(page.locator('.sec-privacy')).toHaveCount(0)
  const { features } = JSON.parse(
    readFileSync(
      join(__dirname, '../../apps/styles-site/src/help/content/en/apps/pdf.json'),
      'utf8',
    ),
  ) as { features: { title: string }[] }
  await expect(page.locator('.feat h3')).toContainText(features.map((f) => f.title))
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
    await page.goto(`/help/apps/${app}`)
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
  await page.goto('/help/apps/text')
  const more = page.locator('.more-chips details').first()
  await expect(more.locator('.chips a').first()).toBeHidden()
  await more.locator('summary').click()
  await expect(more.locator('.chips a').first()).toBeVisible()
})

test("the Open button goes to the app's new link", async ({ page }) => {
  await page.goto('/help/apps/pdf')
  await expect(page.locator('.hero .btn')).toHaveText('Open PDF')
  await expect(page.locator('.hero .btn')).toHaveAttribute('href', '/#/new/pdf')
  await page.goto('/help/conversions/heic-to-jpg')
  await expect(page.locator('.hero .btn')).toHaveText('Open Image')
  await expect(page.locator('.hero .btn')).toHaveAttribute('href', '/#/new/image')
  await page.goto('/help/formats/epub')
  await expect(page.locator('.hero .btn')).toHaveAttribute('href', '/#/new/ebook')
})

test('a format page links to its apps and conversions', async ({ page }) => {
  await page.goto('/help/formats/epub')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('EPUB')
  const apps = page.locator('#apps-h').locator('xpath=ancestor::section')
  await expect(apps.getByRole('link', { name: 'E-book' })).toHaveAttribute(
    'href',
    '/help/apps/ebook',
  )
  // every conversion row links to its page
  for (const href of await page
    .locator('.conv a')
    .evaluateAll((a) => a.map((x) => x.getAttribute('href'))))
    expect(href).toMatch(/^\/help\/conversions\/[a-z0-9]+-to-[a-z0-9]+$/)
})

test('a right-to-left page keeps extensions left to right and points the conversion arrow at the target', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/ar/help/conversions/heic-to-jpg')
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  // every chip and linked format icon reads `.ext` left to right
  const chips = page.locator('.chips li > a, .chips li > span, .ilinks a')
  expect(await chips.count()).toBeGreaterThan(0)
  for (const direction of await chips.evaluateAll((els) =>
    els.map((e) => getComputedStyle(e).direction),
  ))
    expect(direction).toBe('ltr')
  await expect(page.locator('main code').first()).toHaveCSS('direction', 'ltr')
  // the big pair runs right to left: HEIC on the right, the arrow, JPG on the left, and the
  // arrow is mirrored, so its head (drawn on its end side) is next to JPG
  const pair = await page.locator('.big-pair').evaluate((el) => {
    const [from, to] = [...el.querySelectorAll('svg')].map((s) => s.getBoundingClientRect())
    const arrow = el.querySelector('.big-arrow')!
    const box = arrow.getBoundingClientRect()
    const head = getComputedStyle(arrow, '::after')
    return {
      from: from!.left + from!.width / 2,
      to: to!.left + to!.width / 2,
      arrow: box.left + box.width / 2,
      scale: getComputedStyle(arrow).scale,
      head: head.right,
    }
  })
  expect(pair.to).toBeLessThan(pair.arrow)
  expect(pair.arrow).toBeLessThan(pair.from)
  expect(pair.scale).toBe('-1 1')
  // the head is at the arrow's right end before the mirror, so at its left end after it
  expect(pair.head).toBe('-16px')
  // the small pair arrows are mirrored too
  const small = page.locator('.pair .gl').first()
  if (await small.count()) await expect(small).toHaveCSS('scale', '-1 1')
  // the English page is not mirrored
  await page.goto('/help/conversions/heic-to-jpg')
  await expect(page.locator('.big-arrow')).toHaveCSS('scale', 'none')
})

test('a conversion page shows steps, kept and changes', async ({ page }) => {
  await page.goto('/help/conversions/heic-to-jpg')
  await expect(page.locator('.steps li')).toHaveCount(3)
  await expect(page.locator('.kc .yes-row').first()).toBeVisible()
  await expect(page.locator('.kc .change-row').first()).toBeVisible()
  await expect(page.locator('.big-pair')).toHaveAttribute('aria-label', 'HEIC to JPG')
  // the other conversions from HEIC, as linked icons (Conversion diagrams)
  await expect(page.locator('.also a[href="/help/conversions/heic-to-png"]')).toBeVisible()
  await expect(page.locator('.also a[href="/help/conversions/heic-to-jpg"]')).toHaveCount(0)
  // the same intro cards under every hero, and no privacy block of its own
  await expect(page.locator('.glad-cards li')).toHaveCount(4)
  await expect(page.locator('.sec-privacy, .privacy')).toHaveCount(0)
})

test("the conversion map highlights a format's targets as links and clears with Escape", async ({
  page,
}) => {
  await page.goto('/help/conversions')
  const map = page.locator('[data-cmap]')
  await expect(map).toBeVisible()
  const png = map.locator('button[data-ext="png"]')
  // by keyboard: focus, Enter
  await png.focus()
  await page.keyboard.press('Enter')
  await expect(png).toHaveAttribute('aria-pressed', 'true')
  await expect(map.locator('.cmap-live')).toContainText('PNG converts to')
  const link = map.locator('.cmap-node[data-ext="jpg"] a.cmap-go')
  await expect(link).toHaveAttribute('href', '/help/conversions/png-to-jpg')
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
    '/help/conversions/docx-to-pdf',
  )
  await map.locator('button[data-ext="docx"]').click()
  await expect(map.locator('a.cmap-go')).toHaveCount(0)
})

test('the conversion map keeps dimmed chips opaque and draws no arrow inside a box', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/help/conversions')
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
  expect(own).toBeGreaterThanOrEqual(3)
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
  await page.goto('/help/conversions')
  const map = page.locator('[data-cmap]')
  const docx = map.locator('button[data-ext="docx"]')
  await docx.tap()
  await expect(docx).toHaveAttribute('aria-pressed', 'true')
  await expect(map.locator('.cmap-arrows path.a')).toHaveCount(0)
  // the list follows the chosen box, its links are the conversion pages
  const list = map.locator('.cmap-list')
  await expect(list).toBeVisible()
  await expect(list.locator('a[href="/help/conversions/docx-to-pdf"]')).toBeVisible()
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

test('the GladOffice intro shows its four points under the hero on a desktop and at the end on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const path of ['/help', '/help/apps', '/help/conversions', '/help/formats/pdf']) {
    await page.goto(path)
    const glad = page.locator('.glad')
    expect((await glad.boundingBox())!.height, path).toBeLessThanOrEqual(360)
    // right under the hero
    expect(
      await glad.evaluate((g) => g.previousElementSibling?.classList.contains('hero')),
      path,
    ).toBe(true)
    // open by default: every card's line is on screen, the four in one row
    const lines = page.locator('.glad-cards li span')
    await expect(lines).toHaveCount(4)
    const tops = new Set<number>()
    for (const box of await lines.evaluateAll((els) =>
      els.map((e) => {
        const r = e.closest('li')!.getBoundingClientRect()
        return { h: e.getBoundingClientRect().height, top: Math.round(r.top) }
      }),
    )) {
      expect(box.h, path).toBeGreaterThan(20)
      tops.add(box.top)
    }
    expect(tops.size, path).toBe(1)
  }
  // the hub opens on its ways in, beside the h1: apps, formats, conversions and Guides
  // (help-site.md, On the hub and in the menu)
  await page.goto('/help')
  await expect(page.locator('.hero .ways a')).toHaveCount(4)
  // the words, word for word; "Works offline" links to the app's Install page
  await expect(page.locator('.glad-cards li span').first()).toHaveText(
    'Frontend-only, just static files: the whole app runs on your device, so no server ever sees your documents. Everything is local and not uploaded.',
  )
  await expect(page.locator('.glad-cards li').nth(2).locator('a')).toHaveAttribute(
    'href',
    '/#/install',
  )
  await expect(page.locator('.glad-cards li').nth(3)).toContainText('AI only when you connect it')
  await expect(page.locator('.glad-cards li').nth(3)).toContainText('MCP')
  // a phone: after the content, before the end call, with the lines shown
  await page.setViewportSize({ width: 390, height: 844 })
  for (const path of ['/help/conversions/heic-to-jpg', '/help/apps/text', '/help/formats']) {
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

test("the intro's logo sits on its name like the top bar's logo, scaled to the text", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const path of ['/help/apps/pdf', '/zh/help/apps/pdf', '/de/help', '/ja/help/formats/pdf']) {
    await page.goto(path)
    const m = await page.evaluate(async () => {
      await document.fonts.load('700 100px "GladOffice Wordmark"')
      await document.fonts.load('400 100px "GladOffice Wordmark"')
      const bounds = (logo: Element) => {
        const ring = logo.querySelector<SVGCircleElement>('.gladoffice-logo-ring')!
        const box = ring.getBoundingClientRect()
        const stroke = Number(ring.getAttribute('stroke-width')) * ring.getScreenCTM()!.a
        return {
          centre: box.y + box.height / 2,
          right: box.right + stroke / 2,
          diameter: box.width + stroke,
        }
      }
      // the top bar's logo, in screen pixels: the ring, and the name's outline
      const logo = document.querySelector('.shell-bar .gladoffice-logo')!
      const ring = bounds(logo)
      const box = logo.querySelector('.gladoffice-logo-word')!.getBoundingClientRect()
      const bar = {
        centre: ring.centre,
        wordCentre: box.y + box.height / 2,
        wordHeight: box.height,
        diameter: ring.diameter,
        gap: box.left - ring.right,
      }
      // the intro's: the mark's ring on the page, the name's ink from its font
      const link = document.querySelector('.glad-brand')!
      const mark = bounds(link)
      const word = link.querySelector('.gladoffice-wordmark')!
      const size = parseFloat(getComputedStyle(word).fontSize)
      const probe = document.createElement('span')
      probe.style.cssText = 'display:inline-block;width:0;height:0'
      word.append(probe)
      const baseline = probe.getBoundingClientRect().bottom
      probe.remove()
      const ctx = document.createElement('canvas').getContext('2d')!
      const ink = (weight: number, text: string) => {
        ctx.font = `${weight} 1000px "GladOffice Wordmark"`
        const t = ctx.measureText(text)
        return {
          above: (t.actualBoundingBoxAscent / 1000) * size,
          below: (t.actualBoundingBoxDescent / 1000) * size,
          left: (-t.actualBoundingBoxLeft / 1000) * size,
        }
      }
      const glad = ink(700, 'Glad')
      const office = ink(400, 'Office')
      const above = Math.max(glad.above, office.above)
      const below = Math.max(glad.below, office.below)
      const wordBox = word.getBoundingClientRect()
      const line = document.querySelector('.glad-line')!
      return {
        bar,
        scale: (above + below) / bar.wordHeight,
        markCentre: mark.centre,
        wordCentre: baseline - (above - below) / 2,
        diameter: mark.diameter,
        gap: wordBox.left + glad.left - mark.right,
        line: {
          height: line.getBoundingClientRect().height,
          lineHeight: parseFloat(getComputedStyle(line).lineHeight),
        },
      }
    })
    // the mark is centred on the name as in the top bar (its ring on the name's ink), the ring
    // and the gap are the top bar's, scaled by the name's size; the line keeps its height
    expect(Math.abs(m.markCentre - m.wordCentre), path).toBeLessThanOrEqual(1)
    expect(Math.abs(m.bar.centre - m.bar.wordCentre) * m.scale, path).toBeLessThanOrEqual(1)
    expect(Math.abs(m.diameter - m.bar.diameter * m.scale), path).toBeLessThanOrEqual(1)
    expect(Math.abs(m.gap - m.bar.gap * m.scale), path).toBeLessThanOrEqual(1)
    expect(m.line.height, path).toBeLessThanOrEqual(m.line.lineHeight + 0.5)
  }
})

test('the GladOffice intro collapses to one line and remembers it', async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/help/apps/pdf')
  const toggle = page.locator('.glad-toggle')
  const cards = page.locator('#glad-cards')
  await expect(toggle).toBeVisible()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(toggle).toHaveAttribute('aria-controls', 'glad-cards')
  await expect(toggle).toHaveAccessibleName('Show or hide the details')
  expect(await toggle.evaluate((b) => getComputedStyle(b).cursor)).toBe('pointer')
  // folded: the lead line alone
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(cards).toBeHidden()
  expect((await page.locator('.glad').boundingBox())!.height).toBeLessThanOrEqual(100)
  expect(await page.evaluate(() => localStorage.getItem('gladoffice.help.intro'))).toBe('closed')
  // remembered on the next page, folded before the first paint
  await page.goto('/help/formats/epub')
  expect(await page.evaluate(() => document.documentElement.classList.contains('glad-min'))).toBe(
    true,
  )
  await expect(page.locator('#glad-cards')).toBeHidden()
  await expect(page.locator('.glad-toggle')).toHaveAttribute('aria-expanded', 'false')
  // by keyboard: a real button, with a visible focus
  await page.locator('.glad-toggle').focus()
  expect(
    await page.locator('.glad-toggle').evaluate((b) => getComputedStyle(b).outlineStyle),
  ).not.toBe('none')
  await page.keyboard.press('Enter')
  await expect(page.locator('#glad-cards')).toBeVisible()
  await expect(page.locator('.glad-toggle')).toHaveAttribute('aria-expanded', 'true')
  expect(await page.evaluate(() => localStorage.getItem('gladoffice.help.intro'))).toBe('open')
  // without script: open, and no button that cannot work
  const context = await browser.newContext({ javaScriptEnabled: false })
  const plain = await context.newPage()
  await plain.goto('/help/apps/pdf')
  await expect(plain.locator('#glad-cards li').first()).toBeVisible()
  await expect(plain.locator('.glad-toggle')).toBeHidden()
  await context.close()
})

test("a format hero fits a 1440 x 900 screen and a conversion's glance lines up with its pair", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const ext of ['pdf', 'yaml', 'heic', 'docx', 'epub']) {
    await page.goto(`/help/formats/${ext}`)
    const r = await page.evaluate(() => {
      const b = (s: string) => document.querySelector(s)!.getBoundingClientRect()
      return { hero: b('.hero').bottom, text: b('.hero-text').top, panel: b('.hero .panel').top }
    })
    expect(r.hero, ext).toBeLessThanOrEqual(900)
    expect(Math.abs(r.text - r.panel), ext).toBeLessThanOrEqual(4)
  }
  for (const pair of ['heic-to-jpg', 'md-to-docx', 'docx-to-pdf']) {
    await page.goto(`/help/conversions/${pair}`)
    const r = await page.evaluate(() => {
      const b = (s: string) => document.querySelector(s)!.getBoundingClientRect()
      return { pair: b('.big-pair').top, glance: b('.hero .panel').top }
    })
    expect(Math.abs(r.pair - r.glance), pair).toBeLessThanOrEqual(4)
  }
})

test('long pages have jump links to their sections', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/help/conversions')
  const jumps = page.locator('nav.jumps a')
  expect(await jumps.count()).toBeGreaterThan(10)
  // after the map, before the first list (owner, 2026-11-16)
  expect(
    await page.evaluate(() => {
      const nav = document.querySelector('nav.jumps')!
      const map = document.querySelector('[data-cmap]')!
      const list = document.querySelector('details.cgroup')!
      const after = (a: Element, b: Element) =>
        Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
      return after(map, nav) && after(nav, list) && !nav.closest('.hero')
    }),
  ).toBe(true)
  for (const href of await jumps.evaluateAll((a) => a.map((x) => x.getAttribute('href')!)))
    await expect(page.locator(href), href).toHaveCount(1)
  // the map's box headings lead to the same lists
  await expect(page.locator('.cmap-box h3 a[href="#c-picture"]')).toHaveCount(1)
  // on a phone the lists fold, all but the first; a jump link opens its list
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/help/conversions')
  await expect(page.locator('details.cgroup[open]')).toHaveCount(1)
  await page.locator('nav.jumps a[href="#c-picture"]').click()
  await expect(page.locator('details.cgroup:has(#c-picture)')).toHaveAttribute('open', '')
  // a format page: its sections in order; its conversion lists folded under the map
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/help/formats/pdf')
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
  await page.goto('/help/formats/heic')
  // related: formats only on a format page, apps only on an app page (owner, 2026-11-16)
  await expect(page.locator('#rel-h')).toHaveText('Related formats')
  for (const href of await page
    .locator('#rel-h + .rel a')
    .evaluateAll((a) => a.map((x) => x.getAttribute('href')!)))
    expect(href).toMatch(/^\/help\/formats\//)
  await page.goto('/help/apps/pdf')
  await expect(page.locator('#rel-h')).toHaveText('Related apps')
  for (const href of await page
    .locator('#rel-h + .rel a')
    .evaluateAll((a) => a.map((x) => x.getAttribute('href')!)))
    expect(href).toMatch(/^\/help\/apps\//)
})

test('the formats index filters by name, extension and category', async ({ page, browser }) => {
  await page.goto('/help/formats')
  const search = page.getByRole('searchbox', { name: 'Find a format' })
  const category = page.getByRole('combobox', { name: 'Category' })
  const shown = page.locator('.rel li:visible')
  const all = await page.locator('.rel li').count()
  await expect(shown).toHaveCount(all)
  // by extension, with another spelling and a dot: JPG by its spelling `jpeg`, and JPEG XL,
  // whose name holds the word
  await search.fill('.jpeg')
  await expect(shown).toHaveCount(2)
  await expect(page.locator('.rel li:visible a[href="/help/formats/jpg"]')).toHaveCount(1)
  await expect(page.locator('.rel li:visible a[href="/help/formats/jxl"]')).toHaveCount(1)
  await expect(page.locator('.ffilter-count')).toHaveText(`2 of ${all} formats`)
  // by name
  await search.fill('office open xml')
  expect(await shown.count()).toBeGreaterThanOrEqual(2)
  await expect(page.locator('.rel li:visible a[href="/help/formats/docx"]')).toHaveCount(1)
  // by the category's name; empty categories hide
  await search.fill('e-books')
  await expect(page.locator('.rel li:visible a[href="/help/formats/epub"]')).toHaveCount(1)
  await expect(page.locator('section:has(#c-picture)')).toBeHidden()
  await search.fill('nothing like this')
  await expect(shown).toHaveCount(0)
  await expect(page.locator('.ffilter-count')).toHaveText('No format matches.')
  // the category menu, alone and with a search
  await search.fill('')
  await category.selectOption('audio')
  await expect(page.locator('.rel li:visible a[href="/help/formats/mp3"]')).toHaveCount(1)
  await expect(page.locator('.rel li:visible a[href="/help/formats/pdf"]')).toHaveCount(0)
  await search.fill('flac')
  await expect(shown).toHaveCount(1)
  await category.selectOption('')
  await search.fill('')
  await expect(shown).toHaveCount(all)
  // without script: the whole list, no filter
  const context = await browser.newContext({ javaScriptEnabled: false })
  const plain = await context.newPage()
  await plain.goto('/help/formats')
  await expect(plain.locator('.ffilter')).toBeHidden()
  await expect(plain.locator('.rel li')).toHaveCount(all)
  await context.close()
})

test('without script the conversion map is hidden and the lists remain', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto('/help/conversions')
  await expect(page.locator('[data-cmap]')).toBeHidden()
  await expect(page.locator('.conv a[href="/help/conversions/png-to-jpg"]')).toBeVisible()
  await context.close()
})

test('the conversion map has its room before its script runs', async ({ page }) => {
  const jumpsTop = () =>
    page.locator('.jumps').evaluate((e) => Math.round(e.getBoundingClientRect().top + scrollY))
  await page.route('**/cmap.*.js', (route) => route.abort())
  await page.goto('/help/conversions')
  await page.evaluate(() => document.fonts.ready)
  await expect(page.locator('[data-cmap]')).toBeHidden()
  const before = await jumpsTop()
  await page.unrouteAll()
  await page.reload()
  await expect(page.locator('[data-cmap]')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  expect(await jumpsTop()).toBe(before)
})

test('on a phone the intro shows only once the page above it is here', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/help/conversions')
  await expect(page.locator('.glad')).toBeVisible()
  // the page as it stands while the rest is still on its way
  await page.route('**/help/conversions', async (route) => {
    const response = await route.fetch()
    const html = await response.text()
    await route.fulfill({ response, body: html.slice(0, html.indexOf('data-cmap')) + '>' })
  })
  await page.reload()
  await expect(page.locator('.glad')).toBeHidden()
})

test('a format page draws its conversions as an interactive map', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/help/formats/png')
  const map = page.locator('[data-cmap]')
  await expect(map).toBeVisible()
  // the page's own format is chosen at once: what it converts to, linked, with arrows
  await expect(map.locator('button[data-ext="png"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(map.locator('.cmap-node[data-ext="jpg"] a.cmap-go')).toHaveAttribute(
    'href',
    '/help/conversions/png-to-jpg',
  )
  await expect(map.locator('.cmap-arrows path.a').first()).toBeAttached()
  // a format that converts to PNG leads to its own conversion page (by keyboard: the sticky
  // top bar may cover the chip)
  await map.locator('button[data-ext="jpg"]').focus()
  await page.keyboard.press('Enter')
  await expect(map.locator('.cmap-node[data-ext="png"] a.cmap-go')).toHaveAttribute(
    'href',
    '/help/conversions/jpg-to-png',
  )
  // only this format's conversions: a format unrelated to PNG is not on its map
  await expect(map.locator('.cmap-node[data-ext="mp3"]')).toHaveCount(0)
  await page.setViewportSize({ width: 360, height: 800 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test("an app page's conversions map links pages and opens the app for the rest", async ({
  page,
}) => {
  await page.goto('/help/apps/image')
  const map = page.locator('#conv-h ~ [data-cmap]')
  await expect(map).toBeVisible()
  await map.locator('button[data-ext="heic"]').focus()
  await page.keyboard.press('Enter')
  await expect(map.locator('.cmap-node[data-ext="jpg"] a.cmap-go')).toHaveAttribute(
    'href',
    '/help/conversions/heic-to-jpg',
  )
  // a conversion without a page of its own opens the app that does it
  for (const href of await map
    .locator('a.cmap-go')
    .evaluateAll((a) => a.map((x) => x.getAttribute('href'))))
    expect(href).toMatch(/^\/help\/conversions\/[a-z0-9]+-to-[a-z0-9]+$|^\/#\/new\/image$/)
  const app = map.locator('a.cmap-app')
  if (await app.count()) await expect(app.first()).toHaveAttribute('href', '/#/new/image')
})

test('the conversion list is collapsed but in the HTML', async ({ page }) => {
  for (const [path, href] of [
    ['/help/formats/png', '/help/conversions/png-to-jpg'],
    ['/help/apps/image', '/help/conversions/heic-to-jpg'],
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
    ['/help/conversions/heic-to-jpg', '/#/convert?to=jpg&from=heic,heif'],
    ['/help/conversions', '/#/convert'],
    ['/help/formats/png', '/#/convert?from=png'],
    ['/help/apps/image', '/#/convert'],
  ] as const) {
    await page.goto(path)
    const link = page.locator('.batch-line a')
    await expect(link).toHaveCount(1)
    await expect(link).toHaveAttribute('href', href)
    await expect(link).toHaveText('Convert many files at once: Batch convert')
  }
})

test('the Help pages follow the theme switch', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/help/apps/ebook')
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  const light = await bg()
  await page.locator('#theme-button').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await bg()).not.toBe(light)
  // the choice is the main site's: it holds on the next page
  await page.goto('/help/formats/epub')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

test('no Help page scrolls sideways at 390 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const path of [
    '/help',
    '/help/apps',
    '/help/formats',
    '/help/conversions',
    '/help/apps/pdf',
    '/help/apps/ebook',
    '/help/formats/epub',
    '/help/conversions/heic-to-jpg',
    '/help/conversions/docx-to-pdf',
    '/de/help/apps/pdf',
  ]) {
    await page.goto(path)
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(wide, path).toBeLessThanOrEqual(0)
  }
})

test("a keyboard page shows each row's Windows and Linux and Mac keys and fits 390 px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  // lib/shortcuts.ts, SHORTCUT_APPS
  const apps = 'doc sheet slides pdf design site movie image svg text music audio subtitles'.split(
    ' ',
  )
  for (const path of apps.map((app) => `/help/shortcuts/${app}`)) {
    expect((await page.goto(path))?.status(), path).toBe(200)
    const tables = page.locator('main table.keys')
    expect(await tables.count(), path).toBeGreaterThan(0)
    await expect(tables.first().locator('thead th'), path).toHaveText([
      'Action',
      'Windows and Linux',
      'Mac',
    ])
    // every row: its name, then one cell of keys per system
    const cells = await tables
      .locator('tbody tr')
      .evaluateAll((rows) => rows.map((row) => row.querySelectorAll(':scope > td').length))
    expect(new Set(cells), path).toEqual(new Set([2]))
    expect(await tables.locator('tbody td kbd').count(), path).toBeGreaterThan(0)
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(wide, path).toBeLessThanOrEqual(0)
  }
  // the two columns are each system's own keys
  await page.goto('/help/shortcuts/doc')
  const both = await page.locator('main table.keys tbody tr').evaluateAll(
    (rows) =>
      rows.filter((row) => {
        const [win, mac] = row.querySelectorAll(':scope > td')
        return win?.textContent?.includes('Ctrl') && mac?.textContent?.includes('⌘')
      }).length,
  )
  expect(both).toBeGreaterThan(0)
})

test('the language menu opens the same page in another language', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/help/formats/epub')
  await page.locator('#language-button').hover()
  const deutsch = page.locator('#language-list a').filter({ hasText: 'Deutsch' })
  await expect(deutsch).toHaveAttribute('href', '/de/help/formats/epub')
  await deutsch.click()
  await expect(page).toHaveURL(/\/de\/help\/formats\/epub$/)
  await expect(page.locator('html')).toHaveAttribute('lang', 'de')
  // a translated page: its own body and canonical (a fallback page's English body and
  // canonical are unit-tested, help.test.ts)
  await expect(page.locator('main')).not.toHaveAttribute('lang', 'en')
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    'https://gladoffice.com/de/help/formats/epub',
  )
  // no About dialog: Download & storage is a plain link into the app
  await expect(page.locator('#about-button, #about-dialog, #info-button')).toHaveCount(0)
  await expect(page.locator('#download-button')).toHaveAttribute('href', '/#/install')
})

test('the Help menu opens on hover, focus, keyboard and tap', async ({ page, browser }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/de/help/formats/epub')
  const group = page.locator('.site-nav-group')
  const hub = group.locator('a').first()
  const more = group.locator('.site-nav-more')
  const menu = group.locator('.site-nav-sub')
  await expect(hub).toHaveAttribute('href', '/de/help')
  await expect(more).toHaveAttribute('aria-controls', (await menu.getAttribute('id'))!)
  await expect(menu).toBeHidden()
  const items = menu.locator('a')
  await expect(items.nth(0)).toHaveAttribute('href', '/de/help/apps')
  await expect(items.nth(1)).toHaveAttribute('href', '/de/help/formats')
  await expect(items.nth(2)).toHaveAttribute('href', /^\/de\/help\/conver/)
  await hub.hover()
  await expect(menu).toBeVisible()
  await page.mouse.move(640, 600)
  await expect(menu).toBeHidden()
  // focus: Tab from the hub link reaches the button, then the menu's links
  await hub.focus()
  await expect(menu).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(more).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(items.nth(0)).toBeFocused()
  // Escape closes it and returns focus to the button; Enter opens it again
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(more).toBeFocused()
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('Enter')
  await expect(menu).toBeVisible()
  await expect(more).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Space')
  await expect(menu).toBeHidden()
  // a press outside closes it even while the focus or the hover stays in the group (a tap on
  // the page's text left it open in WebKit, 2026-12-20)
  await page.keyboard.press('Enter')
  await expect(menu).toBeVisible()
  await page.locator('main').dispatchEvent('pointerdown')
  await expect(menu).toBeHidden()
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('Enter')
  await expect(menu).toBeVisible()
  await page.keyboard.press('Space')
  await expect(menu).toBeHidden()
  // a tap opens it, a tap outside closes it, and its targets are touch-sized
  const touch = await browser.newContext({ hasTouch: true, viewport: { width: 1280, height: 800 } })
  try {
    const tablet = await touch.newPage()
    await tablet.goto(page.url())
    const tapMenu = tablet.locator('.site-nav-sub')
    await tablet.locator('.site-nav-more').tap()
    await expect(tapMenu).toBeVisible()
    await expect(tablet.locator('.site-nav-more')).toHaveAttribute('aria-expanded', 'true')
    for (const box of [
      await tablet.locator('.site-nav-more').boundingBox(),
      await tapMenu.locator('a').first().boundingBox(),
    ])
      expect(box!.height).toBeGreaterThanOrEqual(44)
    await tablet.locator('main').tap({ position: { x: 5, y: 5 } })
    await expect(tapMenu).toBeHidden()
  } finally {
    await touch.close()
  }
  // the folded site links' menu lists the three pages under Help, without the button
  // (at 650 px and narrower the site links are rows of the bar's one Menu, shell.md, Header)
  await page.setViewportSize({ width: 800, height: 844 })
  await page.locator('.site-navigation-button').click()
  await expect(items.nth(2)).toBeVisible()
  await expect(more).toBeHidden()
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(wide).toBeLessThanOrEqual(0)
})

/** the alpha of a computed colour: `rgb(…)`, `rgba(…)` or `color(srgb r g b / a)` */
function alphaOf(colour: string): number {
  if (colour === 'transparent') return 0
  const slash = /\/\s*([\d.]+%?)\s*\)/.exec(colour)
  if (slash) return slash[1]!.endsWith('%') ? parseFloat(slash[1]!) / 100 : parseFloat(slash[1]!)
  const parts = /^rgba?\(([^)]*)\)$/.exec(colour)?.[1]?.split(',')
  return parts?.length === 4 ? parseFloat(parts[3]!) : 1
}

// the occasion's theme sheet as the styles site serves it under /styles/t/ (Today's style)
const OCCASION_SHEET =
  ':root{--s-ground:#fdf3d6;--s-surface:#fff8e6;--s-text:#3a2a00;--s-muted:#6b5a2a;--s-primary:#c2410c}'

test("every top-bar dropdown is a solid panel, in both themes, with or without today's theme sheet", async ({
  browser,
}) => {
  for (const sheet of ['missing', 'served'] as const)
    for (const colorScheme of ['light', 'dark'] as const) {
      const context = await browser.newContext({
        colorScheme,
        viewport: { width: 1280, height: 800 },
      })
      try {
        const page = await context.newPage()
        // a Help build served alone has no /styles/t/ sheet: `data-today` is set, the
        // sheet's --s-* colours are not
        if (sheet === 'served')
          await page.route('**/styles/t/**', (route) =>
            route.fulfill({ contentType: 'text/css', body: OCCASION_SHEET }),
          )
        const solid = async (name: string, panel: Locator) => {
          const label = `${name}, ${colorScheme}, sheet ${sheet}`
          await expect(panel, label).toBeVisible()
          await expect(panel, label).toHaveCSS('opacity', '1')
          const look = await panel.evaluate((el) => {
            const cs = getComputedStyle(el)
            return {
              background: cs.backgroundColor,
              filter: cs.backdropFilter || 'none',
              border: cs.borderTopWidth,
              shadow: cs.boxShadow,
            }
          })
          expect(alphaOf(look.background), label).toBe(1)
          expect(look.filter, label).toBe('none')
          expect(look.border, label).toBe('1px')
          expect(look.shadow, label).not.toBe('none')
        }
        await page.goto('/help/formats/epub')
        // the bar the menus hang from is solid too: the page scrolls under it
        const bar = page.locator('header.shell-bar')
        expect(alphaOf(await bar.evaluate((el) => getComputedStyle(el).backgroundColor))).toBe(1)
        // the language menu
        await page.locator('#language-button').hover()
        await solid('language menu', page.locator('#language-list'))
        // the Help menu
        await page.locator('.site-nav-group > a').first().hover()
        await solid('Help menu', page.locator('.site-nav-sub'))
        // the folded menu of site links, and on a phone the bar's one Menu
        await page.setViewportSize({ width: 800, height: 844 })
        await page.locator('.site-navigation-button').click()
        await solid('site links menu', page.locator('.site-nav'))
        await page.setViewportSize({ width: 390, height: 844 })
        await page.locator('#bar-menu-button').click()
        await solid('phone Menu', page.locator('#bar-menu-list'))
      } finally {
        await context.close()
      }
    }
})

test('a Help page makes no request to another origin', async ({ page }) => {
  const foreign = outsideRequests(page, { ours: true })
  for (const path of [
    '/help',
    '/help/apps/pdf',
    '/help/formats/epub',
    '/help/conversions/docx-to-pdf',
  ]) {
    await page.goto(path, { waitUntil: 'load' })
    await page.evaluate(() => document.fonts.ready)
  }
  expect(
    foreign,
    'a production Help build loads its fonts from font0: test the --local-assets build (help.config.ts)',
  ).toEqual([])
})

test('the JSON-LD of each page type parses and names its type', async ({ page }) => {
  for (const [path, type] of [
    ['/help/apps/pdf', 'SoftwareApplication'],
    ['/help/formats/epub', 'TechArticle'],
    ['/help/conversions/heic-to-jpg', 'HowTo'],
    ['/help/apps', 'CollectionPage'],
    ['/help', 'CollectionPage'],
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

test('every guide opens in English and German with its headings, its numbered steps in order and no broken Help link', async ({
  page,
  request,
}) => {
  const content = join(__dirname, '../../apps/styles-site/src/help/content')
  const ids = readdirSync(join(content, 'en/guides')).map((f) => f.replace(/\.json$/, ''))
  expect(ids.length).toBeGreaterThanOrEqual(6)
  const checked = new Set<string>()
  for (const id of ids) {
    for (const lang of ['en', 'de']) {
      // a guide not translated yet is the English page (help-site.md, Languages)
      const file = join(content, lang, 'guides', `${id}.json`)
      const guide = JSON.parse(
        readFileSync(existsSync(file) ? file : join(content, 'en/guides', `${id}.json`), 'utf8'),
      ) as {
        h1: string
        sections?: { h2: string; steps?: { title: string }[] }[]
        faq?: { q: string }[]
      }
      const path = lang === 'en' ? `/help/${id}` : `/${lang}/help/${id}`
      expect((await page.goto(path))?.status(), path).toBe(200)
      const main = page.locator('main')
      await expect(main.getByRole('heading', { level: 1 }), path).toHaveText(guide.h1)
      for (const { h2 } of guide.sections ?? []) {
        await expect(
          main.getByRole('heading', { level: 2, name: h2, exact: true }),
          path,
        ).toHaveCount(1)
      }
      // a numbered list per section with steps, its items in the content's order
      const steps = (guide.sections ?? []).filter((s) => s.steps).map((s) => s.steps!)
      const lists = main.locator('ol.steps')
      await expect(lists, path).toHaveCount(steps.length)
      for (const [i, list] of steps.entries())
        await expect(lists.nth(i).locator(':scope > li h3'), path).toHaveText(
          list.map((s) => s.title),
        )
      for (const { q } of guide.faq ?? []) await expect(main, path).toContainText(q)
      const hrefs = await main
        .locator('a[href]')
        .evaluateAll((links) => links.map((a) => a.getAttribute('href')!))
      for (const href of hrefs) {
        if (href.startsWith('#')) {
          await expect(page.locator(`[id="${href.slice(1)}"]`), `${path} ${href}`).toHaveCount(1)
          continue
        }
        // the app's own routes are served by the app's build, not by dist-help
        const target = href.split('#')[0]!
        if (!/^\/([a-z]{2}(-[A-Z]{2})?\/)?help(\/|$)/.test(target) || checked.has(target)) continue
        checked.add(target)
        expect((await request.get(target)).status(), `${path} → ${href}`).toBe(200)
      }
    }
  }
})
