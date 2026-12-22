// SPDX-License-Identifier: Apache-2.0
// A style page's top preview in a browser (docs/spec/styles-site.md, Acceptance): the live
// website preview's bar, language and full screen, and the top pictures' lightbox. Split
// from styles-site.spec.ts; any request to an origin that is not ours fails the test.
import { expect, test, type Page } from '@playwright/test'
import { guard } from './guard'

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
  await page.goto('/de/styles/vaporwave')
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
  // a French template on a German page: its own French is shown first, as Use opens it
  const { frame, content } = await livePreview(page, '/de/styles/art-nouveau')
  const button = frame.locator('[data-preview-lang]')
  const menu = frame.locator('.frame-lang-list')
  await expect(menu).toHaveAttribute('role', 'menu')
  await expect(menu).toHaveAttribute('aria-label', 'Sprache der Vorschau')
  const item = (lang: string) => menu.locator(`[data-lang="${lang}"]`)
  await expect(button).toBeVisible()
  await expect(button).toHaveCSS('cursor', 'pointer')
  await expect(button).toHaveAccessibleName('Sprache der Vorschau')
  await expect(button).toHaveAttribute('aria-haspopup', 'menu')
  await expect(item('fr')).toHaveAttribute('aria-checked', 'true')
  await expect(content.locator('html')).toHaveAttribute('lang', 'fr')
  await expect(item('en')).toHaveAttribute('data-use', /lang=en$/)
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
  await page.goto('/ja/styles/art-nouveau')
  await expect(page.locator('.frame-lang-list [data-lang="ja"]')).toHaveAttribute(
    'aria-checked',
    'true',
  )
  // on a phone the name truncates first; the selector and the buttons stay in the bar
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/de/styles/art-nouveau')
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
    /\/fr\/website-[^/]+\.html$/,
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
  // the window starts as large as the room under the bar, 16 px kept on each side. The page's
  // own size: Firefox hides its toolbars in full screen, which makes the page 86 px taller
  await expect(async () => {
    const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
    const bar = (await frame.locator('.frame-bar').boundingBox())!
    const iframe = (await frame.locator('iframe').boundingBox())!
    expect(Math.abs(iframe.width - (size.width - 32))).toBeLessThanOrEqual(1)
    expect(Math.abs(iframe.y - (bar.y + bar.height + 16))).toBeLessThanOrEqual(1)
    expect(Math.abs(iframe.y + iframe.height - (size.height - 16))).toBeLessThanOrEqual(1)
  }).toPass({ timeout: 15_000 })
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
  // fullscreenElement is null before fullscreenchange fires, at the next rendering step (WebKit
  // reads the box between the two)
  await expect
    .poll(() => frame.locator('.frame-box').evaluate((b) => (b as HTMLElement).style.width))
    .toBe('')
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
