// SPDX-License-Identifier: Apache-2.0
// The style site in a browser (docs/spec/styles-site.md, Acceptance). Our picture, font and
// thumbnail sites are other origins: their requests are answered empty here, and any request
// to an origin that is not ours fails the test.
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { LANGS } from '../../packages/i18n/src/index'
import { allowClipboard, clipboardTestOptions } from '../web/helpers'
import { parseGladOfficeFile } from '../../packages/artboard/src/export/gladoffice-file'
import { resolveStyle } from '../../packages/stylepick/src/engine/resolve'
import zhStyles from '../../apps/styles-site/src/i18n/zh'
import zhSite from '../../apps/web/site/zh'
import { brandText } from '../../apps/web/src/wordmark'
import { CATEGORY_ORDER } from '../../apps/styles-site/src/lib/template-groups'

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

// Firefox reads the clipboard through its testing preference, not a permission
test.use(clipboardTestOptions)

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
  await page.locator('header.shell-bar').getByRole('combobox').fill('woodcut')
  await expect(page.getByRole('option').first()).toBeVisible()
  expect(foreign).toEqual([])
})

test('a template card links to its preview and its Use link opens the template', async ({
  page,
}) => {
  const foreign = await guard(page)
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
  await page.goto('/styles/ja/woodcut')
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

test.describe('narrow site pages', () => {
  test.use({ hasTouch: true, contextOptions: { reducedMotion: 'reduce' } })
  for (const width of [320, 280]) {
    test(`pages have no sideways scrolling at ${width} px`, async ({ page }) => {
      await guard(page)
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
        '/styles/zh/woodcut',
        '/styles/rubberhose',
        '/styles/bauhaus',
        '/styles/vaporwave',
        '/styles/de/ukiyo-e',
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
  await guard(page)
  // gaussian-splat's narrow facts column (the screen composition) and prof-law's long
  // German labels overflowed once
  const paths = ['/styles/gaussian-splat', '/styles/prof-law', '/styles/bauhaus']
  for (const lang of ['', 'de/', 'fr/', 'es/', 'it/', 'pt/', 'ja/']) {
    for (const path of paths) {
      const url = path.replace('/styles/', `/styles/${lang}`)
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
  const button = frame.locator('[data-preview-lang]')
  const menu = frame.locator('.frame-lang-list')
  await expect(menu).toHaveAttribute('role', 'menu')
  await expect(menu).toHaveAttribute('aria-label', 'Sprache der Vorschau')
  const item = (lang: string) => menu.locator(`[data-lang="${lang}"]`)
  await expect(button).toBeVisible()
  await expect(button).toHaveCSS('cursor', 'pointer')
  await expect(button).toHaveAccessibleName('Sprache der Vorschau')
  await expect(button).toHaveAttribute('aria-haspopup', 'menu')
  await expect(item('en')).toHaveAttribute('aria-checked', 'true')
  await expect(content.locator('html')).toHaveAttribute('lang', 'en')
  // the template's own language first, every language in its own name and script
  const options = await menu
    .locator('[role="menuitemradio"]')
    .evaluateAll((list) =>
      list.map((o) => [
        (o as HTMLElement).dataset.lang,
        o.getAttribute('lang'),
        o.textContent!.trim(),
      ]),
    )
  expect(options[0]).toEqual(['fr', 'fr', 'Français'])
  expect(options).toContainEqual(['ja', 'ja', '日本語'])
  expect(options).toContainEqual(['zh-TW', 'zh-TW', '繁體中文'])
  // the scheme the bar shows stays when another language loads
  await frame.locator('[data-preview-scheme]').click()
  await expect(content.locator('html')).toHaveAttribute('data-theme', 'dark')
  const use = frame.locator('.frame-use')
  await expect(use).toHaveAttribute('href', /lang=de$/)
  // hovering opens the menu; a click picks a language and closes it
  await button.hover()
  await expect(menu).toBeVisible()
  await expect(button).toHaveAttribute('aria-expanded', 'true')
  await item('ja').click()
  await expect(menu).toBeHidden()
  await expect(content.locator('html')).toHaveAttribute('lang', 'ja')
  await expect(content.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(item('ja')).toHaveAttribute('aria-checked', 'true')
  // "Use this template" opens the app in the chosen translation; the original keeps the page's
  await expect(use).toHaveAttribute('href', /lang=ja$/)
  // the pointer leaving closes it, after a moment
  await page.mouse.move(0, 0)
  await expect(menu).toBeHidden()
  // the keyboard: focus opens it, ArrowDown moves into it on the language shown, Enter picks
  await button.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(button).toBeFocused()
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(button).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(item('ja')).toBeFocused()
  await page.keyboard.press('Home')
  await expect(item('fr')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(menu).toBeHidden()
  await expect(button).toBeFocused()
  await expect(content.locator('html')).toHaveAttribute('lang', 'fr')
  await expect(use).toHaveAttribute('href', /lang=de$/)
  // a page in a language the template has shows that language first
  await page.goto('/styles/ja/art-nouveau')
  await expect(page.locator('.frame-lang-list [data-lang="ja"]')).toHaveAttribute(
    'aria-checked',
    'true',
  )
  // on a phone the name truncates first; the selector and the buttons stay in the bar
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/styles/de/art-nouveau')
  const box = (await page.locator('.frame-bar').boundingBox())!
  const name = (await page.locator('.frame-name').boundingBox())!
  const picker = (await page.locator('[data-preview-lang]').boundingBox())!
  expect(picker.width).toBeGreaterThanOrEqual(32)
  expect(name.width).toBeGreaterThan(0)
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
  await expect(button).toHaveAccessibleName('Full screen (resizable)')
  await button.click()
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement?.className ?? ''))
    .toContain('frame')
  await expect(button).toHaveAccessibleName('Exit full screen')
  await expect(frame.locator('.frame-bar')).toBeVisible()
  // the window starts as large as the room under the bar, 16 px kept on each side
  const size = page.viewportSize()!
  const bar = (await frame.locator('.frame-bar').boundingBox())!
  const iframe = (await frame.locator('iframe').boundingBox())!
  expect(Math.abs(iframe.width - (size.width - 32))).toBeLessThanOrEqual(1)
  expect(Math.abs(iframe.y - (bar.y + bar.height + 16))).toBeLessThanOrEqual(1)
  expect(Math.abs(iframe.y + iframe.height - (size.height - 16))).toBeLessThanOrEqual(1)
  // the colour-scheme button keeps working
  const scheme = frame.locator('[data-preview-scheme]')
  const pressed = await scheme.getAttribute('aria-pressed')
  await scheme.click()
  await expect(scheme).not.toHaveAttribute('aria-pressed', pressed!)
  await button.click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
  await expect(button).toHaveAccessibleName('Full screen (resizable)')
  await expect(frame.locator('[data-preview-width]')).toBeHidden()
  // leaving another way (Esc in a real browser) updates the button too
  await button.click()
  await expect(button).toHaveAccessibleName('Exit full screen')
  await page.evaluate(() => document.exitFullscreen())
  await expect(button).toHaveAccessibleName('Full screen (resizable)')
})

test('the full-screen preview resizes by its right and bottom borders', async ({ page }) => {
  await guard(page)
  const { frame } = await livePreview(page)
  await frame.locator('[data-preview-full]').click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true)
  const iframe = frame.locator('iframe')
  const width = frame.getByRole('slider', { name: 'Preview width' })
  const height = frame.getByRole('slider', { name: 'Preview height' })
  const corner = frame.locator('[data-preview-corner]')
  const sizeBadge = frame.locator('.frame-size')
  await expect(width).toBeVisible()
  await expect(height).toBeVisible()
  await expect(width).toHaveCSS('cursor', 'ew-resize')
  await expect(height).toHaveCSS('cursor', 'ns-resize')
  await expect(corner).toHaveCSS('cursor', 'nwse-resize')
  const full = (await iframe.boundingBox())!
  const maxW = Number(await width.getAttribute('aria-valuemax'))
  const maxH = Number(await height.getAttribute('aria-valuemax'))
  expect(Number(await width.getAttribute('aria-valuenow'))).toBe(maxW)
  expect(Math.abs(full.width - maxW)).toBeLessThanOrEqual(1)

  // drag the right border 100 px in: the window stays centred, so it narrows by 200 px and
  // the border follows the pointer
  const edge = (await width.boundingBox())!
  const [x0, y0] = [edge.x + edge.width / 2, edge.y + edge.height / 2]
  await page.mouse.move(x0, y0)
  await page.mouse.down()
  await page.mouse.move(x0 - 50, y0, { steps: 3 })
  await page.mouse.move(x0 - 100, y0, { steps: 3 })
  await expect(sizeBadge).toBeVisible()
  await expect(sizeBadge).toHaveText(`${maxW - 200} × ${maxH}`)
  await page.mouse.up()
  const narrow = (await iframe.boundingBox())!
  expect(Math.abs(narrow.width - (full.width - 200))).toBeLessThanOrEqual(1)
  expect(Math.abs(narrow.x - (full.x + 100))).toBeLessThanOrEqual(1)
  const moved = (await width.boundingBox())!
  expect(Math.abs(moved.x + moved.width / 2 - (x0 - 100))).toBeLessThanOrEqual(1)

  // the corner changes both
  const c = (await corner.boundingBox())!
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2)
  await page.mouse.down()
  await page.mouse.move(c.x + c.width / 2 - 30, c.y + c.height / 2 - 40, { steps: 4 })
  await page.mouse.up()
  await expect(width).toHaveAttribute('aria-valuenow', String(maxW - 260))
  await expect(height).toHaveAttribute('aria-valuenow', String(maxH - 80))

  // the keyboard: 10 px, Shift 100 px, Home and End
  await width.focus()
  await expect(sizeBadge).toBeVisible()
  await page.keyboard.press('ArrowLeft')
  await expect(width).toHaveAttribute('aria-valuenow', String(maxW - 270))
  await page.keyboard.press('Shift+ArrowRight')
  await expect(width).toHaveAttribute('aria-valuenow', String(maxW - 170))
  await page.keyboard.press('Home')
  await expect(width).toHaveAttribute('aria-valuenow', '320')
  await expect(width).toHaveAttribute('aria-valuetext', '320 px')
  expect(Math.abs((await iframe.boundingBox())!.width - 320)).toBeLessThanOrEqual(1)
  await height.focus()
  await page.keyboard.press('End')
  await expect(height).toHaveAttribute('aria-valuenow', String(maxH))
  await page.keyboard.press('ArrowDown')
  await expect(height).toHaveAttribute('aria-valuenow', String(maxH - 10))

  // a double-click on a border restores the full size
  await width.dblclick()
  await expect(width).toHaveAttribute('aria-valuenow', String(maxW))
  await expect(height).toHaveAttribute('aria-valuenow', String(maxH))
  await page.evaluate(() => document.exitFullscreen())
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
  expect(await frame.locator('.frame-box').evaluate((b) => (b as HTMLElement).style.width)).toBe('')
})

test('on a phone the full-screen preview has no borders', async ({ page }) => {
  await guard(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const { frame } = await livePreview(page)
  await frame.locator('[data-preview-full]').click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true)
  await expect(frame.locator('[data-preview-width]')).toBeHidden()
  await expect(frame.locator('[data-preview-height]')).toBeHidden()
  await expect(frame.locator('[data-preview-corner]')).toBeHidden()
  const iframe = (await frame.locator('iframe').boundingBox())!
  expect(iframe.width).toBeGreaterThanOrEqual(389)
  expect(iframe.y + iframe.height).toBeGreaterThanOrEqual(843)
  await page.evaluate(() => document.exitFullscreen())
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
  const next = dialog.getByRole('button', { name: 'Next image' })
  const previous = dialog.getByRole('button', { name: 'Previous image' })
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
  await expect(page.locator('body.browse-live')).toBeVisible()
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
  await page.locator('select[data-filter="complexity"]').selectOption('1')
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
  // a family's page has its own static pages; a filtered list pages in the query
  await browser(page, '/styles/c/crafts-folk')
  await page.locator('.browse .pager').getByRole('link', { name: 'Page 2', exact: true }).click()
  await expect(page).toHaveURL(/\/c\/crafts-folk\/page\/2$/)
  await expect(cards(page)).toHaveCount(48)
  // changing a filter goes back to page 1
  await page.locator('select[data-filter="complexity"]').selectOption('5')
  await expect(page).toHaveURL(/\/c\/crafts-folk\?complexity=5$/)
})

test('a shared address opens with its filters selected', async ({ page }) => {
  await guard(page)
  await browser(page, '/styles/zh/c/art-movements?era=1920s-1930s&complexity=4&mood=boldness:1')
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
    // the browser's layout with the static list, without its search and filters
    await expect(page.locator('.browse-search')).toBeHidden()
    await expect(page.locator('.browse-panel')).toBeHidden()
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
  // the family tabs link their pages, as with JavaScript
  await page.goto('/styles/')
  const tab = page.locator('.families .family-tab', { hasText: 'Photography' })
  await expect(tab).toHaveAttribute('href', '/styles/c/photography')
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
    '/styles/ja/c/painting',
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
  expect(hrefs).toContain('/styles/zh/c/graphic-design')
  await expect(page.locator('.top-family a.top-sub')).toHaveAttribute(
    'href',
    '/styles/zh/c/graphic-design/modernist-graphic',
  )
  // a use opens Home with that filter selected
  await page.locator('.facts a.fact[href="/styles/zh/?use=business"]').click()
  await expect(page.locator('.browse')).toBeVisible()
  await expect(page).toHaveURL(/\/zh\/\?use=business$/)
  await expect(page.locator('select[data-filter="use"]')).toHaveValue('business')
  // the family opens its page
  await page.goBack()
  await page.locator('.facts a.fact').first().click()
  await expect(page.locator('.browse')).toBeVisible()
  await expect(page).toHaveURL(/\/zh\/c\/graphic-design$/)
})

test("the sidebar opens the chosen family's sub-categories and highlights the current one", async ({
  page,
}) => {
  const foreign = await guard(page)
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
  await page.goto('/styles/zh/?family=painting&sub=east-asian-painting')
  await expect(page).toHaveURL(/\/styles\/zh\/c\/painting\/east-asian-painting$/)
  await expect(page.locator('.sub-tab[aria-current="page"]').first()).toBeAttached()
  expect(foreign).toEqual([])
})

test("a family's chevron shows its sub-categories without choosing it", async ({ page }) => {
  const foreign = await guard(page)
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
  await guard(page)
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
  await guard(page)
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
  await guard(page)
  await page.goto('/styles/zh/c/painting/east-asian-painting')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('东方绘画')
  await expect(page).toHaveTitle(/^东方绘画 · /)
  const crumbs = page.getByRole('navigation', { name: /./ }).filter({ has: page.locator('ol') })
  await expect(crumbs.first().locator('li')).toHaveText(['绘画', '东方绘画'])
  await expect(crumbs.first().locator('a').first()).toHaveAttribute('href', '/styles/zh/c/painting')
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
  await guard(page)
  await page.goto('/styles/zh/ukiyo-e')
  await page.locator('nav.top-family a').first().click()
  await expect(page).toHaveURL(/\/styles\/zh\/c\/printmaking$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('版画与印刷')
  await expect(page).toHaveTitle(/^版画与印刷 · GladOffice$/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    /\/styles\/zh\/c\/printmaking$/,
  )
  // its styles only, in the default order, 48 to a page, and its family current with its
  // sub-categories open
  const rows = (await (await page.request.get('/styles/browse-zh.json')).json()) as string[][]
  const own = rows.filter((r) => r[2]!.startsWith('printmaking/')).map((r) => `/styles/zh/${r[0]}`)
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
  await guard(page)
  // ukiyo-e: the poster composition, a huge name over the landscape
  for (const scheme of ['light', 'dark'] as const)
    for (const width of [1280, 390]) {
      await page.emulateMedia({ colorScheme: scheme })
      await page.setViewportSize({ width, height: 700 })
      await page.goto('/styles/zh/ukiyo-e')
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
  await guard(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/styles/zh/ethiopian-modernism')
  const crumbs = page.locator('nav.crumbs')
  await expect(crumbs.locator('li')).toHaveText(['艺术流派', '各地现代主义', '埃塞俄比亚现代主义'])
  await expect(crumbs.locator('li').last()).toHaveAttribute('aria-current', 'page')
  await expect(crumbs.locator('a').nth(1)).toHaveAttribute(
    'href',
    '/styles/zh/c/art-movements/regional-modernisms',
  )
  // the facts' family field: family › sub-category, both links
  const field = page.locator('.facts > div').first()
  await expect(field.locator('a.fact')).toHaveText(['艺术流派', '各地现代主义'])
  await field.locator('a.fact').nth(1).click()
  await expect(page).toHaveURL(/\/styles\/zh\/c\/art-movements\/regional-modernisms$/)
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
  const doc = parseGladOfficeFile(await readFile((await (await next).path())!, 'utf8'))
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
  const doc = parseGladOfficeFile(await readFile((await (await next).path())!, 'utf8'))
  const style = resolveStyle('bauhaus')
  expect([doc.width, doc.height]).toEqual([525, 300])
  expect(doc.design?.items.colour).toBe(style.items.colour)
  expect(doc.design?.items.fonts).toBe(style.items.fonts)
})

test('templates come by category in a fixed order, ten or five at most each, singles under Other, with See all in the gallery', async ({
  page,
}) => {
  await guard(page)
  await page.goto('/styles/photo-editorial')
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
        `/?lang=en#/templates?category=${category}&style=photo-editorial`,
      )
      await expect(all).not.toHaveAttribute('target', /./)
    } else await expect(all).toHaveCount(0)
  }
  expect(order).not.toContain(-1)
  expect(order).toEqual([...order].sort((a, b) => a - b))
  // its one brochure is under Other, the last group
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
  await page.goto('/styles/ukiyo-e')
  await expect(page.locator('section.templates .template-group')).toHaveCount(0)
  await expect(page.locator('section.templates h4')).toHaveCount(0)
  await expect(page.locator('section.templates .template-cards > li')).toHaveCount(4)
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
  browserName,
}) => {
  await guard(page)
  await allowClipboard(context)
  await page.goto('/styles/woodcut')
  const text = page.locator('.prompt-text')
  await expect(text).toHaveValue(/## Palette/)
  // the island starts when the prompt comes into view
  await text.scrollIntoViewIfNeeded()
  const button = page.getByRole('button', { name: 'Copy prompt' })
  await expect(button).toHaveCSS('cursor', 'pointer')
  await button.click()
  await expect(page.locator('[data-prompt-copy]')).toHaveText('Copied')
  // Playwright's WebKit never lets a page read the clipboard back
  if (browserName !== 'webkit')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await text.inputValue())
  // what Copy copies ends with the design guide (docs/spec/styles-site.md, Prompt, Design guide)
  await expect(text).toHaveValue(/\n## Design guide\n/)
  // Made for Video ends with the motion guide, then the review request (Prompt, Video motion guide)
  const kind = page.locator('.prompt-kind')
  await kind.selectOption('video')
  await expect(text).toHaveValue(
    /\n## Design guide\n[\s\S]*\n## Video motion guide\n\nMotion for a video:/,
  )
  expect((await text.inputValue()).trimEnd()).toMatch(
    /Review line and deliver the fixed version\.$/,
  )
  await kind.selectOption('any')
  await expect(text).not.toHaveValue(/## Video motion guide/)
  // in French, the French prompt
  await page.goto('/styles/fr/woodcut')
  await expect(page.locator('.prompt-text')).toHaveValue(/## Palette/)
  await page.locator('.prompt').scrollIntoViewIfNeeded()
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
  await expect(p.locator('.prompt-text')).toHaveValue(/## Palette/)
  await expect(p.locator('[data-prompt-copy]')).toBeHidden()
  await expect(p.locator('.prompt-lang')).toBeHidden()
  await plain.close()
})

test('the prompt can be edited, restored, and shown in another language or for a kind', async ({
  page,
  context,
  browserName,
}) => {
  const foreign = await guard(page)
  await allowClipboard(context)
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
  if (browserName !== 'webkit')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      `${original}\nMy own line.`,
    )
  await restore.click()
  await expect(text).toHaveValue(original)
  await expect(restore).toBeHidden()
  // another language: all 21 interface languages in menu order (docs/spec/styles-site.md,
  // `the prompt language select lists all 21 languages and shares data buckets`)
  const language = section.getByRole('combobox', { name: 'Language of the prompt' })
  await expect(language).toHaveValue('en')
  await expect(language).toHaveCSS('cursor', 'pointer')
  expect(
    await language
      .locator('option')
      .evaluateAll((list) => list.map((o) => (o as HTMLOptionElement).value)),
  ).toEqual([...LANGS])
  await language.selectOption('ja')
  await expect(text).toHaveValue(/## /)
  await expect(text).not.toHaveValue(original)
  await expect(text).toHaveValue(/[ぁ-んァ-ン一-龯]/)
  // made for a kind: that kind's opening line and page plan (docs/spec/stylepick.md, the
  // `user` prompt: "Design a website in the … style.")
  const kind = section.getByRole('combobox', { name: 'Made for' })
  await expect(kind).toHaveValue('any')
  await language.selectOption('en')
  await expect(text).toHaveValue(original)
  await kind.selectOption('site')
  await expect(text).toHaveValue(/Design a website in the .+ style\./)
  await expect(text).toHaveValue(/The hero as /)
  await kind.selectOption('deck')
  await expect(text).toHaveValue(/Plan the slides/)
  await kind.selectOption('any')
  await expect(text).toHaveValue(original)
  // every page language has its own prompt (docs/spec/styles-site.md, `every page language
  // gets its own prompt frame with the data language`); the choices above are remembered
  // (Remembered options), so forget them first
  await page.evaluate(() => localStorage.removeItem('gladoffice-style-prompt'))
  await page.goto('/styles/de/rubberhose')
  await page.locator('section.prompt').scrollIntoViewIfNeeded()
  await expect(page.locator('[data-prompt-copy]')).toBeVisible()
  await expect(page.locator('.prompt-lang')).toHaveValue('de')
  await page.locator('.prompt-kind').selectOption('poster')
  await expect(page.locator('.prompt-text')).toHaveValue(/Gestalten Sie ein Plakat im Stil /)
  expect(foreign).toEqual([])
})

test('the template, prompt and similar-styles sections come in order with headings of one size', async ({
  page,
}) => {
  await guard(page)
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
  await guard(page)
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

test('the search box keeps its width beside the longest occasion status', async ({ page }) => {
  await guard(page)
  const longest = {
    en: 'engagement-in-science-for-sustainable-development-day',
    fr: 'engagement-in-science-for-sustainable-development-day',
    de: 'engagement-in-science-for-sustainable-development-day',
    es: 'international-day-against-drug-abuse-and-illicit-trafficking',
  }
  for (const [lang, id] of Object.entries(longest))
    for (const width of [1440, 1280, 1024, 900, 768]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto(`/styles/${lang === 'en' ? '' : `${lang}/`}?occasion=${id}`)
      const status = page.locator('.browse-search .occasion-link')
      await expect(status).toBeVisible()
      const box = (await page.locator('#browse-q').boundingBox())!
      expect(box.width, `${lang} ${width}`).toBeGreaterThanOrEqual(239)
      // the status in one line, inside the row
      const link = (await status.boundingBox())!
      expect(link.height, `${lang} ${width}`).toBeLessThanOrEqual(48)
      const row = (await page.locator('.browse-search').boundingBox())!
      expect(link.x + link.width, `${lang} ${width}`).toBeLessThanOrEqual(row.x + row.width + 1)
      // the magnifier sits inside the box, before the text
      const icon = (await page.locator('.browse-q-icon').boundingBox())!
      expect(icon.x).toBeGreaterThan(box.x)
      expect(icon.x + icon.width).toBeLessThan(
        box.x +
          parseFloat(
            await page.locator('#browse-q').evaluate((el) => getComputedStyle(el).paddingLeft),
          ),
      )
    }
})

test('the sticky sidebar and day card show their last item when scrolled to their end', async ({
  page,
}) => {
  await guard(page)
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
  await guard(page)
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
  await guard(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/styles/')
  await expect(page.locator('.wall, .home-intro, .home-count')).toHaveCount(0)
  // one heading for screen readers and search engines, none on screen
  const h1 = page.getByRole('heading', { level: 1 })
  await expect(h1).toHaveCount(1)
  expect((await h1.boundingBox())!.width).toBeLessThanOrEqual(1)
  // the search box and the filters start right under the top bar, no occasion band
  await expect(page.locator('.day-card')).toHaveCount(0)
  const bar = (await page.locator('header.shell-bar').boundingBox())!
  const search = (await page.locator('#browse-q').boundingBox())!
  expect(search.y).toBeLessThan(bar.y + bar.height + 40)
  // not the full width: the occasion status and its calendar icon to its right
  const gear = (await page
    .getByRole('link', { name: /Occasion templates — open the calendar$/ })
    .boundingBox())!
  expect(gear.x).toBeGreaterThan(search.x + search.width)
  expect(Math.abs(gear.y + gear.height / 2 - (search.y + search.height / 2))).toBeLessThan(6)
  // the further pages keep their compact heading
  await page.goto('/styles/page/2')
  await expect(page.locator('section.home-top-page')).toBeVisible()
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
  // the site links (on a phone About and the theme switch follow them)
  await expect(nav.locator('a:not(.site-nav-tool)')).toHaveText([
    zhSite.navAbout,
    zhSite.navPrivacy,
    zhSite.navLicenses,
    zhSite.navStyles,
    zhSite.navKnowledge,
    brandText(zhSite.openApp),
  ])
  await expect(nav.locator('[aria-current="page"]')).toHaveAttribute('href', '/styles/zh/')
  // Knowledge right after Styles (docs/spec/knowledge-site.md, Name)
  await expect(nav.getByRole('link', { name: zhSite.navKnowledge })).toHaveAttribute(
    'href',
    '/zh/knowledge',
  )
  await expect(nav.locator('a').first()).toHaveAttribute('href', '/zh/about')
  // the language menu lists the style site's 21 languages, each the same page
  // (docs/spec/styles-site.md, `the site supports all 21 interface languages in menu order`)
  await bar.locator('#language-button').hover()
  const languages = bar.locator('#language-list a')
  await expect(languages).toHaveCount(LANGS.length)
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
  const foreign = await guard(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/styles/zh/rubberhose')
  const bar = page.locator('header.shell-bar')
  // the logo, then "/ Styles", in one link to the style site's home
  const brand = bar.locator('a.brand')
  await expect(brand).toHaveCount(1)
  await expect(brand).toHaveAttribute('href', '/styles/zh/')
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
  await expect.poll(async () => (await bar.boundingBox())!.y).toBe(0)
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
    for (const control of ['#language-button', '.site-navigation-button', '.toc-button'])
      await expect(bar.locator(control), control).toBeVisible()
    // About, the theme switch and GitHub are in the site links' menu on a phone
    // (docs/spec/shell.md, Header: GitHub leaves the bar below 640 px)
    for (const control of ['#theme-button', '#about-button', '#github-link'])
      await expect(bar.locator(control), control).toBeHidden()
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow, `${width}`).toBeLessThanOrEqual(0)
    await field.click()
    await expect.poll(async () => (await field.boundingBox())!.width).toBeGreaterThan(width - 120)
    await field.fill('woodcut')
    await expect(page.getByRole('option').first()).toBeVisible()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect.poll(async () => (await field.boundingBox())!.width).toBeLessThanOrEqual(40)
  }
  expect(foreign).toEqual([])
})

test("the brand link goes to the style site's home in the page language", async ({ page }) => {
  const foreign = await guard(page)
  for (const [width, path, home, name] of [
    [1280, '/styles/zh/rubberhose', '/styles/zh/', zhStyles.siteName],
    [1280, '/styles/bauhaus', '/styles/', 'GladOffice Styles'],
    [320, '/styles/zh/woodcut', '/styles/zh/', zhStyles.siteName],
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
    // the GitHub link is in the bar from 640 px, in the site links' menu below
    // (docs/spec/shell.md, Header)
    if (width >= 640) await expect(page.locator('#github-link'), `${width}`).toBeVisible()
    else await expect(page.locator('#github-link'), `${width}`).toBeHidden()
  }
  expect(foreign).toEqual([])
})

test("a style page's top bar wears the style's colours in both schemes", async ({ page }) => {
  await guard(page)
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
      expect(await colour('header.shell-bar #about-button', 'color'), `${id} ${scheme}`).toBe(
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
  await guard(page)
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
  // the day's sheet (by its date) is in place in the first frame
  expect(await page.evaluate(() => (window as unknown as { atBody?: string }).atBody)).toMatch(
    /^(0114|world-logic-day)$/,
  )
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
  await page.goto('/styles/zh/?occasion=halloween')
  await expect(root).toHaveAttribute('data-today', 'halloween')
  await expect(status).toContainText('万圣节')
  await page.goto('/styles/zh/')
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
  await guard(page)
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
  await guard(page)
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
  await guard(page)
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
  await expect(monthPick).toHaveValue('3')
  await monthPick.selectOption('4')
  await expect(page.locator('.calendar-live')).toHaveText('May 2026')
  await expect(page.locator('.calendar-heading')).toHaveAccessibleName('May 2026')
  await page.getByRole('button', { name: 'Previous month' }).click()
  await expect(page.locator('.calendar-live')).toHaveText('April 2026')
  // the year opens on the year shown
  await expect(page.getByRole('combobox', { name: 'Year' })).toHaveValue('2026')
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
  // the day card: today's template, its day
  const block = page.locator('.day-card')
  await expect(block.locator('.day-name')).toHaveText('Easter')
  await expect(block.locator('.day-number')).toHaveText('5')
  await expect(block.locator('.day-month')).toHaveText('April 2026')
  await expect(block.locator('.day-weekday')).toHaveText('Sunday')
  // beside the month, in view (under the top bar) while the month scrolls
  const cardBox = (await block.boundingBox())!
  const monthBox = (await page.locator('.calendar').boundingBox())!
  expect(cardBox.x).toBeGreaterThan(monthBox.x + monthBox.width)
  await page.setViewportSize({ width: 1280, height: 640 })
  await page.mouse.move(400, 400)
  await page.mouse.wheel(0, 200)
  const bar = (await page.locator('header.shell-bar').boundingBox())!
  await expect.poll(async () => Math.round((await block.boundingBox())!.y - bar.height)).toBe(12)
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
  await page.goto('/styles/calendar?month=2026-04&today=2026-04-05')
  // choosing one shows its template's style here and says so, with its day
  const before = await page.locator('html').getAttribute('data-today')
  const first = page.locator('.calendar-day').nth(0).locator('.calendar-occasion').first()
  const name = (await first.textContent())!.trim()
  await first.click()
  await expect(page.locator('html')).not.toHaveAttribute('data-today', before!)
  const chosen = await page.locator('html').getAttribute('data-today')
  expect(chosen).not.toBeNull()
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await expect(page).not.toHaveURL(/occasion=/)
  await expect(block.locator('.day-name')).toHaveText(name)
  await expect(block.locator('.day-number')).toHaveText('1')
  await expect(block.locator('.day-weekday')).toHaveText('Wednesday')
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
  await page.goto('/styles/?today=2026-04-05')
  await expect(page.locator('html')).toHaveAttribute('data-today', chosen!)
  await expect(page.locator('.occasion-long')).toHaveText(`Using the “${name}” template`)
  // "Show this occasion's month" moves the calendar to the card's day
  await page.goto('/styles/calendar?month=1950-05&today=2026-04-05')
  await block.getByRole('link', { name: 'Show this occasion’s month' }).click()
  await expect(page.locator('.calendar-live')).toHaveText('April 2026')
  await expect(block.getByRole('link', { name: 'Show this occasion’s month' })).toHaveCount(0)
  // the next month, the year select and This month, which keeps the choice
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page.locator('.calendar-live')).toHaveText('May 2026')
  await page.locator('#calendar-year').selectOption('1950')
  await expect(page.locator('.calendar-live')).toHaveText('May 1950')
  await page.getByRole('button', { name: 'This month', exact: true }).click()
  await expect(page.locator('.calendar-live')).toHaveText('April 2026')
  await expect(page.locator('html')).toHaveAttribute('data-today', chosen!)
  await expect(block.locator('.day-name')).toHaveText(name)
  // back to today's template, from the card
  await block.getByRole('button', { name: /^Back to today’s template “Easter”/ }).click()
  await expect(page.locator('html')).toHaveAttribute('data-today', 'easter')
  await expect(block.locator('.day-name')).toHaveText('Easter')
  expect(await page.evaluate(() => localStorage.getItem('gladoffice-styles-occasion'))).toBeNull()
  // the day in other calendars: Easter 2026 is 18 Nisan 5786, 17 Shawwal 1447, the second month's 18th
  await expect(block.locator('.day-row', { hasText: 'Hebrew' }).locator('dd')).toHaveText(
    /Nisan 5786/,
  )
  await expect(
    block.locator('.day-row', { hasText: 'Islamic (Umm al-Qura)' }).locator('dd'),
  ).toHaveText('Shawwal 17, 1447')
  await expect(block.locator('.day-row', { hasText: 'Chinese calendar' }).locator('dd')).toHaveText(
    'Month 2, day 18',
  )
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

test('the preview bar shows icons with their words as tooltips', async ({ page }) => {
  await guard(page)
  const { frame } = await livePreview(page, '/styles/art-nouveau')
  const full = frame.locator('[data-preview-full]')
  await expect(full).toHaveAttribute('title', 'Full screen (resizable)')
  await expect(full).toHaveAccessibleName('Full screen (resizable)')
  expect((await full.innerText()).trim()).toBe('')
  const use = frame.locator('.frame-use')
  await expect(use).toHaveAttribute('title', 'Use this website template in GladOffice')
  expect((await use.innerText()).trim()).toBe('Use')
  await expect(use).toHaveAccessibleName(/^Use this website template in GladOffice/)
  // the name says what the preview is (owner decision, 2026-11-01)
  await expect(frame.locator('.frame-name')).toHaveText(/^Website template: \S/)
  // the language picker is the translate icon, a button with a menu of language names
  const picker = frame.locator('.frame-lang-wrap')
  await expect(picker.locator('svg')).toBeVisible()
  const button = picker.locator('[data-preview-lang]')
  await expect(button).toHaveAttribute('title', 'Language of the preview')
  const pick = (await button.boundingBox())!
  expect(pick.width).toBeLessThanOrEqual(40)
  expect(await picker.locator('[role="menuitemradio"]').first().textContent()).toMatch(/\p{L}{3,}/u)
})

test('the lightbox zooms with the wheel, pans by dragging and fits again', async ({ page }) => {
  await guard(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/styles/woodcut')
  const links = page.locator('.top-pictures a.pic-open')
  let first = 0
  while (!(await links.nth(first).isVisible())) first++
  await links.nth(first).click()
  const dialog = page.locator('dialog.lightbox')
  const picture = dialog.locator('.lb-img')
  await expect(picture).toBeVisible()
  await expect.poll(() => picture.evaluate((img) => (img as HTMLImageElement).complete)).toBe(true)
  const scale = () => picture.evaluate((img) => new DOMMatrix(getComputedStyle(img).transform).a)
  const fit = dialog.getByRole('button', { name: 'Fit to screen' })
  await expect(fit).toBeHidden()
  const box = (await picture.boundingBox())!
  // the wheel zooms around the pointer: the point under it stays put
  const at = { x: box.x + box.width * 0.25, y: box.y + box.height * 0.25 }
  const scrolled = await page.evaluate(() => scrollY)
  await page.mouse.move(at.x, at.y)
  await page.mouse.wheel(0, -400)
  await expect.poll(scale).toBeGreaterThan(1.3)
  const zoomed = (await picture.boundingBox())!
  const u = (at.x - box.x) / box.width
  expect(Math.abs(zoomed.x + u * zoomed.width - at.x)).toBeLessThan(4)
  await expect(fit).toBeVisible()
  await expect(fit).toHaveCSS('cursor', 'pointer')
  // the page does not scroll behind it
  expect(await page.evaluate(() => scrollY)).toBe(scrolled)
  // dragging pans, and does not close
  const before = (await picture.boundingBox())!
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x + 80, at.y + 40, { steps: 5 })
  await page.mouse.up()
  const after = (await picture.boundingBox())!
  expect(after.x).not.toBe(before.x)
  await expect(dialog).toBeVisible()
  // Fit returns to fit size
  await fit.click()
  await expect.poll(scale).toBeCloseTo(1, 2)
  await expect(fit).toBeHidden()
  // a double-click zooms in, another fits again
  await picture.dblclick()
  await expect.poll(scale).toBeGreaterThan(1.5)
  await picture.dblclick()
  await expect.poll(scale).toBeCloseTo(1, 2)
  // stepping on starts at fit size, and the keys still step and close
  await page.mouse.move(at.x, at.y)
  await page.mouse.wheel(0, -400)
  await expect.poll(scale).toBeGreaterThan(1.3)
  await page.keyboard.press('ArrowRight')
  await expect.poll(scale).toBeCloseTo(1, 2)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('a star on a card and on the style page keeps the style in Favourites', async ({ page }) => {
  const foreign = await guard(page)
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
