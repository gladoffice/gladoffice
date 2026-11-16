// SPDX-License-Identifier: Apache-2.0
// The static site pages (docs/spec/site-pages.md) on the production build.
import { expect, test, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { SITE_DICTIONARIES } from '../../apps/web/site'
import { gladofficeLogo } from '../../apps/web/src/logo'
import { brandText, WORDMARK_HTML } from '../../apps/web/src/wordmark'
import { htmlLang, LANGS, type Lang } from '@gladoffice/i18n'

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
          // the top bar's GitHub mark; the About dialog's and the footer's links are text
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

test('rendered app links stay safe across Home, About, AI settings and the install guide', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator('#panels')).toBeVisible()
  await checkExternalAnchors(page)
  await page.locator('#about-button').click()
  await expect(page.locator('#about-dialog')).toBeVisible()
  await checkExternalAnchors(page)
  await page.locator('#about-install').click()
  await expect(page.locator('#install-dialog')).toBeVisible()
  // the desktop downloads, then the install steps (no install prompt here)
  await checkExternalAnchors(page)
  await page.locator('#install-light').click()
  await page.locator('.install-others summary').click()
  await checkExternalAnchors(page)
  await page.keyboard.press('Escape')
  await page.locator('#ai-button').click()
  await expect(page.locator('#ai-dialog #provider')).toBeVisible()
  for (const provider of ['anthropic', 'openai', 'gemini', 'custom']) {
    await page.locator('#provider').selectOption(provider)
    await checkExternalAnchors(page)
  }
})

/** every request the page makes, to check that none leaves the site */
function record(page: Page): string[] {
  const requests: string[] = []
  page.on('request', (request) => requests.push(request.url()))
  return requests
}

async function waitForLanguageMenu(page: Page): Promise<void> {
  const list = page.locator('.language-list')
  await expect(list).toBeVisible()
  // Let the real entrance finish before native-link clicks with scripts disabled. Poll:
  // with scripts disabled, Firefox never settles a page promise such as `finished`.
  await expect
    .poll(() =>
      list.evaluate(
        (element) =>
          element.getAnimations().filter((animation) => animation.playState !== 'finished').length,
      ),
    )
    .toBe(0)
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

test('the About dialog links all three pages in the interface language', async ({
  page,
  context,
}) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('gladoffice-lang')) localStorage.setItem('gladoffice-lang', 'zh')
  })
  await page.goto('/')
  await page.locator('#about-button').click()
  const about = page.locator('#about-dialog')
  await expect(about).toBeVisible()
  await expect(about.locator('#about-page-link')).toHaveAttribute('href', 'zh/about')
  await expect(about.locator('#privacy-page-link')).toHaveAttribute('href', 'zh/privacy')
  await expect(about.locator('#licenses-page-link')).toHaveAttribute('href', 'zh/licenses')
  const opened = context.waitForEvent('page')
  await about.locator('#licenses-page-link').click()
  const credits = await opened
  await credits.waitForLoadState()
  expect(new URL(credits.url()).pathname).toBe('/zh/licenses')
  await expect(credits.locator('html')).toHaveAttribute('lang', 'zh-CN')
  await credits.close()
  await page.evaluate(() => localStorage.setItem('gladoffice-lang', 'fr'))
  await page.reload()
  await page.locator('#about-button').click()
  await expect(page.locator('#about-page-link')).toHaveAttribute('href', 'fr/about')
  await expect(page.locator('#privacy-page-link')).toHaveAttribute('href', 'fr/privacy')
  await expect(page.locator('#licenses-page-link')).toHaveAttribute('href', 'fr/licenses')
  // every interface language has pages of its own (site-pages.md: all 21 languages)
  await page.evaluate(() => localStorage.setItem('gladoffice-lang', 'pt'))
  await page.reload()
  await page.locator('#about-button').click()
  await expect(page.locator('#about-page-link')).toHaveAttribute('href', 'pt/about')
  await expect(page.locator('#privacy-page-link')).toHaveAttribute('href', 'pt/privacy')
  await expect(page.locator('#licenses-page-link')).toHaveAttribute('href', 'pt/licenses')
})

test("the Home panel's footer links all four pages in the interface language", async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('gladoffice-lang')) localStorage.setItem('gladoffice-lang', 'zh')
  })
  await page.goto('/')
  const home = page.locator('#home-panel')
  await expect(home.locator('#footer-about-link')).toHaveAttribute('href', 'zh/about')
  await expect(home.locator('#footer-privacy-link')).toHaveAttribute('href', 'zh/privacy')
  await expect(home.locator('#footer-licenses-link')).toHaveAttribute('href', 'zh/licenses')
  await expect(home.locator('#footer-styles-link')).toHaveAttribute('href', 'styles/zh/')
  await page.evaluate(() => localStorage.setItem('gladoffice-lang', 'ko'))
  await page.reload()
  await expect(home.locator('#footer-about-link')).toHaveAttribute('href', 'ko/about')
  await expect(home.locator('#footer-privacy-link')).toHaveAttribute('href', 'ko/privacy')
  await expect(home.locator('#footer-licenses-link')).toHaveAttribute('href', 'ko/licenses')
  await expect(home.locator('#footer-styles-link')).toHaveAttribute('href', 'styles/ko/')
  await page.evaluate(() => localStorage.setItem('gladoffice-lang', 'pt'))
  await page.reload()
  // every interface language has pages of its own (site-pages.md: all 21 languages)
  await expect(home.locator('#footer-about-link')).toHaveAttribute('href', 'pt/about')
  await expect(home.locator('#footer-privacy-link')).toHaveAttribute('href', 'pt/privacy')
  await expect(home.locator('#footer-licenses-link')).toHaveAttribute('href', 'pt/licenses')
  // the style site has Portuguese
  await expect(home.locator('#footer-styles-link')).toHaveAttribute('href', 'styles/pt/')
  const opened = page.waitForEvent('popup')
  await home.locator('#footer-licenses-link').click()
  const credits = await opened
  await expect(credits.getByRole('heading', { level: 1 })).toHaveText(
    SITE_DICTIONARIES.pt!.licensesTitle,
  )
  await credits.close()
})

test("the header's About button opens the About dialog", async ({ page, context }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'About GladOffice' }).click()
  const about = page.getByRole('dialog', { name: 'About GladOffice' })
  await expect(about).toBeVisible()
  const opened = context.waitForEvent('page')
  await about.getByRole('link', { name: 'More about GladOffice' }).click()
  const page2 = await opened
  await page2.waitForLoadState()
  expect(new URL(page2.url()).pathname).toBe('/about')
  await expect(page2.getByRole('heading', { level: 1 })).toHaveText('About GladOffice')
  await expect(page2.locator('main').getByText(/^Version \d+\.\d+\.\d+/)).toBeVisible()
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
    await expect(page.getByRole('heading', { level: 2 })).toHaveCount(11)
    for (const [file, content] of [
      ['LICENSE', 'GladOffice licensing'],
      ['NOTICE', 'GenOffice'],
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
      if (file !== 'NOTICE') expect(text).not.toMatch(/genoffice|genspark/i)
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
}) => {
  // four pages in every site language, with and without scripts: a slow budget
  test.setTimeout(300_000)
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
      await page.locator('.site-navigation summary').click()
      // the site links (on a phone the bar's About and theme items follow them)
      for (const link of await page.locator('.site-nav a:not(.site-nav-tool)').all()) {
        expect(
          // lines of the link's text; its label sits in a span (one grid item beside the
          // hidden bold copy) and may hold the wordmark's spans, so count the text's lines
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
      await page.locator('.site-navigation summary').click()
      await page.locator('.language-button').press('Enter')
      const list = page.locator('.language-list')
      await expect(list).toBeVisible()
      const box = (await list.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(320)
      expect(box.y + box.height).toBeLessThanOrEqual(740)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
      expect(
        await page.locator('.language-button').evaluate((el) => getComputedStyle(el).cursor),
      ).toBe('pointer')
      expect(
        await list
          .locator('a')
          .first()
          .evaluate((el) => getComputedStyle(el).cursor),
      ).toBe('pointer')
      await page.locator('.language-button').press('ArrowDown')
      await expect(list.locator('a').first()).toBeFocused()
      await page.keyboard.press('End')
      await expect(list.locator('a').last()).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(list).toBeHidden()
      await expect(page.locator('.language-button')).toBeFocused()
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
  expect(await page.evaluate(() => localStorage.getItem('gladoffice-theme'))).toBeNull()
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.locator('#theme-button').click()
  await expect(page.locator('#theme-button [data-icon="moon"]')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('gladoffice-theme'))).toBe('dark')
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
    if (location.protocol !== 'file:') localStorage.setItem('gladoffice-theme', 'light')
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
  // every control stays in the bar down to 320 px, About and the theme switch in the site
  // links' menu from 650 px, GitHub below 640 px (shell.md, Top bar)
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
          // on a phone About and the theme switch move into the site links' menu
          const phone = width <= 650
          for (const control of ['#theme-button', '#about-button', '#github-link'])
            if (phone) await expect(page.locator(control), control).toBeHidden()
          for (const control of await page
            .locator(
              phone
                ? '.brand, .language-button'
                : '.brand, .language-button, #theme-button, #about-button, #github-link',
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

test('static top bars share Home controls without AI and open About in place', async ({
  page,
  context,
}) => {
  await page.goto('/')
  const controls = () =>
    page
      .locator(
        'header .brand, header .language-button, header #theme-button, header #about-button, header #github-link',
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
  await page.locator('#about-button').click()
  // the app's Install entry (a link to #/install) is the app's alone: a static page has no
  // install offer of its own (shell.md, Install › Address)
  const appDialog = await page
    .locator('#about-dialog')
    .evaluate((dialog) =>
      [...dialog.querySelectorAll('h2, .about-version, a:not(.about-install)')].map((node) =>
        node.textContent?.trim(),
      ),
    )
  for (const path of ['/about', '/privacy', '/licenses', '/404.html']) {
    await page.goto(path)
    expect(await controls(), path).toEqual(home)
    await expect(page.locator('#ai-button')).toHaveCount(0)
    const about = page.locator('#about-button')
    if (path === '/privacy') await about.press('Space')
    else await about.click()
    const dialog = page.getByRole('dialog', { name: 'About GladOffice' })
    await expect(dialog).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`${path.replace('.', '\\.')}$`))
    expect(
      await dialog.evaluate((node) =>
        [...node.querySelectorAll('h2, .about-version, a')].map((item) => item.textContent?.trim()),
      ),
      path,
    ).toEqual(appDialog)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(about).toBeFocused()
    await about.click()
    await dialog.getByRole('button', { name: 'Close' }).click()
    await expect(dialog).toBeHidden()
  }
  // the page's links resolve from the page, not the app root
  await page.goto('/zh/about')
  await page.locator('#about-button').click()
  const zh = page.locator('#about-dialog')
  await expect(zh.locator('h2')).toHaveText('关于GladOffice')
  await expect(zh.locator('#privacy-page-link')).toHaveAttribute('href', '../zh/privacy')
  await zh.locator('#privacy-page-link').evaluate((link) => link.removeAttribute('target'))
  await zh.locator('#privacy-page-link').click()
  await expect(page).toHaveURL(/\/zh\/privacy$/)
  // a modified click still follows the link into the app
  const opened = context.waitForEvent('page')
  await page.locator('#about-button').click({ modifiers: ['ControlOrMeta'] })
  const tab = await opened
  await expect(tab.locator('#about-dialog')).toBeVisible()
  await expect(tab).toHaveURL(/#\/about$/)
  await tab.close()
  await expect(page.locator('#about-dialog')).toBeHidden()
  await page.goto('/#/home')
  await page.evaluate(() => {
    location.hash = '/about'
  })
  await expect(page.locator('#about-dialog')).toBeVisible()
})

test('a click outside the About dialog closes it, in the app and on a static page', async ({
  page,
}) => {
  for (const path of ['/#/home', '/privacy']) {
    await page.goto(path)
    await page.locator('#about-button').click()
    const about = page.locator('#about-dialog')
    await expect(about).toBeVisible()
    // a click inside keeps it open
    await page.locator('#about-title').click()
    await expect(about).toBeVisible()
    // the backdrop: the top-left corner of the window, outside the centred dialog
    await page.mouse.click(5, 5)
    await expect(about).toBeHidden()
  }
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
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      for (const dir of ['ltr', 'rtl']) {
        await page.goto('/privacy')
        await page.locator('html').evaluate((el, dir) => el.setAttribute('dir', dir), dir)
        const nav = page.locator('header .site-nav')
        const menu = page.locator('.site-navigation')
        const button = menu.locator('summary')
        if (width < 1051) {
          await expect(nav).toBeHidden()
          await button.press('Enter')
        } else await expect(button).toBeHidden()
        await expect(nav).toBeVisible()
        await expect(nav.getByRole('link', { name: 'Privacy', exact: true })).toHaveAttribute(
          'aria-current',
          'page',
        )
        const bounds = (await nav.boundingBox())!
        expect(bounds.x).toBeGreaterThanOrEqual(0)
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
        if (width < 1051) {
          await button.press('ArrowDown')
          await expect(nav.getByRole('link', { name: 'Privacy', exact: true })).toBeFocused()
          await page.keyboard.press('Escape')
          await expect(nav).toBeHidden()
          await expect(button).toBeFocused()
          await button.click()
          await page.mouse.click(4, 400)
          await expect(nav).toBeHidden()
          await button.click()
        }
        await nav.getByRole('link', { name: 'Licenses', exact: true }).click()
        await expect(page).toHaveURL(/\/licenses$/)
        await expect(page.locator('h1')).toHaveText('Licences & credits')
      }
    }
  }
  const touch = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })
  const phone = await touch.newPage()
  await phone.goto(new URL('/privacy', page.url()).href)
  await phone.locator('.site-navigation summary').tap()
  await phone.locator('header .site-nav').getByRole('link', { name: 'About', exact: true }).tap()
  await expect(phone.locator('h1')).toHaveText('About GladOffice')
  await touch.close()
})

test("on a phone About and the theme switch are in the site links' menu", async ({ page }) => {
  for (const [path, about, toDark] of [
    ['/about', 'About GladOffice', 'Switch to dark theme'],
    ['/ar/privacy', null, null],
  ] as const) {
    await page.setViewportSize({ width: 1280, height: 844 })
    await page.goto(path)
    const bar = page.locator('header.shell-bar')
    const tools = bar.locator('.site-nav .site-nav-tool')
    await expect(bar.locator('#about-button')).toBeVisible()
    await expect(bar.locator('#theme-button')).toBeVisible()
    for (const tool of await tools.all()) await expect(tool).toBeHidden()
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(bar.locator('#about-button')).toBeHidden()
    await expect(bar.locator('#theme-button')).toBeHidden()
    await bar.locator('.site-navigation summary').click()
    const item = tools.first()
    const theme = bar.locator('.site-nav [data-theme-item]')
    await expect(item).toBeVisible()
    await expect(theme).toBeVisible()
    if (about) await expect(item).toHaveAccessibleName(about)
    if (toDark) await expect(theme).toHaveAccessibleName(toDark)
    // the menu stays inside the window, mirrored in a right-to-left language
    const menu = (await bar.locator('.site-nav').boundingBox())!
    expect(menu.x).toBeGreaterThanOrEqual(0)
    expect(menu.x + menu.width).toBeLessThanOrEqual(390)
    if (path.startsWith('/ar')) expect(menu.x).toBeLessThan(390 / 2)
    for (const tool of [item, theme])
      expect((await tool.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    const html = page.locator('html')
    const before = await html.getAttribute('data-theme')
    await theme.click()
    await expect(html).toHaveAttribute('data-theme', before === 'dark' ? 'light' : 'dark')
    await item.click()
    await expect(page.locator('#about-dialog')).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`${path}$`))
    await page.keyboard.press('Escape')
  }
  // the app's Home has no site links' menu: its bar keeps About and the theme switch
  await page.goto('/')
  await expect(page.locator('header #about-button')).toBeVisible()
  await expect(page.locator('header #theme-button')).toBeVisible()
  await expect(page.locator('header .site-nav-tool')).toHaveCount(0)
})

test('static navigation works without JavaScript on desktop and phones', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(`${baseURL}/privacy`)
    if (width === 390) await page.locator('.site-navigation summary').click()
    await page.locator('header .site-nav').getByRole('link', { name: 'About', exact: true }).click()
    await expect(page.locator('h1')).toHaveText('About GladOffice')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  await context.close()
})

test("the GitHub link is in the top bar from 640 px and in the site links' menu below, with touch-size targets on phones", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ hasTouch: true })
  const page = await context.newPage()
  for (const width of [640, 639, 390, 320, 280]) {
    await page.setViewportSize({ width, height: 844 })
    for (const path of ['/', '/about', '/zh/privacy']) {
      await page.goto(`${baseURL}${path}`)
      const inMenu = width < 640 && path !== '/'
      let github = page.locator('header #github-link')
      if (inMenu) {
        // the bar's link is hidden; the site links' menu ends with it (shell.md, Top bar)
        await expect(github, `${width} ${path}`).toBeHidden()
        await page.locator('.site-navigation summary').click()
        github = page.locator('header .site-nav .site-nav-tool').last()
        await expect(github).toHaveAttribute('href', 'https://github.com/gladoffice/gladoffice')
        await expect(github).toHaveAttribute('target', '_blank')
        await expect(github).toHaveAttribute('rel', 'noopener noreferrer')
        await expect(github.locator('svg')).toBeVisible()
      }
      await expect(github, `${width} ${path}`).toBeVisible()
      const box = (await github.boundingBox())!
      expect(box.x + box.width, `${width} ${path}`).toBeLessThanOrEqual(width)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      // a coarse pointer: 44 px tall, and from 320 px no narrower than a mouse screen's 32 px
      if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
        expect(Math.round(box.height), `${width} ${path}`).toBeGreaterThanOrEqual(44)
        if (width >= 320)
          expect(Math.round(box.width), `${width} ${path}`).toBeGreaterThanOrEqual(32)
      }
    }
  }
  await context.close()
})

// The style site under /styles/ wears this top bar (docs/spec/styles-site.md, Top bar); a
// preview without a style-site build beside the app (dist-styles/, served on /styles/ by the
// local servers) skips this: there the address is missing, or answered with the app's page.
test('the style site wears the static top bar and shares the theme choice', async ({ page }) => {
  const home = await page.request.get('/styles/zh/')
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
          '#about-button',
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
  const styles = await bar('/styles/zh/woodcut')
  expect(styles.controls).toEqual(about.controls)
  // the same height and type; a style page's bar wears its style's colours
  // (docs/spec/styles-site.md, Top bar, The bar wears the style)
  // (Firefox serializes the style site's minified font stack without its quotes)
  const shape = (bar: string[]) => [bar[0], bar[3]!.replaceAll('"', '')]
  expect(shape(styles.bar)).toEqual(shape(about.bar))
  // the same links, only the current one differs: About there, Styles here
  expect(styles.links.map((l) => l[0])).toEqual(about.links.map((l) => l[0]))
  // a plain link has the same weight and underline on both, and so does the current one
  // (About there, Styles here); their colours are the style's
  expect(styles.links[0]!.slice(2)).toEqual(about.links[1]!.slice(2))
  expect(styles.links[3]!.slice(2)).toEqual(about.links[0]!.slice(2))
  // the theme choice is one for the origin
  await page.goto('/zh/about')
  await page.locator('#theme-button').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.goto('/styles/zh/woodcut')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('#theme-button')).toHaveAccessibleName('主题：深色')
  await page.locator('#theme-button').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.goto('/zh/about')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  // About opens in place on the style page too
  await page.goto('/styles/zh/woodcut')
  await page.locator('#about-button').click()
  await expect(page.locator('#about-dialog')).toBeVisible()
  await expect(page.locator('#about-dialog h2')).toHaveText('关于GladOffice')
})

// docs/spec/shell.md, Site footer: one footer on Home, the static pages and the style site
test('the site footer is the same on Home, About and a style page, and GitHub opens in a new tab', async ({
  page,
  context,
}) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('gladoffice-lang')) localStorage.setItem('gladoffice-lang', 'zh')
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
    ['/styles/zh/', SITE_DICTIONARIES.zh!.navStyles, null],
    ['/zh/knowledge', SITE_DICTIONARIES.zh!.navKnowledge, null],
    ['/zh/about', SITE_DICTIONARIES.zh!.navAbout, null],
    ['/zh/privacy', SITE_DICTIONARIES.zh!.navPrivacy, null],
    ['/zh/licenses', SITE_DICTIONARIES.zh!.navLicenses, null],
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
  const styles = await page.request.get('/styles/zh/')
  if (styles.ok() && !(await styles.text()).includes('id="app"')) {
    const style = await read('/styles/zh/woodcut', 'body >')
    expect(style.links.map(([path, text, label]) => [path, text || null, label])).toEqual(expected)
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
    await page.evaluate(
      ({ word, html }) => {
        const box = document.createElement('div')
        box.id = 'wordmark-check'
        box.style.cssText =
          'position:fixed;left:0;top:0;width:420px;height:100px;z-index:99999;background:var(--surface)'
        box.innerHTML = `<svg width="420" height="100" viewBox="0 0 420 100" style="position:absolute;left:0;top:0"><path transform="translate(10 77.53)" d="${word}" style="fill:var(--brand-wordmark)"/></svg><div style="position:absolute;left:10px;top:0;font-size:78px;line-height:1;white-space:nowrap">${html}<span class="probe" style="display:inline-block;width:0;height:0"></span></div>`
        document.body.append(box)
        const text = box.querySelector('div')!
        const baseline = text.querySelector('.probe')!.getBoundingClientRect().bottom
        text.style.top = `${77.53 - baseline}px`
      },
      { word, html: WORDMARK_HTML },
    )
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
