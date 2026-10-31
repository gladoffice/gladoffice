// SPDX-License-Identifier: Apache-2.0
// The style site in a browser (docs/spec/styles-site.md, Acceptance). Our picture, font and
// thumbnail sites are other origins: their requests are answered empty here, and any request
// to an origin that is not ours fails the test.
import { expect, test, type Page } from '@playwright/test'

const OURS = /^https:\/\/(?:[a-z0-9-]+\.)?gladoffice\.com\//

async function guard(page: Page): Promise<string[]> {
  const foreign: string[] = []
  await page.route('**/*', (route) => {
    const url = route.request().url()
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('data:')) return route.continue()
    if (OURS.test(url)) return route.fulfill({ status: 204, body: '' })
    foreign.push(url)
    return route.abort()
  })
  return foreign
}

test('search finds a style and opens its page', async ({ page }) => {
  const foreign = await guard(page)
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
  await page.goto('/styles/fr/bauhaus')
  await page.getByRole('combobox').fill('woodcut')
  await expect(page.getByRole('option').first()).toBeVisible()
  expect(foreign).toEqual([])
})

test('a template card links to the app with the template and the page language', async ({
  page,
}) => {
  const foreign = await guard(page)
  await page.goto('/styles/ja/woodcut')
  const card = page.locator('.template-use').first()
  const id = await card.getAttribute('data-template')
  // the app is on the same origin (docs/spec/styles-site.md, Addresses)
  await expect(card).toHaveAttribute('href', `/new?template=${id}&lang=ja`)
  await expect(card).toHaveAttribute('target', '_blank')
  await expect(card).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(page.locator('.template-preview').first()).toHaveAttribute(
    'href',
    /^\/\?lang=ja#\/templates\//,
  )
  const count = await page.locator('.template-use').count()
  expect(count).toBeGreaterThan(10)
  expect(foreign).toEqual([])
})

test('a style page reads without JavaScript and switches language', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await guard(page)
  await page.goto('/styles/bauhaus')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Bauhaus/)
  await expect(page.locator('.template-use').first()).toBeVisible()
  // the main site's language menu, a native disclosure of links
  await page.locator('details.language-menu summary').click()
  await page.locator('details.language-menu').getByRole('link', { name: '日本語' }).click()
  await expect(page).toHaveURL(/\/ja\/bauhaus$/)
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja')
  await context.close()
})

test("the theme toggle switches the style's light and dark colours", async ({ page }) => {
  await guard(page)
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

test('pages fit a 320 px wide screen', async ({ page }) => {
  await guard(page)
  await page.setViewportSize({ width: 320, height: 640 })
  for (const path of [
    '/styles/',
    '/styles/zh/woodcut',
    '/styles/bauhaus',
    '/styles/vaporwave',
    '/styles/de/ukiyo-e',
  ]) {
    await page.goto(path)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow, path).toBeLessThanOrEqual(0)
  }
})

/** a style page with a live website preview, and its frame's document */
async function livePreview(page: Page, path = '/styles/vaporwave') {
  await page.goto(path)
  const frame = page.locator('.top-preview.live .frame')
  await frame.scrollIntoViewIfNeeded()
  const content = page.frameLocator('.top-preview.live iframe')
  await expect(content.locator('body')).toBeVisible()
  return { frame, content }
}

test("the preview bar switches the preview's colour scheme", async ({ page }) => {
  await guard(page)
  await page.emulateMedia({ colorScheme: 'light' })
  const { frame, content } = await livePreview(page)
  // the export's own toggle is hidden; the bar's button takes its place
  await expect(content.locator('[data-scheme-toggle]')).toBeHidden()
  const button = frame.locator('[data-preview-scheme]')
  await expect(button).toBeVisible()
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  await expect(button).toHaveCSS('cursor', 'pointer')
  const ground = () =>
    content
      .locator('html')
      .evaluate((html) => getComputedStyle(html).getPropertyValue('--gc-ground').trim())
  await expect(content.locator('html')).toHaveAttribute('data-theme', 'light')
  const light = await ground()
  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await expect(content.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await ground()).not.toBe(light)
  await button.click()
  await expect(content.locator('html')).toHaveAttribute('data-theme', 'light')
  // the bar fits a phone: the name truncates, the buttons stay inside the frame
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/styles/de/vaporwave')
  const bar = page.locator('.frame-bar')
  const box = (await bar.boundingBox())!
  for (const control of ['[data-preview-full]', '[data-preview-scheme]', '.frame-use']) {
    const item = page.locator(`.frame-bar ${control}`)
    if (!(await item.isVisible())) continue
    const b = (await item.boundingBox())!
    expect(b.x + b.width, control).toBeLessThanOrEqual(box.x + box.width)
  }
  // without JavaScript, the buttons are not there
  const context = await page.context().browser()!.newContext({ javaScriptEnabled: false })
  const plain = await context.newPage()
  await plain.goto(page.url())
  await expect(plain.locator('[data-preview-scheme]')).toBeHidden()
  await expect(plain.locator('[data-preview-full]')).toBeHidden()
  await expect(plain.locator('.frame-use')).toBeVisible()
  await context.close()
})

test('the preview language selector swaps the preview and keeps its scheme', async ({ page }) => {
  await guard(page)
  await page.emulateMedia({ colorScheme: 'light' })
  // a French template on a German page: English is shown first
  const { frame, content } = await livePreview(page, '/styles/de/art-nouveau')
  const select = frame.locator('[data-preview-lang]')
  await expect(select).toBeVisible()
  await expect(select).toHaveCSS('cursor', 'pointer')
  await expect(select).toHaveAccessibleName('Sprache der Vorschau')
  await expect(select).toHaveValue('en')
  await expect(content.locator('html')).toHaveAttribute('lang', 'en')
  // the template's own language first, every language in its own name and script
  const options = await select
    .locator('option')
    .evaluateAll((list) => list.map((o) => [(o as HTMLOptionElement).value, o.lang, o.textContent]))
  expect(options[0]).toEqual(['fr', 'fr', 'Français'])
  expect(options).toContainEqual(['ja', 'ja', '日本語'])
  expect(options).toContainEqual(['zh-TW', 'zh-TW', '繁體中文'])
  // the scheme the bar shows stays when another language loads
  await frame.locator('[data-preview-scheme]').click()
  await expect(content.locator('html')).toHaveAttribute('data-theme', 'dark')
  const use = frame.locator('.frame-use')
  await expect(use).toHaveAttribute('href', /lang=de$/)
  await select.selectOption('ja')
  await expect(content.locator('html')).toHaveAttribute('lang', 'ja')
  await expect(content.locator('html')).toHaveAttribute('data-theme', 'dark')
  // "Use this template" opens the app in the chosen translation; the original keeps the page's
  await expect(use).toHaveAttribute('href', /lang=ja$/)
  await select.selectOption('fr')
  await expect(content.locator('html')).toHaveAttribute('lang', 'fr')
  await expect(use).toHaveAttribute('href', /lang=de$/)
  // a page in a language the template has shows that language first
  await page.goto('/styles/ja/art-nouveau')
  await expect(page.locator('[data-preview-lang]')).toHaveValue('ja')
  // on a phone the name truncates first; the selector and the buttons stay in the bar
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/styles/de/art-nouveau')
  const box = (await page.locator('.frame-bar').boundingBox())!
  const name = (await page.locator('.frame-name').boundingBox())!
  const picker = (await page.locator('[data-preview-lang]').boundingBox())!
  expect(picker.width).toBeGreaterThanOrEqual(48)
  expect(name.width).toBeLessThan(picker.width * 2)
  for (const control of ['[data-preview-lang]', '[data-preview-scheme]', '.frame-use']) {
    const b = (await page.locator(`.frame-bar ${control}`).boundingBox())!
    expect(b.x + b.width, control).toBeLessThanOrEqual(box.x + box.width)
  }
  // without JavaScript the frame shows the default language and the selector is hidden
  const context = await page.context().browser()!.newContext({ javaScriptEnabled: false })
  const plain = await context.newPage()
  await plain.goto(page.url())
  await expect(plain.locator('[data-preview-lang]')).toBeHidden()
  await expect(plain.locator('.top-preview.live iframe')).toHaveAttribute(
    'src',
    /\/en\/website-[^/]+\.html$/,
  )
  await context.close()
})

test('the preview goes full screen with its bar and back', async ({ page }) => {
  await guard(page)
  const { frame } = await livePreview(page)
  const button = frame.locator('[data-preview-full]')
  await expect(button).toBeVisible()
  await expect(button).toHaveAccessibleName('Full screen')
  await button.click()
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement?.className ?? ''))
    .toContain('frame')
  await expect(button).toHaveAccessibleName('Exit full screen')
  await expect(frame.locator('.frame-bar')).toBeVisible()
  const size = page.viewportSize()!
  const iframe = (await frame.locator('iframe').boundingBox())!
  expect(iframe.width).toBeGreaterThanOrEqual(size.width - 1)
  expect(iframe.y + iframe.height).toBeGreaterThanOrEqual(size.height - 1)
  await button.click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
  await expect(button).toHaveAccessibleName('Full screen')
  // leaving another way (Esc in a real browser) updates the button too
  await button.click()
  await expect(button).toHaveAccessibleName('Exit full screen')
  await page.evaluate(() => document.exitFullscreen())
  await expect(button).toHaveAccessibleName('Full screen')
})

test('a top picture opens the lightbox; next, previous, Esc, ✕ and a click outside work', async ({
  page,
}) => {
  await guard(page)
  await page.goto('/styles/woodcut')
  const links = page.locator('.top-pictures a.pic-open')
  const count = await links.count()
  expect(count).toBeGreaterThan(1)
  const hrefs = await links.evaluateAll((all) => all.map((a) => (a as HTMLAnchorElement).href))
  // a composition may hide a picture from the strip (the poster's landscape); the lightbox
  // still steps through all of them
  const shownAt: number[] = []
  for (let i = 0; i < count; i++) if (await links.nth(i).isVisible()) shownAt.push(i)
  const [a, b] = shownAt as [number, number]
  const dialog = page.locator('dialog.lightbox')
  const picture = dialog.locator('.lb-img')
  const shown = () => picture.evaluate((img) => (img as HTMLImageElement).src)
  await links.nth(a).click()
  await expect(dialog).toBeVisible()
  await expect(page).toHaveURL(/\/woodcut$/)
  expect(await shown()).toBe(hrefs[a])
  await expect(dialog.locator('.lb-count')).toHaveText(`${a + 1} / ${count}`)
  await expect(dialog.locator('.lb-close')).toBeFocused()
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe(
    'hidden',
  )
  const next = dialog.getByRole('button', { name: 'Next picture' })
  const previous = dialog.getByRole('button', { name: 'Previous picture' })
  await next.click()
  expect(await shown()).toBe(hrefs[(a + 1) % count])
  await previous.click()
  await previous.click()
  expect(await shown()).toBe(hrefs[(a + count - 1) % count])
  await page.keyboard.press('ArrowRight')
  expect(await shown()).toBe(hrefs[a])
  // wrapping round both ways
  for (let i = 0; i < count; i++) await page.keyboard.press('ArrowLeft')
  expect(await shown()).toBe(hrefs[a])
  await page.keyboard.press('ArrowLeft')
  expect(await shown()).toBe(hrefs[(a + count - 1) % count])
  // Esc closes and focus returns to the picture that opened it
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(links.nth(a)).toBeFocused()
  // ✕
  await links.nth(b).click()
  await expect(dialog).toBeVisible()
  expect(await shown()).toBe(hrefs[b])
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toBeHidden()
  await expect(links.nth(b)).toBeFocused()
  // a click outside the picture
  await links.nth(a).click()
  await expect(dialog).toBeVisible()
  await page.mouse.click(5, (page.viewportSize()!.height * 2) / 5)
  await expect(dialog).toBeHidden()
  // a click on the picture itself keeps it open
  await links.nth(a).click()
  await picture.click()
  await expect(dialog).toBeVisible()
  await expect(links.nth(a)).toHaveCSS('cursor', 'pointer')
  await page.keyboard.press('Escape')
  // without JavaScript the picture is a link to the full picture
  expect(hrefs[0]).toMatch(/woodcut--[a-z]+\.webp$/)
})

// --- Home's browser (Browsing the styles) ---------------------------------------------------

/** Home with its browser running */
async function browser(page: Page, path = '/styles/') {
  await page.goto(path)
  await expect(page.locator('.browse')).toBeVisible()
  await expect(page.locator('.browse-static')).toBeHidden()
}
const cards = (page: Page) => page.locator('.browse .style-card')
const total = async (page: Page) =>
  ((await (await page.request.get('/styles/browse-en.json')).json()) as unknown[]).length

test('a filter narrows the styles and Back restores them', async ({ page }) => {
  const foreign = await guard(page)
  await browser(page)
  const all = await total(page)
  await expect(page.locator('.browse-count')).toHaveText(`${all.toLocaleString('en')} styles`)
  await expect(cards(page)).toHaveCount(48)
  // the header's search gives way to the browser's
  await expect(page.locator('.bar .search')).toBeHidden()
  await page.locator('.browse .family-tab', { hasText: 'Painting' }).click()
  await expect(page).toHaveURL(/\/\?family=painting$/)
  await expect(page.locator('.browse .family-tab', { hasText: 'Painting' })).toHaveAttribute(
    'aria-current',
    'true',
  )
  const painting = Number((await page.locator('.browse-count').textContent())!.match(/\d+/)![0])
  expect(painting).toBeLessThan(all)
  await expect(page.locator('.browse .family h2')).toHaveText(['Painting'])
  // a sub-category, then an era
  await page.locator('select[data-filter="sub"]').selectOption('east-asian-painting')
  await expect(page).toHaveURL(/family=painting&sub=east-asian-painting$/)
  const sub = await cards(page).count()
  expect(sub).toBeLessThan(painting)
  await page.locator('select[data-filter="complexity"]').selectOption('1')
  await expect(page).toHaveURL(/sub=east-asian-painting&complexity=1$/)
  expect(await cards(page).count()).toBeLessThanOrEqual(sub)
  // a mood axis
  await page.goto('/styles/?family=painting')
  await expect(page.locator('.browse')).toBeVisible()
  const before = await cards(page).count()
  await page.locator('[data-axis="luminance"] input').fill('2')
  await expect(page).toHaveURL(/mood=luminance:2/)
  expect(await cards(page).count()).toBeLessThan(before)
  // Back, Back: the filters come off in order
  await page.goBack()
  await expect(page).toHaveURL(/\/\?family=painting$/)
  await expect(page.locator('[data-axis="luminance"] input')).toHaveValue('0')
  await expect(cards(page)).toHaveCount(before)
  // clearing goes back to the static page's address
  await page.getByRole('button', { name: 'Clear filters' }).first().click()
  await expect(page).toHaveURL(/\/$/)
  await expect(cards(page)).toHaveCount(48)
  // every control has a pointer cursor
  for (const control of [
    'select[data-filter="era"]',
    '.browse .family-tab',
    '[data-axis="era"] input',
  ])
    await expect(page.locator(control).first()).toHaveCSS('cursor', 'pointer')
  expect(foreign).toEqual([])
})

test('the home search box finds styles by name', async ({ page }) => {
  await guard(page)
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
  await browser(page, '/styles/fr/?q=woodcut')
  await expect(page.getByRole('searchbox')).toHaveValue('woodcut')
  expect(await cards(page).count()).toBeGreaterThan(0)
})

test('the pager moves through the pages', async ({ page }) => {
  await guard(page)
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
  // a filtered list pages in the query
  await browser(page, '/styles/?family=crafts-folk')
  await page.locator('.browse .pager').getByRole('link', { name: 'Page 2', exact: true }).click()
  await expect(page).toHaveURL(/\?family=crafts-folk&page=2$/)
  await expect(cards(page)).toHaveCount(48)
  // changing a filter goes back to page 1
  await page.locator('select[data-filter="complexity"]').selectOption('5')
  await expect(page).toHaveURL(/\?family=crafts-folk&complexity=5$/)
})

test('a shared address opens with its filters selected', async ({ page }) => {
  await guard(page)
  await browser(
    page,
    '/styles/zh/?family=art-movements&era=1920s-1930s&complexity=4&mood=boldness:1',
  )
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hans')
  await expect(page.locator('.browse .family-tab[aria-current="true"]')).toContainText('艺术流派')
  await expect(page.locator('select[data-filter="era"]')).toHaveValue('1920s-1930s')
  await expect(page.locator('select[data-filter="complexity"]')).toHaveValue('4')
  await expect(page.locator('[data-axis="boldness"] input')).toHaveValue('1')
  // the picker's own labels, in the page's language
  await expect(
    page.locator('.browse-field', { has: page.locator('[data-filter="era"]') }),
  ).toContainText('年代')
  expect(await cards(page).count()).toBeGreaterThan(0)
  // a stale value is dropped; a family link with the static page's anchor lands filtered
  await browser(page, '/styles/page/2?family=painting&era=nope#f-painting')
  await expect(page).toHaveURL(/\/\?family=painting$/)
  // on a phone the panel is open when the address holds filters
  await page.setViewportSize({ width: 360, height: 740 })
  await browser(page, '/styles/?use=business&complexity=2')
  await expect(page.locator('.browse-panel')).toBeVisible()
  await expect(page.locator('.browse-toggle')).toHaveAttribute('aria-expanded', 'true')
})

test('without JavaScript the static pages link every style', async ({ browser: b }) => {
  const context = await b.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await guard(page)
  const all = await total(page)
  const seen = new Set<string>()
  let path: string | null = '/styles/zh/'
  let pages = 0
  while (path) {
    await page.goto(path)
    pages++
    await expect(page.locator('.browse')).toHaveCount(0)
    await expect(page.locator('.browse-static .catalogue')).toBeVisible()
    for (const href of await page
      .locator('.browse-static .style-card')
      .evaluateAll((list) => list.map((a) => a.getAttribute('href'))))
      seen.add(href!)
    path = await page
      .locator('link[rel="next"]')
      .getAttribute('href', { timeout: 1000 })
      .catch(() => null)
    if (path) path = new URL(path).pathname
  }
  expect(pages).toBe(Math.ceil(all / 48))
  expect(seen.size).toBe(all)
  expect([...seen].every((h) => h.startsWith('/styles/zh/'))).toBe(true)
  // the family tabs land on the page where the family starts
  await page.goto('/styles/')
  const tab = page.locator('.families .family-tab', { hasText: 'Photography' })
  await expect(tab).toHaveAttribute(
    'href',
    /^\/styles\/(page\/\d+)?\?family=photography#f-photography$/,
  )
  await tab.click()
  await expect(page.locator('#f-photography')).toBeVisible()
  await context.close()
})

test('on a phone the filters fold behind a button', async ({ page }) => {
  await guard(page)
  await page.setViewportSize({ width: 320, height: 640 })
  await browser(page)
  const panel = page.locator('.browse-panel')
  await expect(panel).toBeHidden()
  const toggle = page.locator('.browse-toggle')
  await expect(toggle).toHaveCSS('cursor', 'pointer')
  await toggle.click()
  await expect(panel).toBeVisible()
  await page.locator('select[data-filter="use"]').selectOption('business')
  await expect(toggle).toContainText('1')
  for (const path of [
    '/styles/',
    '/styles/?use=business',
    '/styles/page/2',
    '/styles/ja/?family=painting',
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

// --- style pages: facts, notes, prompt, similar styles -------------------------------------

test("a style page's facts link to Home with their filter", async ({ page }) => {
  await guard(page)
  await page.goto('/styles/zh/bauhaus')
  const facts = page.locator('.facts a.fact')
  const hrefs = await facts.evaluateAll((list) => list.map((a) => a.getAttribute('href')))
  expect(hrefs).toContain('/styles/zh/?era=1920s-1930s')
  for (const use of ['culture-arts', 'business', 'education'])
    expect(hrefs).toContain(`/styles/zh/?use=${use}`)
  expect(
    hrefs.some((h) =>
      /^\/styles\/zh\/(page\/\d+)?\?family=graphic-design#f-graphic-design$/.test(h!),
    ),
  ).toBe(true)
  await expect(page.locator('.top-family a.top-sub')).toHaveAttribute(
    'href',
    /\?family=graphic-design&sub=[a-z-]+#f-graphic-design$/,
  )
  // a use opens Home with that filter selected
  await page.locator('.facts a.fact[href="/styles/zh/?use=business"]').click()
  await expect(page.locator('.browse')).toBeVisible()
  await expect(page).toHaveURL(/\/zh\/\?use=business$/)
  await expect(page.locator('select[data-filter="use"]')).toHaveValue('business')
  // the family, from the static page where it starts
  await page.goBack()
  await page.locator('.facts a.fact').first().click()
  await expect(page.locator('.browse')).toBeVisible()
  await expect(page).toHaveURL(/\/zh\/\?family=graphic-design$/)
})

test('a style page notes that its defaults and its templates can be changed', async ({ page }) => {
  await guard(page)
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
  await page.goto('/styles/ja/vaporwave')
  await expect(page.locator('.templates-note')).not.toBeEmpty()
})

test('a style page shows its prompt, copies it, and links similar styles', async ({
  page,
  context,
}) => {
  await guard(page)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/styles/woodcut')
  const text = page.locator('.prompt-text')
  await expect(text).toContainText('## Palette')
  const button = page.getByRole('button', { name: 'Copy prompt' })
  await expect(button).toHaveCSS('cursor', 'pointer')
  await button.click()
  await expect(page.locator('[data-prompt-copy]')).toHaveText('Copied')
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toBe(await text.textContent())
  // in French, the French prompt
  await page.goto('/styles/fr/woodcut')
  await expect(page.locator('.prompt-text')).toContainText('## Palette')
  await expect(page.locator('[data-prompt-copy]')).toHaveText('Copier l’instruction')
  // similar styles: eight cards to other style pages
  const similar = page.locator('.similar .style-card')
  await expect(similar).toHaveCount(8)
  await expect(similar.first()).toHaveAttribute('href', /^\/styles\/fr\/[a-z0-9-]+$/)
  // without JavaScript the text is there and the button is not
  const plain = await page.context().browser()!.newContext({ javaScriptEnabled: false })
  const p = await plain.newPage()
  await p.goto('/styles/woodcut')
  await expect(p.locator('.prompt-text')).toBeVisible()
  await expect(p.locator('[data-prompt-copy]')).toBeHidden()
  await plain.close()
})

test('the home page opens with its hero', async ({ page }) => {
  await guard(page)
  await page.goto('/styles/')
  const hero = page.locator('section.home-top')
  await expect(hero.getByRole('heading', { level: 1 })).toContainText(/ways to look/)
  await expect(hero.locator('.home-count')).toHaveText(/^\d{1,2},?\d{3}$/)
  await expect(hero.locator('.home-intro')).toBeVisible()
  const pictures = hero.locator('.wall a.wall-pic')
  expect(await pictures.count()).toBeGreaterThan(6)
  expect(await pictures.count()).toBeLessThanOrEqual(12)
  await expect(pictures.first()).toHaveAttribute('href', /^\/styles\/[a-z0-9-]+$/)
  // above the search box and the filters
  const heroBottom = (await hero.boundingBox())!.y + (await hero.boundingBox())!.height
  expect((await page.locator('#browse-q').boundingBox())!.y).toBeGreaterThanOrEqual(heroBottom - 1)
  // the further pages have a compact heading instead
  await page.goto('/styles/page/2')
  await expect(page.locator('section.home-top-page')).toBeVisible()
  await expect(page.locator('.wall')).toHaveCount(0)
  // and at phone width it fits
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/styles/')
  await expect(page.locator('.wall')).toBeVisible()
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
})

test("the top bar is the main site's: language menu, theme switch, About in place", async ({
  page,
}) => {
  await guard(page)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/styles/zh/woodcut')
  const bar = page.locator('header.shell-bar')
  // the site links, Styles current
  const nav = bar.locator('nav.site-nav')
  await expect(nav.locator('a')).toHaveText([
    '关于',
    '隐私',
    '许可与致谢',
    '风格',
    '打开GladOffice',
  ])
  await expect(nav.locator('[aria-current="page"]')).toHaveAttribute('href', '/styles/zh/')
  await expect(nav.locator('a').first()).toHaveAttribute('href', '/zh/about')
  // the language menu lists the style site's ten languages, each the same page
  await bar.locator('#language-button').hover()
  const languages = bar.locator('#language-list a')
  await expect(languages).toHaveCount(10)
  await expect(languages.filter({ hasText: 'Italiano' })).toHaveAttribute(
    'href',
    '/styles/it/woodcut',
  )
  await page.mouse.move(0, 400)
  // About opens in place
  await bar.locator('#about-button').click()
  await expect(page.locator('#about-dialog')).toBeVisible()
  await expect(page).toHaveURL(/\/styles\/zh\/woodcut$/)
  await page.keyboard.press('Escape')
  await expect(page.locator('#about-dialog')).toBeHidden()
  // the theme switch, stored for the whole origin
  await bar.locator('#theme-button').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await page.evaluate(() => localStorage.getItem('gladoffice-theme'))).toBe('dark')
  await expect(bar.locator('#github-link')).toHaveAttribute('target', '_blank')
})

test('on a wide screen the filters sit in a sidebar beside the results', async ({ page }) => {
  await guard(page)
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
    // it stays in view while the results scroll
    await page.mouse.wheel(0, 2500)
    await expect
      .poll(async () => (await page.locator('.browse-side').boundingBox())!.y)
      .toBeLessThan(40)
  }
})
