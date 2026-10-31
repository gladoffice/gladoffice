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
  await page.goto('/')
  const box = page.getByRole('combobox', { name: 'Search styles' })
  await box.click()
  await box.fill('ukiyo')
  const hit = page.getByRole('option').first()
  await expect(hit).toContainText(/Ukiyo/i)
  await box.press('Enter')
  await expect(page).toHaveURL(/\/ukiyo-e$/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Ukiyo/i)
  // in another language, by its English name
  await page.goto('/fr/')
  await page.getByRole('combobox').fill('woodcut')
  await expect(page.getByRole('option').first()).toBeVisible()
  expect(foreign).toEqual([])
})

test('a template card links to the app with the template and the page language', async ({
  page,
}) => {
  const foreign = await guard(page)
  await page.goto('/ja/woodcut')
  const card = page.locator('.template-use').first()
  const id = await card.getAttribute('data-template')
  await expect(card).toHaveAttribute('href', `https://gladoffice.com/new?template=${id}&lang=ja`)
  await expect(card).toHaveAttribute('target', '_blank')
  await expect(card).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(page.locator('.template-preview').first()).toHaveAttribute(
    'href',
    /^https:\/\/gladoffice\.com\/\?lang=ja#\/templates\//,
  )
  const count = await page.locator('.template-use').count()
  expect(count).toBeGreaterThan(10)
  expect(foreign).toEqual([])
})

test('a style page reads without JavaScript and switches language', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await guard(page)
  await page.goto('/bauhaus')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Bauhaus/)
  await expect(page.locator('.template-use').first()).toBeVisible()
  await page.locator('details.lang summary').click()
  await page.locator('details.lang').getByRole('link', { name: '日本語' }).click()
  await expect(page).toHaveURL(/\/ja\/bauhaus$/)
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja')
  await context.close()
})

test("the theme toggle switches the style's light and dark colours", async ({ page }) => {
  await guard(page)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/vaporwave')
  const ground = () =>
    page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--s-ground').trim(),
    )
  const light = await ground()
  await page.locator('[data-theme-toggle]').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const dark = await ground()
  expect(dark).not.toBe(light)
  // the choice is kept on the next page
  await page.goto('/woodcut')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

test('pages fit a 320 px wide screen', async ({ page }) => {
  await guard(page)
  await page.setViewportSize({ width: 320, height: 640 })
  for (const path of ['/', '/zh/woodcut', '/bauhaus', '/vaporwave', '/de/ukiyo-e']) {
    await page.goto(path)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow, path).toBeLessThanOrEqual(0)
  }
})

/** a style page with a live website preview, and its frame's document */
async function livePreview(page: Page, path = '/vaporwave') {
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
  await page.goto('/de/vaporwave')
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
  const { frame, content } = await livePreview(page, '/de/art-nouveau')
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
  await page.goto('/ja/art-nouveau')
  await expect(page.locator('[data-preview-lang]')).toHaveValue('ja')
  // on a phone the name truncates first; the selector and the buttons stay in the bar
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/de/art-nouveau')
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
  await page.goto('/woodcut')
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
