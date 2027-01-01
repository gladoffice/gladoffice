// SPDX-License-Identifier: Apache-2.0
// The static site pages (docs/spec/site-pages.md) on the production build.
import { expect, type Locator, type Page } from '@playwright/test'
// the style site's pictures and fonts are on live sites (docs/testing/e2e.md, Site modes)
import { test } from '../styles-site/guard'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { SITE_DICTIONARIES } from '../../apps/web/site'
import { gladofficeLogo } from '../../apps/web/src/logo'
import { brandText } from '../../apps/web/src/wordmark'
import { htmlLang, LANGS, type Lang } from '@gladoffice/i18n'
import {
  chooseProvider,
  openBarMenu,
  openBarSubmenu,
  waitForLanguageMenu,
} from './bar-menu-helpers'

// Former and internal project names, built from parts so this file never spells them.
const INTERNAL_NAMES = new RegExp(
  ['offic' + 'ed', 'one\\s*true\\s*pdf', 'open' + 'artboard', 'svg\\s*' + 'workshop'].join('|'),
  'i',
)

const siteLanguages: Lang[] = [...LANGS]
// the language menu's order: two long names trade places so both land in the last column
// (apps/web/src/components/LanguageMenu.svelte, owner 2026-10-26)
const swap: Partial<Record<Lang, Lang>> = { id: 'vi', vi: 'id', ms: 'he', he: 'ms' }
const menuOrder = siteLanguages.map((lang) => swap[lang] ?? lang)

/**
 * A menu list pops in from scale(0.8) (.menu-pop), so boxes are only final once it settles; on
 * a slow runner the transition may not have started when its animations are read.
 */
const settled = (list: Locator) =>
  expect.poll(() => list.evaluate((element) => getComputedStyle(element).transform)).toBe('none')

async function checkExternalAnchors(page: Page): Promise<void> {
  const links = await page
    .locator('a[href]')
    .evaluateAll((anchors) =>
      (anchors as HTMLAnchorElement[])
        .filter((a) => /^https?:$/.test(a.protocol) && a.origin !== location.origin)
        .map((a) => ({ href: a.href, target: a.target, rel: [...a.relList] })),
    )
  for (const link of links) {
    expect(link.target, link.href).toBe('_blank')
    expect(link.rel, link.href).toEqual(expect.arrayContaining(['noopener', 'noreferrer']))
  }
}

test('built site pages keep every external link safe and describe the new tab', async ({
  page,
}) => {
  for (const lang of siteLanguages) {
    for (const name of ['about', 'privacy', 'licenses', '404'] as const) {
      await page.goto(`/${lang === 'en' ? '' : `${lang}/`}${name}.html`)
      await checkExternalAnchors(page)
      const links = page.locator('a[href^="https:"], a[href^="http:"], a[href^="//"]')
      expect(await links.count()).toBeGreaterThan(0)
      const hint = SITE_DICTIONARIES[lang as Lang]!.opensInNewTab
      // the browser's own accessible description, once a page; every link read in one go
      await expect(links.first()).toHaveAccessibleDescription(hint)
      const all = await links.evaluateAll((anchors) =>
        anchors.map((a) => {
          const icon = a.querySelector('svg.site-external-icon')
          return {
            href: a.getAttribute('href'),
            description: (a.getAttribute('aria-describedby') ?? '')
              .split(/\s+/)
              .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
              .join(' ')
              .trim(),
            inMain: Boolean(a.closest('main')),
            text: Boolean(a.closest('dialog, footer')),
            icon: icon && [icon.getAttribute('aria-hidden'), icon.getAttribute('stroke')],
            svgs: a.querySelectorAll('svg').length,
          }
        }),
      )
      for (const a of all) {
        expect(a.description, a.href!).toBe(hint)
        if (a.inMain) expect(a.icon, a.href!).toEqual(['true', 'currentColor'])
        else {
          expect(a.icon, a.href!).toBeNull()
          // the top bar's GitHub mark; the footer's links are text
          expect(a.svgs, a.href!).toBe(a.text ? 0 : 1)
        }
      }
    }
  }
})

test('following a static external link opens a new tab and keeps the page in place', async ({
  page,
  context,
}) => {
  const url = 'https://www.cloudflare.com/privacypolicy/'
  await context.route(url, (route) => route.fulfill({ body: '<title>Privacy policy</title>' }))
  await page.goto('/privacy')
  const opened = page.waitForEvent('popup')
  await page.locator(`a[href="${url}"]`).click()
  const popup = await opened
  await popup.waitForLoadState()
  expect(popup.url()).toBe(url)
  expect(await popup.evaluate(() => window.opener)).toBeNull()
  await expect(page).toHaveURL(/\/privacy$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacy')
  await popup.close()
})

test('rendered app links stay safe across Home, the Information menu, AI settings and the install guide', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator('#panels')).toBeVisible()
  await checkExternalAnchors(page)
  await page.locator('#info-button').click()
  const info = page.locator('#info-list')
  await expect(info).toBeVisible()
  await checkExternalAnchors(page)
  // its links are the site's own pages, each in a new tab so open documents stay
  const items = info.getByRole('menuitem')
  await expect(items).toHaveCount(5)
  for (const item of await items.all()) {
    await expect(item).toHaveAttribute('target', '_blank')
    await expect(item).toHaveAttribute('rel', 'noopener noreferrer')
  }
  await page.keyboard.press('Escape')
  await expect(info).toBeHidden()
  await page.locator('#download-button').click()
  await expect(page.locator('#install-dialog')).toBeVisible()
  // the desktop downloads, then the install steps (no install prompt here)
  await checkExternalAnchors(page)
  await page.locator('#install-light').click()
  await page.locator('.install-others summary').click()
  await checkExternalAnchors(page)
  await page.keyboard.press('Escape')
  await page.locator('#ai-button').click()
  await expect(page.locator('#agent-dock #provider')).toBeVisible()
  for (const provider of ['anthropic', 'openai', 'gemini', 'custom']) {
    await chooseProvider(page.locator('#agent-dock'), provider)
    await checkExternalAnchors(page)
  }
})

/** every request the page makes, to check that none leaves the site */
function record(page: Page): string[] {
  const requests: string[] = []
  page.on('request', (request) => requests.push(request.url()))
  return requests
}

const pages = siteLanguages.flatMap((lang) =>
  (['about', 'privacy', 'licenses'] as const).map((name) => ({
    path: `${lang === 'en' ? '' : `${lang}/`}${name}`,
    lang: htmlLang(lang),
    heading: SITE_DICTIONARIES[lang]![`${name}Title`],
  })),
)

test('About, Privacy and Licences open in every page language with no third-party request', async ({
  page,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin
  const requests = record(page)
  for (const { path, lang, heading } of pages) {
    const response = await page.goto(`/${path}`)
    expect(response?.status(), path).toBe(200)
    expect(new URL(page.url()).pathname, path).toBe(`/${path}`)
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    if (heading)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(brandText(heading))
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      `https://gladoffice.com/${path}`,
    )
    // Only the inline theme and language enhancements run; no external script loads.
    expect(await page.locator('script[src]').count(), path).toBe(0)
    await expect(page.locator('main')).toBeVisible()
  }
  // the date at the end of the privacy page, and the way back to the app
  await page.goto('/zh/privacy')
  await expect(page.locator('main time')).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}$/)
  await page.goto('/privacy')
  await page.locator('.site-nav').getByRole('link', { name: 'About' }).click()
  await expect(page).toHaveURL(/\/about$/)
  await page.locator('.language-button').click()
  await page.getByRole('link', { name: '简体中文' }).click()
  await expect(page).toHaveURL(/\/zh\/about(?:\.html)?$/)
  await page.locator('.brand').click()
  await expect(page.locator('header .brand')).toBeVisible()
  expect(
    requests.filter((url) => !url.startsWith('data:') && new URL(url).origin !== origin),
  ).toEqual([])
})

/** the Information menu's links' ids and hrefs, in their order */
const infoLinks = (page: Page) =>
  page
    .locator('#info-list a')
    .evaluateAll((links) => links.map((a) => [a.id, a.getAttribute('href')]))

test('the Information menu opens on hover, by keyboard and by tap and links the pages in the interface language', async ({
  page,
  context,
  browser,
}) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('gladoffice.ui.language'))
      localStorage.setItem('gladoffice.ui.language', 'zh')
  })
  await page.goto('/')
  await expect(page.locator('#panels')).toBeVisible()
  const button = page.locator('#info-button')
  const list = page.locator('#info-list')
  await expect(button).toHaveAttribute('aria-haspopup', 'menu')
  await expect(button).toHaveAttribute('aria-controls', 'info-list')
  await expect(button).toHaveAttribute('aria-expanded', 'false')
  await expect(list).toBeHidden()

  // the mouse: hover opens it, and it stays open while the pointer crosses to the menu
  await button.hover()
  await expect(list).toBeVisible()
  await expect(list).toHaveAttribute('role', 'menu')
  await expect(button).toHaveAttribute('aria-expanded', 'true')
  await list.getByRole('menuitem').first().hover()
  await page.waitForTimeout(400)
  await expect(list).toBeVisible()
  // leaving both closes it after a short delay
  await page.mouse.move(5, 400)
  await expect(list).toBeHidden()
  await expect(button).toHaveAttribute('aria-expanded', 'false')

  // the pages in the interface language, the order of the static site links; the hrefs are
  // Home's footer's (shell.md, Header)
  expect(await infoLinks(page)).toEqual([
    ['info-styles-link', 'zh/styles/'],
    ['info-help-link', 'zh/help'],
    ['info-licenses-link', 'zh/licenses'],
    ['info-privacy-link', 'zh/privacy'],
    ['info-about-link', 'zh/about'],
  ])
  const footer = page.locator('#home-panel')
  for (const id of ['styles', 'help', 'licenses', 'privacy', 'about'])
    expect(await page.locator(`#info-${id}-link`).getAttribute('href'), id).toBe(
      await footer.locator(`#footer-${id}-link`).getAttribute('href'),
    )

  // the keyboard: focus opens it, the arrows, Home and End move, Escape closes and returns
  await page.keyboard.press('Shift')
  await button.focus()
  await expect(list).toBeVisible()
  const items = list.getByRole('menuitem')
  await page.keyboard.press('ArrowDown')
  await expect(items.nth(0)).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(items.nth(1)).toBeFocused()
  await page.keyboard.press('End')
  await expect(page.locator('#info-about-link')).toBeFocused()
  await page.keyboard.press('Home')
  await expect(page.locator('#info-styles-link')).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('#info-about-link')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(list).toBeHidden()
  await expect(button).toBeFocused()

  // a link opens its page in a new tab, in the interface language
  await button.click()
  await expect(list).toBeVisible()
  const opened = context.waitForEvent('page')
  await page.locator('#info-licenses-link').click()
  const credits = await opened
  await credits.waitForLoadState()
  expect(new URL(credits.url()).pathname).toBe('/zh/licenses')
  await expect(credits.locator('html')).toHaveAttribute('lang', 'zh-CN')
  await credits.close()
  // a press outside closes it
  await page.mouse.move(5, 400)
  await button.click()
  await expect(list).toBeVisible()
  await page.locator('#home-panel').click({ position: { x: 5, y: 5 } })
  await expect(list).toBeHidden()

  // every interface language has pages of its own (site-pages.md: all 21 languages)
  await page.evaluate(() => localStorage.setItem('gladoffice.ui.language', 'fr'))
  await page.reload()
  // polled: the app draws its links after the page's load event
  await expect
    .poll(() => infoLinks(page))
    .toEqual([
      ['info-styles-link', 'fr/styles/'],
      ['info-help-link', 'fr/help'],
      ['info-licenses-link', 'fr/licenses'],
      ['info-privacy-link', 'fr/privacy'],
      ['info-about-link', 'fr/about'],
    ])
  // English, with its labels
  await page.evaluate(() => localStorage.setItem('gladoffice.ui.language', 'en'))
  await page.reload()
  await expect
    .poll(() => infoLinks(page))
    .toEqual([
      ['info-styles-link', 'styles/'],
      ['info-help-link', 'help'],
      ['info-licenses-link', 'licenses'],
      ['info-privacy-link', 'privacy'],
      ['info-about-link', 'about'],
    ])
  await expect(page.locator('#info-list a')).toHaveText([
    'Styles',
    'Help',
    'Licenses',
    'Privacy',
    'About',
  ])

  // a tap opens and closes it
  const touch = await browser.newContext({ hasTouch: true })
  const phone = await touch.newPage()
  await phone.goto(page.url())
  await expect(phone.locator('#panels')).toBeVisible()
  await phone.locator('#info-button').tap()
  await expect(phone.locator('#info-list')).toBeVisible()
  await expect(phone.locator('#info-button')).toHaveAttribute('aria-expanded', 'true')
  await phone.locator('#info-button').tap()
  await expect(phone.locator('#info-list')).toBeHidden()
  await touch.close()
})

test("the Home panel's footer links all four pages in the interface language", async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('gladoffice.ui.language'))
      localStorage.setItem('gladoffice.ui.language', 'zh')
  })
  await page.goto('/')
  const home = page.locator('#home-panel')
  await expect(home.locator('#footer-about-link')).toHaveAttribute('href', 'zh/about')
  await expect(home.locator('#footer-privacy-link')).toHaveAttribute('href', 'zh/privacy')
  await expect(home.locator('#footer-licenses-link')).toHaveAttribute('href', 'zh/licenses')
  await expect(home.locator('#footer-styles-link')).toHaveAttribute('href', 'zh/styles/')
  await page.evaluate(() => localStorage.setItem('gladoffice.ui.language', 'ko'))
  await page.reload()
  await expect(home.locator('#footer-about-link')).toHaveAttribute('href', 'ko/about')
  await expect(home.locator('#footer-privacy-link')).toHaveAttribute('href', 'ko/privacy')
  await expect(home.locator('#footer-licenses-link')).toHaveAttribute('href', 'ko/licenses')
  await expect(home.locator('#footer-styles-link')).toHaveAttribute('href', 'ko/styles/')
  await page.evaluate(() => localStorage.setItem('gladoffice.ui.language', 'pt'))
  await page.reload()
  // every interface language has pages of its own (site-pages.md: all 21 languages)
  await expect(home.locator('#footer-about-link')).toHaveAttribute('href', 'pt/about')
  await expect(home.locator('#footer-privacy-link')).toHaveAttribute('href', 'pt/privacy')
  await expect(home.locator('#footer-licenses-link')).toHaveAttribute('href', 'pt/licenses')
  // the style site has Portuguese
  await expect(home.locator('#footer-styles-link')).toHaveAttribute('href', 'pt/styles/')
  const opened = page.waitForEvent('popup')
  await home.locator('#footer-licenses-link').click()
  const credits = await opened
  await expect(credits.getByRole('heading', { level: 1 })).toHaveText(
    SITE_DICTIONARIES.pt!.licensesTitle,
  )
  await credits.close()
})

test("the header's Download button opens the Install dialog in the app", async ({
  page,
  context,
}) => {
  await page.goto('/')
  await expect(page.locator('#panels')).toBeVisible()
  const download = page.getByRole('button', { name: 'Download & storage' })
  await expect(download).toHaveAttribute('id', 'download-button')
  await expect(download).toHaveAttribute('href', '#/install')
  await expect(download).toHaveAttribute('title', 'Download & storage')
  // then Settings, then the GitHub link
  expect(
    await page
      .locator('#download-button')
      .evaluate((button) => [
        button.nextElementSibling?.id ?? null,
        button.nextElementSibling?.nextElementSibling?.id ?? null,
      ]),
  ).toEqual(['settings-button', 'github-link'])
  await download.click()
  const install = page.getByRole('dialog', { name: 'Download & storage' })
  await expect(install).toBeVisible()
  await expect(page).toHaveURL(/#\/install$/)
  await expect(install.locator('#install-version')).toHaveText(/^Version \d+\.\d+\.\d+/)
  await page.keyboard.press('Escape')
  await expect(install).toBeHidden()
  // a Ctrl or ⌘ click on a link that opens no document is the browser's: the address in a
  // new tab, the dialog there (shell.md, Home › Links to routes)
  const opened = context.waitForEvent('page')
  await page.locator('#download-button').click({ modifiers: ['ControlOrMeta'] })
  const tab = await opened
  await expect(tab.getByRole('dialog', { name: 'Download & storage' })).toBeVisible()
  await expect(install).toBeHidden()
  await tab.close()
  // the About page, which the dialog used to link, still shows the version
  const about = await context.newPage()
  await about.goto('/about')
  await expect(about.getByRole('heading', { level: 1 })).toHaveText('About GladOffice')
  await expect(about.locator('main').getByText(/^Version \d+\.\d+\.\d+/)).toBeVisible()
  await about.close()
})

test('Licences opens from About and its licence files remain accessible beside the clean URL', async ({
  page,
}) => {
  for (const lang of siteLanguages) {
    const prefix = lang === 'en' ? '' : `/${lang}`
    await page.goto(`${prefix}/about`)
    await page
      .locator('main')
      .getByRole('link', { name: SITE_DICTIONARIES[lang]!.licensesTitle, exact: true })
      .click()
    await expect(page).toHaveURL(new RegExp(`${prefix}/licenses$`))
    // the sections of docs/spec/site-pages.md, Licences page (website text and prompts since
    // 2026-11-28)
    await expect(page.getByRole('heading', { level: 2 })).toHaveCount(12)
    for (const [file, content] of [
      ['LICENSE', 'Apache License'],
      ['NOTICE.md', 'Additional permission for your works'],
      ['THIRD-PARTY-NOTICES.txt', 'GladOffice web distribution'],
      ['ASSET-MODIFICATIONS.md', 'Sound effects analysed from recordings'],
      ['packages/music-library/library/LICENSE-CONTENT', 'CC0 1.0 Universal'],
    ]) {
      const link = page.locator(`main a[href$="licenses/${file}"]`).first()
      const response = await page.request.get(
        new URL((await link.getAttribute('href'))!, page.url()).href,
      )
      expect(response.status()).toBe(200)
      const text = await response.text()
      expect(text).toContain(content)
      expect(text).not.toMatch(INTERNAL_NAMES)
      // GenOffice only as attribution, in NOTICE.md (2026-11-28)
      if (file === 'NOTICE.md') {
        expect(text).toContain('GenOffice\nCopyright 2026 Mainfunc, Inc.')
        expect(text).not.toMatch(/genspark/i)
      } else expect(text).not.toMatch(/genoffice|genspark/i)
    }
  }
})

test('Licences stays readable on narrow screens in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    for (const lang of siteLanguages) {
      const path = `/${lang === 'en' ? '' : `${lang}/`}licenses`
      await page.goto(path)
      await expect(page.locator('main')).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
      )
      await page.locator('main a[href^="mailto:"]').scrollIntoViewIfNeeded()
      await expect(page.locator('main a[href^="mailto:"]')).toBeInViewport()
    }
  }
})

test('the site language dropdown navigates the same page with and without JavaScript', async ({
  browser,
  baseURL,
  browserName,
}) => {
  // four pages in every site language, with and without scripts: a slow budget; WebKit
  // (WPE) takes about 2 s a page and reached the last checks after 300 s alone (2026-11-22)
  test.setTimeout(browserName === 'webkit' ? 600_000 : 300_000)
  for (const javaScriptEnabled of [true, false]) {
    const context = await browser.newContext({ javaScriptEnabled })
    const page = await context.newPage()
    const requests = record(page)
    for (const name of ['about', 'privacy', 'licenses', '404'] as const) {
      await page.goto(`${baseURL}/${name}${name === '404' ? '.html' : ''}`)
      if (!javaScriptEnabled) await expect(page.locator('#theme-button')).toBeHidden()
      for (const lang of siteLanguages.filter((lang) => lang !== 'en')) {
        await expect(page.locator('.language-list')).toBeHidden()
        await page.locator('.language-button').click()
        await waitForLanguageMenu(page)
        expect(
          await page
            .locator('.language-list a')
            .evaluateAll((links) => links.map((a) => a.getAttribute('hreflang'))),
        ).toEqual(menuOrder.map((code) => (code === 'zh' ? 'zh-CN' : code)))
        await page.locator(`.language-list a[hreflang="${lang === 'zh' ? 'zh-CN' : lang}"]`).click()
        await expect(page).toHaveURL(new RegExp(`/${lang}/${name}(?:\\.html)?$`))
        await expect(page.locator('html')).toHaveAttribute('lang', htmlLang(lang))
        const strings = SITE_DICTIONARIES[lang]!
        await expect(page.locator('h1')).toHaveText(
          brandText(name === '404' ? strings.notFoundTitle : strings[`${name}Title`]),
        )
      }
      await page.locator('.language-button').press('Enter')
      await waitForLanguageMenu(page)
      await page.locator('.language-list').getByRole('link', { name: 'English' }).click()
      await expect(page.locator('html')).toHaveAttribute('lang', 'en-US')
    }
    expect(requests.every((url) => new URL(url).origin === new URL(baseURL!).origin)).toBe(true)
    // Ordinary page links are relative even without JS; 404 adapts its deployed root links.
    for (const name of javaScriptEnabled
      ? ['about', 'privacy', 'licenses', '404']
      : ['about', 'privacy', 'licenses']) {
      await page.goto(pathToFileURL(resolve(__dirname, `../../dist/zh/${name}.html`)).href)
      await page.locator('.language-button').click()
      await waitForLanguageMenu(page)
      await page.locator('.language-list').getByRole('link', { name: 'English' }).click()
      await expect(page).toHaveURL(
        pathToFileURL(resolve(__dirname, `../../dist/${name}.html`)).href,
      )
      await expect(page.locator('html')).toHaveAttribute('lang', 'en-US')
    }
    await context.close()
  }
})

test('the site language dropdown fits phone screens in both themes and text directions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 })
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    for (const { lang, path } of [
      { lang: 'en', path: '/licenses' },
      { lang: 'zh-CN', path: '/zh/about' },
      { lang: 'ar', path: '/licenses' },
      { lang: 'he', path: '/licenses' },
    ]) {
      await page.goto(path)
      await page.evaluate((lang) => {
        document.documentElement.lang = lang
        document.documentElement.dir = lang === 'ar' || lang === 'he' ? 'rtl' : 'ltr'
      }, lang)
      // on a phone the site links and the bar's icons are rows of the one Menu (shell.md,
      // Header › Narrow bar): each fits one line
      await expect(page.locator('.language-button')).toBeHidden()
      const menu = await openBarMenu(page)
      for (const link of await menu.locator('[data-bar-item]:visible').all()) {
        expect(
          // lines of the row's text; a label may hold the wordmark's spans, so count the
          // text's lines
          await link.evaluate((element) => {
            const rects: DOMRect[] = []
            const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              if (!node.textContent?.trim()) continue
              const text = document.createRange()
              text.selectNodeContents(node)
              rects.push(...text.getClientRects())
            }
            rects.sort((a, b) => a.top - b.top)
            let lines = 0
            let bottom = -Infinity
            for (const rect of rects) {
              if (rect.top >= bottom - 1) lines += 1
              bottom = Math.max(bottom, rect.bottom)
            }
            return lines
          }),
          `${lang}: ${await link.textContent()}`,
        ).toBe(1)
      }
      // the Language submenu: every language, inside the window
      const list = await openBarSubmenu(page, 'language')
      await expect(list.getByRole('menuitemradio')).toHaveCount(siteLanguages.length)
      // measured once its pop has settled (the pop overshoots its size on the way)
      await settled(list)
      const box = (await list.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(320)
      expect(box.y + box.height).toBeLessThanOrEqual(740)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
      const button = page.locator('#bar-menu-button')
      expect(await button.evaluate((el) => getComputedStyle(el).cursor)).toBe('pointer')
      expect(
        await list
          .locator('a')
          .first()
          .evaluate((el) => getComputedStyle(el).cursor),
      ).toBe('pointer')
      // the arrow towards the text's end enters it, End moves, Escape closes this level only
      const row = menu.locator('[aria-controls="bar-menu-language"]')
      await row.press('Escape')
      await expect(list).toBeHidden()
      const rtl = lang === 'ar' || lang === 'he'
      await row.press(rtl ? 'ArrowLeft' : 'ArrowRight')
      await expect(list).toBeVisible()
      await expect(list.locator('[aria-checked="true"]')).toBeFocused()
      await page.keyboard.press('End')
      await expect(list.locator('a').last()).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(list).toBeHidden()
      await expect(row).toBeFocused()
      await expect(menu).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(menu).toBeHidden()
      await expect(button).toBeFocused()
    }
  }
})

test('static page themes follow the system and share explicit choices with the app', async ({
  page,
}) => {
  await page.goto('/')
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/about')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('#theme-button')).toHaveAccessibleName('Theme: dark')
  expect(await page.evaluate(() => localStorage.getItem('gladoffice.ui.theme'))).toBeNull()
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.locator('#theme-button').click()
  await expect(page.locator('#theme-button [data-icon="moon"]')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('gladoffice.ui.theme'))).toBe('dark')
  await page.goto('/')
  await expect(page.locator('#theme-button')).toHaveAccessibleName('Theme: dark')
  await page.locator('#theme-button').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  for (const path of ['/privacy', '/zh/licenses', '/zh-TW/404.html', '/about']) {
    await page.goto(path)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await expect(page.locator('#theme-button [data-icon="sun"]')).toBeVisible()
  }
  await page.locator('#theme-button').press('Enter')
  await page.reload()
  await expect(page.locator('#theme-button')).toHaveAccessibleName('Theme: dark')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

test('static page themes paint correctly before content and work from local files', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.addInitScript(() => {
    if (location.protocol !== 'file:') localStorage.setItem('gladoffice.ui.theme', 'light')
    const observer = new MutationObserver(() => {
      if (document.body) {
        document.documentElement.dataset.themeBeforeContent =
          document.documentElement.dataset.theme ?? 'missing'
        observer.disconnect()
      }
    })
    observer.observe(document, { childList: true, subtree: true })
  })
  for (const path of ['/about', '/privacy', '/licenses', '/zh/404.html']) {
    await page.goto(path)
    await expect(page.locator('html')).toHaveAttribute('data-theme-before-content', 'light')
    await expect(page.locator('#theme-button [data-icon="sun"]')).toBeVisible()
  }
  for (const prefix of ['', 'zh/']) {
    for (const name of ['about', 'privacy', 'licenses', '404']) {
      await page.goto(pathToFileURL(resolve(__dirname, `../../dist/${prefix}${name}.html`)).href)
      const before = await page.locator('html').getAttribute('data-theme')
      await page.locator('#theme-button').click()
      await expect(page.locator('html')).toHaveAttribute(
        'data-theme',
        before === 'dark' ? 'light' : 'dark',
      )
      const privacy = page.locator('.site-nav a[href*="privacy"]')
      await expect(privacy).toHaveAttribute('href', /privacy\.html$/)
      await privacy.click()
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expect(page).toHaveURL(/privacy\.html$/)
    }
  }
})

test('the shared top bar fits desktop and phone widths in both themes and text directions', async ({
  page,
}) => {
  // every control stays in the window down to 320 px; at 650 px and narrower the bar's icons
  // and the site links are in the one Menu (shell.md, Header › Narrow bar)
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      for (const dir of ['ltr', 'rtl']) {
        for (const path of ['/about', '/zh/privacy', '/licenses', '/zh-TW/404.html']) {
          await page.goto(path)
          await page.locator('html').evaluate((el, dir) => el.setAttribute('dir', dir), dir)
          const logo = (await page.locator('.brand').boundingBox())!
          const tools = (await page.locator('.shell-tools').boundingBox())!
          expect(
            dir === 'ltr' ? logo.x + logo.width <= tools.x : tools.x + tools.width <= logo.x,
          ).toBe(true)
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
          const phone = width <= 650
          for (const control of [
            '.site-navigation',
            '.language-button',
            '#theme-button',
            '#download-button',
            '#github-link',
          ])
            if (phone) await expect(page.locator(control), control).toBeHidden()
          if (!phone) await expect(page.locator('#bar-menu-button')).toBeHidden()
          await expect(page.locator('#about-button')).toHaveCount(0)
          for (const control of await page
            .locator(
              phone
                ? '.brand, #bar-menu-button'
                : '.brand, .language-button, #theme-button, #download-button, #github-link',
            )
            .all()) {
            await expect(control).toBeVisible()
            const box = (await control.boundingBox())!
            expect(box.x).toBeGreaterThanOrEqual(0)
            expect(box.x + box.width).toBeLessThanOrEqual(width)
            expect(await control.evaluate((el) => getComputedStyle(el).cursor)).toBe('pointer')
          }
          if (!phone)
            await expect(
              page.locator(
                `#theme-button [data-icon="${colorScheme === 'dark' ? 'moon' : 'sun'}"]`,
              ),
            ).toBeVisible()
        }
      }
    }
  }
})

test('static top bars share Home controls without AI or Information, and Download opens Install in the app', async ({
  page,
  context,
}) => {
  await page.goto('/')
  await expect(page.locator('#panels')).toBeVisible()
  const controls = () =>
    page
      .locator(
        'header .brand, header .language-button, header #theme-button, header #download-button, header #github-link',
      )
      .evaluateAll((items) =>
        items.map((item) => ({
          name: item.getAttribute('aria-label'),
          icon: item.querySelector('svg')?.outerHTML,
          width: item.getBoundingClientRect().width,
          height: item.getBoundingClientRect().height,
        })),
      )
  const home = await controls()
  expect(home).toHaveLength(5)
  // the app's own controls: Information and the Download button that opens Install in place
  await expect(page.locator('#info-button')).toHaveCount(1)
  await expect(page.locator('#download-button')).toHaveAttribute('role', 'button')
  for (const [path, href] of [
    ['/about', './#/install'],
    ['/privacy', './#/install'],
    ['/licenses', './#/install'],
    ['/404.html', '/#/install'],
    ['/zh/about', '../#/install'],
  ] as const) {
    await page.goto(path)
    if (!path.startsWith('/zh/')) expect(await controls(), path).toEqual(home)
    await expect(page.locator('#ai-button'), path).toHaveCount(0)
    await expect(page.locator('#info-button, .info-menu'), path).toHaveCount(0)
    await expect(page.locator('#about-button, #about-dialog'), path).toHaveCount(0)
    // a plain link into the app, where the Install dialog opens over Home
    const download = page.locator('#download-button')
    await expect(download, path).toHaveAttribute('href', href)
    await expect(download, path).not.toHaveAttribute('role', /./)
    await expect(download, path).toHaveAttribute(
      'title',
      path.startsWith('/zh/') ? /.+/ : 'Download & storage',
    )
  }
  // a plain click goes into the app with the dialog over Home
  await page.goto('/privacy')
  await page.locator('#download-button').click()
  await expect(page).toHaveURL(/\/#\/install$/)
  const install = page.getByRole('dialog', { name: 'Download & storage' })
  await expect(install).toBeVisible()
  await expect(page.locator('#home-panel')).toBeVisible()
  // a modified click opens the same address in a new tab
  await page.goto('/zh/about')
  const opened = context.waitForEvent('page')
  await page.locator('#download-button').click({ modifiers: ['ControlOrMeta'] })
  const tab = await opened
  await expect(tab).toHaveURL(/\/#\/install$/)
  await expect(tab.locator('#install-dialog')).toBeVisible()
  await tab.close()
  await expect(page).toHaveURL(/\/zh\/about$/)
  // the former About address opens nothing
  await page.goto('/#/home')
  await expect(page.locator('#panels')).toBeVisible()
  await page.evaluate(() => {
    location.hash = '/about'
  })
  await page.waitForTimeout(300)
  await expect(page.locator('#about-dialog')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('static site links have no underline, the current page is bold without shifting and body link underlines slide in on hover', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 844 })
  await page.goto('/privacy')
  // Open GladOffice is a button-like pill (class site-nav-open; shell.md, Top bar), not a plain link
  const nav = page.locator('header .site-nav a:not(.site-nav-open)')
  const pill = page.locator('header .site-nav a.site-nav-open')
  await expect(pill).toHaveCount(1)
  expect(
    await pill.evaluate((link) => {
      const style = getComputedStyle(link)
      return { underline: style.textDecorationLine, weight: Number(style.fontWeight) }
    }),
  ).toEqual({ underline: 'none', weight: 650 })
  const look = () =>
    nav.evaluateAll((links) =>
      links.map((link) => {
        const style = getComputedStyle(link)
        return {
          underline: style.textDecorationLine,
          weight: Number(style.fontWeight),
          width: link.getBoundingClientRect().width,
          current: link.getAttribute('aria-current') === 'page',
        }
      }),
    )
  const before = await look()
  for (const link of before) {
    expect(link.underline).toBe('none')
    expect(link.weight).toBe(link.current ? 700 : 400)
  }
  expect(before.filter((link) => link.current)).toHaveLength(1)
  // the bold label's width is reserved: the current page's link is no wider than plain
  await page.goto('/about')
  const after = await look()
  expect(after.map((link) => link.width)).toEqual(before.map((link) => link.width))
  const plain = nav.filter({ hasNot: page.locator('[aria-current]') }).first()
  await plain.hover()
  expect(await plain.evaluate((link) => getComputedStyle(link).textDecorationLine)).toBe('none')

  const body = page.locator('main a').first()
  const underline = () =>
    body.evaluate((link) => {
      const style = getComputedStyle(link)
      return { line: style.textDecorationLine, size: style.backgroundSize }
    })
  await page.mouse.move(0, 0)
  expect(await underline()).toEqual({ line: 'none', size: '0% 1px' })
  await body.hover()
  await expect.poll(async () => (await underline()).size).toBe('100% 1px')
  expect((await underline()).line).toBe('none')
  expect(await body.evaluate((link) => getComputedStyle(link).transitionProperty)).toContain(
    'background-size',
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(await body.evaluate((link) => getComputedStyle(link).transitionDuration)).toBe('0s')
})

test('static top bar navigation works on desktop and folds into a keyboard and touch menu on phones', async ({
  page,
  browser,
}) => {
  // wide: the links in the bar; to 1050 px a disclosure; at 650 px and narrower rows of the
  // one Menu (shell.md, Header › Narrow bar)
  for (const width of [1280, 800, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    const phone = width <= 650
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      for (const dir of ['ltr', 'rtl']) {
        await page.goto('/privacy')
        await page.locator('html').evaluate((el, dir) => el.setAttribute('dir', dir), dir)
        const nav = page.locator(phone ? '#bar-menu-list' : 'header .site-nav')
        const button = page.locator(phone ? '#bar-menu-button' : '.site-navigation summary')
        const link = (name: string) =>
          nav.getByRole(phone ? 'menuitem' : 'link', { name, exact: true })
        if (width < 1051) {
          await expect(nav).toBeHidden()
          await button.press('Enter')
        } else await expect(button).toBeHidden()
        await expect(nav).toBeVisible()
        await expect(link('Privacy')).toHaveAttribute('aria-current', 'page')
        await settled(nav)
        const bounds = (await nav.boundingBox())!
        expect(bounds.x).toBeGreaterThanOrEqual(0)
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
        if (phone) {
          // Enter focused the first row; the arrows move
          await expect(link('Styles')).toBeFocused()
          await page.keyboard.press('ArrowDown')
          await expect(link('Help')).toBeFocused()
          await page.keyboard.press('Escape')
          await expect(nav).toBeHidden()
          await expect(button).toBeFocused()
          await button.click()
          await page.mouse.click(4, 400)
          await expect(nav).toBeHidden()
          await button.click()
        } else if (width < 1051) {
          await button.press('ArrowDown')
          await expect(link('Privacy')).toBeFocused()
          await page.keyboard.press('Escape')
          await expect(nav).toBeHidden()
          await expect(button).toBeFocused()
          await button.click()
          await page.mouse.click(4, 400)
          await expect(nav).toBeHidden()
          await button.click()
        }
        await link('Licenses').click()
        await expect(page).toHaveURL(/\/licenses$/)
        await expect(page.locator('h1')).toHaveText('Licences & credits')
      }
    }
  }
  const touch = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })
  const phone = await touch.newPage()
  await phone.goto(new URL('/privacy', page.url()).href)
  await phone.locator('#bar-menu-button').tap()
  await phone.locator('#bar-menu-list').getByRole('menuitem', { name: 'About', exact: true }).tap()
  await expect(phone.locator('h1')).toHaveText('About GladOffice')
  await touch.close()
})

test('the narrow bar collapses every icon into the Menu, with submenus, in both text directions', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ hasTouch: true, colorScheme: 'light' })
  const page = await context.newPage()
  const coarse = () => page.evaluate(() => matchMedia('(pointer: coarse)').matches)
  const box = async (locator: Locator) => (await locator.boundingBox())!
  const icons = ['.language-menu', '#theme-button', '#download-button', '#github-link']
  for (const [path, rtl] of [
    ['/about', false],
    ['/he/privacy', true],
  ] as const) {
    // wide: the icons in the bar, no Menu
    await page.setViewportSize({ width: 1280, height: 844 })
    await page.goto(`${baseURL}${path}`)
    const button = page.locator('header #bar-menu-button')
    await expect(button, path).toBeHidden()
    for (const icon of icons) await expect(page.locator(`header ${icon}`), icon).toBeVisible()
    // 650 px and narrower: one Menu at the bar's end, every icon and the site links in it
    for (const width of [650, 390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      for (const icon of [...icons, '.site-navigation'])
        await expect(page.locator(`header ${icon}`), `${width} ${icon}`).toBeHidden()
      await expect(button, `${width}`).toBeVisible()
      const at = await box(button)
      expect(at.x >= 0 && at.x + at.width <= width, `${width}`).toBe(true)
      if (await coarse()) expect(Math.round(at.height), `${width}`).toBeGreaterThanOrEqual(44)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(button).toHaveAttribute('aria-haspopup', 'menu')
    // named in the page's language (shell.md, Header › Narrow bar: `menu`)
    await expect(button).toHaveAccessibleName(rtl ? 'תפריט' : 'Menu')
    const list = await openBarMenu(page)
    await expect(button).toHaveAttribute('aria-expanded', 'true')
    // the rows: the site links (the current page marked), Language, the theme switch,
    // Download & storage and GitHub
    const rows = list.locator('[data-bar-item]:visible')
    await expect(rows).toHaveCount(11)
    const pages = list.locator('a.bar-menu-page')
    await expect(pages).toHaveCount(7)
    if (!rtl)
      await expect(pages).toHaveText([
        'Styles',
        'Help',
        'Docs',
        'Licenses',
        'Privacy',
        'About',
        /^Open\s*Glad\s*Office$/,
      ])
    await expect(pages.nth(rtl ? 4 : 5)).toHaveAttribute('aria-current', 'page')
    await expect(rows.nth(7)).toHaveAttribute('aria-controls', 'bar-menu-language')
    await expect(rows.nth(8)).toHaveAttribute('data-theme-item', '')
    await expect(rows.nth(9)).toHaveAttribute('href', rtl ? '../#/install' : './#/install')
    await expect(rows.nth(10)).toHaveAttribute('data-github', '')
    await expect(rows.nth(10)).toHaveAttribute('target', '_blank')
    await expect(rows.nth(10)).toHaveAttribute('rel', 'noopener noreferrer')
    await settled(list)
    for (const row of await rows.all())
      expect(Math.round((await box(row)).height)).toBeGreaterThanOrEqual(44)
    // the list stays inside the window
    const menu = await box(list)
    expect(menu.x >= 0 && menu.x + menu.width <= 390).toBe(true)
    // the theme row switches the theme and closes the Menu
    if (!rtl) await expect(rows.nth(8)).toHaveAccessibleName('Switch to dark theme')
    const html = page.locator('html')
    const before = await html.getAttribute('data-theme')
    await rows.nth(8).click()
    await expect(html).toHaveAttribute('data-theme', before === 'dark' ? 'light' : 'dark')
    await expect(list).toBeHidden()
    // the Language submenu: the page's languages, opening towards the middle of the window
    const languages = await openBarSubmenu(page, 'language')
    await expect(languages.getByRole('menuitemradio')).toHaveCount(siteLanguages.length)
    await expect(languages.locator('[aria-checked="true"]')).toHaveText(rtl ? 'עברית' : 'English')
    await settled(list)
    await settled(languages)
    const [outer, inner] = [await box(list), await box(languages)]
    if (rtl) expect(inner.x + inner.width).toBeGreaterThan(outer.x + outer.width)
    else expect(inner.x).toBeLessThan(outer.x)
    expect(inner.x >= 0 && inner.x + inner.width <= 390).toBe(true)
    // the keyboard: the arrow towards the text's end enters, the one back leaves, Escape
    // closes one level at a time
    const row = list.locator('[aria-controls="bar-menu-language"]')
    await row.press('Escape')
    await expect(languages).toBeHidden()
    await row.press(rtl ? 'ArrowLeft' : 'ArrowRight')
    await expect(languages.locator('[aria-checked="true"]')).toBeFocused()
    await page.keyboard.press(rtl ? 'ArrowRight' : 'ArrowLeft')
    await expect(languages).toBeHidden()
    await expect(row).toBeFocused()
    await page.keyboard.press(rtl ? 'ArrowLeft' : 'ArrowRight')
    await expect(languages).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(languages).toBeHidden()
    await expect(list).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(list).toBeHidden()
    await expect(button).toBeFocused()
  }
  // the app: Information is a submenu of the five pages, opening in a new tab
  await page.goto(`${baseURL}/`)
  for (const icon of [...icons, '.info-menu', '#ai-button'])
    await expect(page.locator(`header ${icon}`), icon).toBeHidden()
  const list = await openBarMenu(page)
  await expect(list.locator('[data-bar-item]:visible').first()).toHaveAttribute(
    'aria-controls',
    'bar-menu-info',
  )
  await expect(list.locator('a[href="#/ai-settings"]')).toBeVisible()
  const info = await openBarSubmenu(page, 'info')
  const links = info.locator('a[data-sub-item]')
  await expect(links).toHaveText(['Styles', 'Help', 'Licenses', 'Privacy', 'About'])
  expect(await links.evaluateAll((all) => all.map((a) => a.getAttribute('href')))).toEqual([
    'styles/',
    'help',
    'licenses',
    'privacy',
    'about',
  ])
  for (const link of await links.all()) {
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  }
  await settled(list)
  await settled(info)
  expect((await box(info)).x).toBeLessThan((await box(list)).x)
  await context.close()
})

test('static navigation works without JavaScript on desktop and phones', async ({
  browser,
  baseURL,
}) => {
  // without motion the Menu's rows stand still at once: in Playwright's WebKit on macOS with
  // JavaScript off, a click waiting for the popping rows to settle never returned (the pop
  // itself: topbar-motion.spec.ts)
  const context = await browser.newContext({ javaScriptEnabled: false, reducedMotion: 'reduce' })
  const page = await context.newPage()
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(`${baseURL}/privacy`)
    // on a phone the site links are rows of the bar's Menu (shell.md, Header › Narrow bar)
    if (width === 390) {
      await page.locator('#bar-menu-button').click()
      await page
        .locator('#bar-menu-list')
        .getByRole('menuitem', { name: 'About', exact: true })
        .click()
    } else
      await page
        .locator('header .site-nav')
        .getByRole('link', { name: 'About', exact: true })
        .click()
    await expect(page.locator('h1')).toHaveText('About GladOffice')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  await context.close()
})

// The style site under /styles/ wears this top bar (docs/spec/styles-site.md, Top bar); a
// preview without a style-site build beside the app (dist-styles/, served on /styles/ by the
// local servers) skips this: there the address is missing, or answered with the app's page.
test('the style site wears the static top bar and shares the theme choice', async ({ page }) => {
  const home = await page.request.get('/zh/styles/')
  test.skip(!home.ok() || (await home.text()).includes('id="app"'), 'no style site beside the app')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  const bar = async (path: string) => {
    await page.goto(path)
    return page.evaluate(() => {
      const box = (selector: string) => {
        const r = document.querySelector(selector)!.getBoundingClientRect()
        return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]
      }
      const header = document.querySelector('header.shell-bar')!
      const style = getComputedStyle(header)
      return {
        controls: [
          '.brand .gladoffice-logo',
          '#language-button',
          '#theme-button',
          '#download-button',
          '#github-link',
        ].map(box),
        bar: [style.height, style.backgroundColor, style.borderBottomColor, style.fontFamily],
        links: [...header.querySelectorAll('.site-nav a')].map((a) => [
          a.textContent,
          getComputedStyle(a).color,
          getComputedStyle(a).fontWeight,
          getComputedStyle(a).textDecorationLine,
        ]),
      }
    })
  }
  const about = await bar('/zh/about')
  const styles = await bar('/zh/styles/woodcut')
  expect(styles.controls).toEqual(about.controls)
  // the same height and type; a style page's bar wears its style's colours
  // (docs/spec/styles-site.md, Top bar, The bar wears the style)
  // (Firefox serializes the style site's minified font stack without its quotes)
  const shape = (bar: string[]) => [bar[0], bar[3]!.replaceAll('"', '')]
  expect(shape(styles.bar)).toEqual(shape(about.bar))
  // the same links, only the current one differs: About there, Styles here
  // (Styles, Help, Docs, Licenses, Privacy, About, Open GladOffice)
  expect(styles.links.map((l) => l[0])).toEqual(about.links.map((l) => l[0]))
  // a plain link has the same weight and underline on both, and so does the current one
  // (About there, Styles here); their colours are the style's
  expect(styles.links[5]!.slice(2)).toEqual(about.links[0]!.slice(2))
  expect(styles.links[0]!.slice(2)).toEqual(about.links[5]!.slice(2))
  // the theme choice is one for the origin
  await page.goto('/zh/about')
  await page.locator('#theme-button').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.goto('/zh/styles/woodcut')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('#theme-button')).toHaveAccessibleName('主题：深色')
  await page.locator('#theme-button').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.goto('/zh/about')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  // the style page's Download button goes into the app, where Install opens over Home
  await page.goto('/zh/styles/woodcut')
  await expect(page.locator('#about-button, #about-dialog, #info-button')).toHaveCount(0)
  await expect(page.locator('#download-button')).toHaveAttribute('href', '/#/install')
  await page.locator('#download-button').click()
  await expect(page).toHaveURL(/\/#\/install$/)
  await expect(page.locator('#install-dialog')).toBeVisible()
})

// docs/spec/shell.md, Site footer: one footer on Home, the static pages and the style site
test('the site footer is the same on Home, About and a style page, and GitHub opens in a new tab', async ({
  page,
  context,
}) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('gladoffice.ui.language'))
      localStorage.setItem('gladoffice.ui.language', 'zh')
  })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  const read = async (path: string, scope: string) => {
    await page.goto(path)
    const footer = page.locator(`${scope} footer.site-footer`)
    await footer.scrollIntoViewIfNeeded()
    await expect(footer).toBeVisible()
    return footer.evaluate((el) => {
      const links = [...el.querySelectorAll<HTMLAnchorElement>('a')]
      return {
        links: links.map((a) => [
          a.origin === location.origin ? new URL(a.href).pathname : a.href,
          a.textContent,
          a.getAttribute('aria-label'),
        ]),
        current: links.filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.id),
        logo: !!el.querySelector('.site-footer-brand .gladoffice-logo-word'),
        // the footer's own row: one line at desktop width, nothing scrolls sideways
        row: el.scrollWidth <= el.clientWidth,
        cursor: links.map((a) => getComputedStyle(a).cursor),
      }
    })
  }
  const home = await read('/', '#home-panel')
  const about = await read('/zh/about', 'body >')
  const expected = [
    ['/', null, about.links[0]![2]],
    ['/zh/styles/', SITE_DICTIONARIES.zh!.navStyles, null],
    ['/zh/help', SITE_DICTIONARIES.zh!.navHelp, null],
    ['/zh/licenses', SITE_DICTIONARIES.zh!.navLicenses, null],
    ['/zh/privacy', SITE_DICTIONARIES.zh!.navPrivacy, null],
    ['/zh/about', SITE_DICTIONARIES.zh!.navAbout, null],
    ['https://github.com/gladoffice/gladoffice', 'GitHub', null],
  ]
  for (const footer of [home, about]) {
    expect(footer.links.map(([path, text, label]) => [path, text || null, label])).toEqual(expected)
    expect(footer.logo).toBe(true)
    expect(footer.row).toBe(true)
    expect(new Set(footer.cursor)).toEqual(new Set(['pointer']))
  }
  expect(home.current).toEqual([''])
  expect(about.current).toEqual(['footer-about-link'])
  const styles = await page.request.get('/zh/styles/')
  if (styles.ok() && !(await styles.text()).includes('id="app"')) {
    const style = await read('/zh/styles/woodcut', 'body >')
    // the style site adds the licence line under the links (shell.md, Site footer, Licence line)
    expect(style.links.map(([path, text, label]) => [path, text || null, label])).toEqual([
      ...expected,
      ['https://creativecommons.org/licenses/by-sa/4.0/legalcode', 'CC BY-SA 4.0', null],
      ['https://creativecommons.org/publicdomain/zero/1.0/legalcode', 'CC0', null],
      ['/licenses/LICENSE', 'Apache-2.0', null],
    ])
    expect(style.current).toEqual(['footer-styles-link'])
  }
  // GitHub opens in a new tab and the page stays
  await page.goto('/zh/about')
  await context.route('https://github.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<title>GitHub</title>' }),
  )
  const github = page.locator('footer.site-footer #footer-github-link')
  await expect(github).toHaveAttribute('target', '_blank')
  await expect(github).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(github).toHaveAccessibleDescription(SITE_DICTIONARIES.zh!.opensInNewTab)
  const opened = context.waitForEvent('page')
  await github.click()
  const tab = await opened
  await tab.waitForLoadState()
  expect(tab.url()).toBe('https://github.com/gladoffice/gladoffice')
  expect(new URL(page.url()).pathname).toBe('/zh/about')
  await tab.close()
})

// docs/spec/shell.md, Brand wordmark: the word drawn in Outfit lies on the logo's outlines
test("the brand wordmark matches the logo's wordmark in both themes", async ({ page }) => {
  const word = /class="gladoffice-logo-word" transform="[^"]+" d="([^"]+)"/.exec(
    gladofficeLogo,
  )![1]!
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    await page.goto('/about')
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme)
    await expect(page.locator('main h1 .gladoffice-wordmark')).toBeVisible()
    // the logo's word path and the wordmark span at the logo's size (78 units) on one baseline
    // node by node: the page's Trusted Types take no markup
    await page.evaluate((word) => {
      const styled = <T extends HTMLElement | SVGElement>(element: T, style: string): T => {
        element.style.cssText = style
        return element
      }
      const svgNode = (name: string, attributes: Record<string, string>) => {
        const node = document.createElementNS('http://www.w3.org/2000/svg', name)
        for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value)
        return node
      }
      const box = styled(
        document.createElement('div'),
        'position:fixed;left:0;top:0;width:420px;height:100px;z-index:99999;background:var(--surface)',
      )
      box.id = 'wordmark-check'
      const svg = styled(
        svgNode('svg', { width: '420', height: '100', viewBox: '0 0 420 100' }),
        'position:absolute;left:0;top:0',
      )
      const path = svgNode('path', { transform: 'translate(10 77.53)', d: word })
      svg.append(styled(path, 'fill:var(--brand-wordmark)'))
      const text = styled(
        document.createElement('div'),
        'position:absolute;left:10px;top:0;font-size:78px;line-height:1;white-space:nowrap',
      )
      const probe = styled(document.createElement('span'), 'display:inline-block;width:0;height:0')
      text.append(document.querySelector('main h1 .gladoffice-wordmark')!.cloneNode(true), probe)
      box.append(svg, text)
      document.body.append(box)
      text.style.top = `${77.53 - probe.getBoundingClientRect().bottom}px`
    }, word)
    await page.evaluate(() => document.fonts.ready)
    const shot = async (show: 'svg' | 'div') => {
      await page.evaluate((show) => {
        const box = document.getElementById('wordmark-check')!
        box.querySelector('svg')!.style.visibility = show === 'svg' ? 'visible' : 'hidden'
        box.querySelector('div')!.style.visibility = show === 'div' ? 'visible' : 'hidden'
      }, show)
      return (await page.screenshot({ clip: { x: 0, y: 0, width: 420, height: 100 } })).toString(
        'base64',
      )
    }
    const logo = await shot('svg')
    const text = await shot('div')
    // the share of ink pixels that differ by more than a quarter of the range, within a pixel
    const differ = (a: string, b: string) =>
      page.evaluate(
        async ([a, b]) => {
          const pixels = async (png: string) => {
            // an <img>: the page's policy allows data: pictures, not data: fetches
            const element = new Image()
            element.src = `data:image/png;base64,${png}`
            await element.decode()
            const image = await createImageBitmap(element)
            const canvas = new OffscreenCanvas(image.width, image.height)
            const context = canvas.getContext('2d')!
            context.drawImage(image, 0, 0)
            return context.getImageData(0, 0, image.width, image.height)
          }
          const [first, second] = [await pixels(a!), await pixels(b!)]
          const [p, q] = [first.data, second.data]
          // in device pixels: WebKit's desktop device draws at twice the CSS pixels
          const width = first.width
          const ground = [p[0]!, p[1]!, p[2]!]
          let ink = 0
          let off = 0
          for (let i = 0; i < p.length; i += 4) {
            const inkHere = (data: Uint8ClampedArray) =>
              Math.abs(data[i]! - ground[0]!) +
                Math.abs(data[i + 1]! - ground[1]!) +
                Math.abs(data[i + 2]! - ground[2]!) >
              48
            if (inkHere(p) || inkHere(q)) ink++
            // a pixel is off when no pixel within one of it in the other picture is close:
            // antialiasing on an edge moves by under a pixel, a wrong weight by several
            const near = (j: number) =>
              Math.abs(p[i]! - q[j]!) +
                Math.abs(p[i + 1]! - q[j + 1]!) +
                Math.abs(p[i + 2]! - q[j + 2]!) <=
              192
            const x = (i / 4) % width
            let close = false
            for (let dy = -1; dy <= 1 && !close; dy++)
              for (let dx = -1; dx <= 1 && !close; dx++) {
                const j = i + (dy * width + dx) * 4
                if (j >= 0 && j < q.length && x + dx >= 0 && x + dx < width) close = near(j)
              }
            if (!close) off++
          }
          return off / ink
        },
        [a, b],
      )
    const off = await differ(logo, text)
    test.info().annotations.push({ type: `${scheme} off`, description: off.toFixed(4) })
    expect(off, scheme).toBeLessThan(0.03)
    // a wrong weight is caught: "Glad" at 400 differs far more
    await page.addStyleTag({
      content: '#wordmark-check .gladoffice-wordmark-glad{font-weight:400}',
    })
    const wrong = await differ(logo, await shot('div'))
    test
      .info()
      .annotations.push({ type: `${scheme} wrong weight off`, description: wrong.toFixed(4) })
    expect(wrong, scheme).toBeGreaterThan(0.1)
  }
})
