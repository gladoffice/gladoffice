// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, Brand wordmark: the name GladOffice drawn like the logo's wordmark.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { siteChrome, sitePageFiles } from '../config/site-pages'
import { SITE_DICTIONARIES, type SiteKey } from '../site'
import { gladofficeLogo, gladofficeMark } from '../src/logo'
import { BRAND_TOKEN, brandHtml, brandText, WORDMARK_HTML } from '../src/wordmark'

const ROOT = resolve(import.meta.dirname, '..')
const REPO = resolve(ROOT, '../..')
const read = (path: string) => readFileSync(resolve(REPO, path), 'utf8')
/** Svelte's server markers (`<!--[-1-->`, `<!---->`…), which the browser ignores */
const unmark = (html: string) => html.replace(/<!--[^>]*-->/g, '')
/** the strings that show the name as the wordmark */
const SITE_KEYS: SiteKey[] = ['openApp', 'aboutTitle', 'aboutIntro']
const STYLE_LANGS = Object.keys(SITE_DICTIONARIES)

const options = { version: '1.2.3 (abc1234)', siteUrl: 'https://gladoffice.com/' }
const files = await sitePageFiles(options)

it('all vector copies of the mark share the same ring and smile', () => {
  const copies = [
    'web/public/gladoffice-logo.svg',
    'web/public/gladoffice-logo-v.svg',
    'web/public/favicon.svg',
    'styles-site/public/favicon.svg',
    'styles-site/src/components/GladMark.svelte',
    'desktop/scripts/app-icon.svg',
  ]
  for (const svg of [
    gladofficeLogo,
    gladofficeMark,
    ...copies.map((file) => read(`apps/${file}`)),
  ]) {
    const mark = JSDOM.fragment(svg)
    expect(mark.querySelector('circle[cx="8"][cy="8"][r="7"][stroke-width="2"]')).not.toBeNull()
    expect(
      mark.querySelector('path[d="M5 9Q8 12 11 9"][stroke-width="1.5"][stroke-linecap="round"]'),
    ).not.toBeNull()
  }
})

describe('brand wordmark', () => {
  it('the brand wordmark markup is the same in Svelte and in HTML strings', () => {
    expect(WORDMARK_HTML).toBe(
      '<span class="gladoffice-wordmark" translate="no"><span class="gladoffice-wordmark-glad">Glad</span>Office</span>',
    )
    expect(brandText('Open {brand}')).toBe('Open GladOffice')
    expect(brandHtml('Open {brand}')).toBe(`Open ${WORDMARK_HTML}`)
    // BrandText.svelte in the top bar: the pill's content is brandHtml of its label
    for (const lang of ['en', 'ja', 'ar'] as const) {
      const file = lang === 'en' ? 'about.html' : `${lang}/about.html`
      const pill = new JSDOM(files[file]!).window.document.querySelector('a.site-nav-open')!
      expect(unmark(pill.firstElementChild!.innerHTML), file).toBe(
        brandHtml(SITE_DICTIONARIES[lang]!.openApp),
      )
      expect(pill.getAttribute('data-label'), file).toBe(
        brandText(SITE_DICTIONARIES[lang]!.openApp),
      )
      expect(pill.textContent, file).toContain('GladOffice')
    }
  })

  it('brand strings keep the {brand} placeholder in every language', () => {
    const once = (text: string, where: string) => {
      expect(text.split(BRAND_TOKEN).length - 1, where).toBe(1)
      expect(text, where).not.toContain('GladOffice')
    }
    expect(Object.keys(SITE_DICTIONARIES)).toHaveLength(21)
    for (const [lang, strings] of Object.entries(SITE_DICTIONARIES))
      for (const key of SITE_KEYS) once(strings![key], `site ${lang} ${key}`)
    // the style site's own fallback label
    for (const file of STYLE_LANGS) {
      const source = read(`apps/styles-site/src/i18n/${file}.ts`)
      const match = /\n {2}openGladOffice: '([^']*)'/.exec(source)
      expect(match, file).not.toBeNull()
      once(match![1]!, `styles ${file} openGladOffice`)
    }
    // the Help site's introLead: apps/styles-site/tests/help-brand.test.ts
  })

  it('the static pages and the sites use the brand wordmark in the listed places', async () => {
    for (const [file, html] of Object.entries(files)) {
      const doc = new JSDOM(html).window.document
      // the inline style sheet carries the fonts as data URLs: no request of their own
      const css = [...doc.querySelectorAll('style')].map((s) => s.textContent).join('\n')
      expect(css, file).toContain('.gladoffice-wordmark')
      expect(css.match(/url\(data:font\/woff2;base64,/g), file).toHaveLength(2)
      expect(css, file).not.toContain('wordmark-glad.woff2')
      expect(doc.querySelector('a.site-nav-open .gladoffice-wordmark'), file).not.toBeNull()
      if (/(^|\/)about\.html$/.test(file)) {
        expect(doc.querySelector('main h1 .gladoffice-wordmark'), file).not.toBeNull()
        expect(doc.querySelector('main .site-lead .gladoffice-wordmark'), file).not.toBeNull()
        expect(doc.title, file).toContain('GladOffice')
        expect(doc.title, file).not.toContain(BRAND_TOKEN)
      }
      expect(html, file).not.toContain(BRAND_TOKEN)
    }
    // the style and Help sites' and the docs' bars come from the same renderer
    const chrome = await siteChrome({
      version: options.version,
      langs: ['en', 'de'],
      labels: () => SITE_DICTIONARIES.en!,
      sectionName: () => 'GladOffice Styles',
    })
    for (const [lang, bar] of Object.entries(chrome.bars)) {
      const pill = new JSDOM(bar!.topbar).window.document.querySelector('a.site-nav-open')!
      expect(unmark(pill.firstElementChild!.innerHTML), lang).toBe(
        brandHtml(SITE_DICTIONARIES[lang as 'en' | 'de']!.openApp),
      )
      expect(bar!.topbar).not.toContain(BRAND_TOKEN)
    }
    // the Help intro line, and the sites' layouts load the rules and preload the fonts
    const line = read('apps/styles-site/src/help/components/GladLine.astro')
    // (since 5e06c57ffd the line goes through a local renderText wrapper that resolves no page ids)
    expect(line).toContain('const text = (t: string) => renderText(t')
    // the logo link (owner, 2026-11-17) wraps {brand} before brandHtml sees the line
    expect(line).toMatch(/brandHtml\(\s*text\(s\.introLead\)/)
    for (const layout of [
      'apps/styles-site/src/layouts/Page.astro',
      'apps/styles-site/src/help/layouts/HelpPage.astro',
      'apps/styles-site/src/docs/layouts/DocsPage.astro',
    ]) {
      const source = read(layout)
      expect(source, layout).toMatch(/import '@gladoffice\/ui\/wordmark\.css'/)
      for (const font of ['wordmark-glad', 'wordmark-office'])
        expect(source, layout).toMatch(new RegExp(`@gladoffice/ui/fonts/${font}\\.woff2\\?url'`))
      expect(source.match(/rel="preload"[^>]*as="font"[^>]*crossorigin/g), layout).toHaveLength(2)
    }
    // the app's own bundle never loads the font (the first open makes no new request)
    expect(read('apps/web/src/main.ts')).not.toContain('wordmark')
    // it compiles the shell components for the style site's bars: slow on a loaded machine
  }, 120_000)

  it('the wordmark fonts are two tiny WOFF2 subsets', () => {
    for (const file of ['wordmark-glad.woff2', 'wordmark-office.woff2']) {
      const data = readFileSync(resolve(REPO, 'packages/ui/src/fonts', file))
      expect(data.subarray(0, 4).toString('latin1'), file).toBe('wOF2')
      expect(data.length, file).toBeLessThan(1024)
    }
  })
  it("the wordmark in the static pages' text keeps the text colour", () => {
    const css = read('apps/web/site/site.css')
    expect(css).toMatch(/main \.gladoffice-wordmark\s*\{\s*color:\s*inherit;/)
  })
})
