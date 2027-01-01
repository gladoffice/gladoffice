// SPDX-License-Identifier: Apache-2.0
// docs/spec/site-pages.md: the static site pages the build writes.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { htmlDir, htmlLang, LANGS, type Lang } from '@gladoffice/i18n'
import { JSDOM, type DOMWindow } from 'jsdom'
import { describe, expect, it, vi } from 'vitest'
import { render } from 'svelte/server'
import { loadShellComponents } from '../config/topbar-renderer'
import {
  decorateExternalLinks,
  CLOUDFLARE_PRIVACY,
  CC0,
  CC_BY_SA,
  CONTACT,
  CONVERTER_BUILD,
  CONNECTOR_COMMANDS,
  CONNECTOR_SCRIPTS,
  GITHUB,
  sectionChrome,
  LIBREOFFICE_COMMIT,
  LIBREOFFICE_SOURCE,
  lowPriorityScripts,
  NAV_PAGES,
  notFoundFiles,
  PRIVACY_UPDATED,
  SITE_PAGES,
  siteLangs,
  siteChrome,
  sitePageFiles,
  withAppTheme,
} from '../config/site-pages'
import { SITE_DICTIONARIES, type SiteStrings } from '../site'
import { en } from '../site/en'
import { headersForPath, parseStaticHeaders } from '../config/static-headers'
import { githubMark, movingIcon } from '../src/icons'
import { en as shellEn } from '../src/i18n/en'
import shellZh from '../src/i18n/zh'
import shellZhTW from '../src/i18n/zh-TW'
import shellFr from '../src/i18n/fr'
import shellDe from '../src/i18n/de'
import shellEs from '../src/i18n/es'
import shellJa from '../src/i18n/ja'
import shellKo from '../src/i18n/ko'
import shellPt from '../src/i18n/pt'
import shellIt from '../src/i18n/it'
import shellRu from '../src/i18n/ru'
import shellAr from '../src/i18n/ar'
import shellHi from '../src/i18n/hi'
import shellId from '../src/i18n/id'
import shellVi from '../src/i18n/vi'
import shellTh from '../src/i18n/th'
import shellNl from '../src/i18n/nl'
import shellPl from '../src/i18n/pl'
import shellCs from '../src/i18n/cs'
import shellMs from '../src/i18n/ms'
import shellHe from '../src/i18n/he'
import { gladofficeLogo } from '../src/logo'
import { brandText } from '../src/wordmark'
import { sitePagePath, STYLE_SITE_LANGS } from '../src/site-links'

// Former and internal project names, built from parts so this file never spells them.
const INTERNAL_NAMES = new RegExp(
  ['offic' + 'ed', 'one\\s*true\\s*pdf', 'open' + 'artboard', 'svg\\s*' + 'workshop'].join('|'),
  'i',
)

function mockScheme(window: DOMWindow): void {
  window.matchMedia = () => ({ matches: false, addEventListener() {} }) as unknown as MediaQueryList
}

const options = { version: '1.2.3 (abc1234)', siteUrl: 'https://gladoffice.com/' }
// the menu puts Bahasa Indonesia and Bahasa Melayu in its last column (LanguageMenu.svelte)
const swap = { id: 'vi', vi: 'id', ms: 'he', he: 'ms' } as Record<string, Lang>
const menuOrder = LANGS.map((lang) => swap[lang] ?? lang)
const shellStrings = {
  en: shellEn,
  fr: shellFr,
  zh: shellZh,
  'zh-TW': shellZhTW,
  de: shellDe,
  es: shellEs,
  ja: shellJa,
  ko: shellKo,
  pt: shellPt,
  it: shellIt,
  ru: shellRu,
  ar: shellAr,
  hi: shellHi,
  id: shellId,
  vi: shellVi,
  th: shellTh,
  nl: shellNl,
  pl: shellPl,
  cs: shellCs,
  ms: shellMs,
  he: shellHe,
}
const fileLang = (file: string) =>
  (file.includes('/') ? file.split('/')[0] : 'en') as keyof typeof shellStrings
const files = await sitePageFiles(options)
const notFound = await notFoundFiles(options)
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
const attributes = (html: string, name: string) =>
  [...html.matchAll(new RegExp(`\\s${name}="([^"]*)"`, 'g'))].map((m) => m[1]!)
const unescape = (text: string) =>
  text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')

// Credit matching is checked separately from the icon and accessible description above.
const withoutExternalHints = (html: string) =>
  html
    .replace(/ aria-describedby="site-external-link-hint"/g, '')
    .replace(/<svg class="site-external-icon"[\s\S]*?<\/svg>/g, '')

const creditDestinations = [
  ['Svelte', 'https://svelte.dev/'],
  ['GenOffice', 'https://github.com/genspark-ai/genoffice'],
  ['Mainfunc, Inc.', 'https://mainfunc.ai/'],
  ['Genspark', 'https://www.genspark.ai/'],
  ['Tiptap', 'https://tiptap.dev/'],
  ['ProseMirror', 'https://prosemirror.net/'],
  ['Univer', 'https://univer.ai/'],
  ['React', 'https://react.dev/'],
  ['IronCalc', 'https://github.com/ironcalc/ironcalc/'],
  ['Calamine', 'https://github.com/tafia/calamine'],
  ['PDFium', 'https://pdfium.googlesource.com/pdfium/'],
  ['PDF.js', 'https://mozilla.github.io/pdf.js/'],
  ['pdf-lib', 'https://pdf-lib.js.org/'],
  ['Tesseract', 'https://tesseract-ocr.github.io/'],
  ['QuickJS', 'https://bellard.org/quickjs/'],
  ['CodeMirror', 'https://codemirror.net/'],
  ['marked', 'https://marked.js.org/'],
  ['KaTeX', 'https://katex.org/'],
  ['Mermaid', 'https://mermaid.js.org/'],
  ['VexFlow', 'https://vexflow.com/'],
  ['tonal', 'https://github.com/tonaljs/tonal'],
  ['Pretext', 'https://github.com/chenglou/pretext'],
  ['opentype.js', 'https://github.com/opentypejs/opentype.js'],
  ['HarfBuzz', 'https://harfbuzz.github.io/'],
  ['Mediabunny', 'https://github.com/Vanilagy/mediabunny'],
  ['ONNX Runtime', 'https://onnxruntime.ai/'],
  ['U²-Net', 'https://github.com/xuebinqin/U-2-Net'],
  ['MI-GAN', 'https://github.com/Picsart-AI-Research/MI-GAN'],
  ['Real-ESRGAN', 'https://github.com/xinntao/Real-ESRGAN'],
  ['Kokoro', 'https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh'],
  ['LongMaoData', 'https://www.longmaosoft.com/'],
  ['Whisper', 'https://github.com/openai/whisper'],
  ['Silero VAD', 'https://github.com/snakers4/silero-vad'],
  ['OpenCC', 'https://github.com/BYVoid/OpenCC'],
  ['CMUdict', 'https://github.com/cmusphinx/cmudict'],
  ['jieba', 'https://github.com/fxsjy/jieba'],
  ['pypinyin', 'https://github.com/mozillazg/python-pinyin'],
  ['LibreOffice', 'https://www.libreoffice.org/'],
  ['MicroType Express', 'https://github.com/umanwizard/libeot'],
  ['Phosphor Icons', 'https://phosphoricons.com/'],
  ['Octicons', 'https://primer.style/octicons/'],
  ['Fluent UI System Icons', 'https://github.com/microsoft/fluentui-system-icons'],
  ['Lucide', 'https://lucide.dev/'],
  ['ISC', 'https://opensource.org/license/isc-license-txt'],
  ['three.js', 'https://threejs.org/'],
  ['Humaaans', 'https://www.humaaans.com/'],
  ['Open Peeps', 'https://www.openpeeps.com/'],
  ['Kenney', 'https://kenney.nl/'],
  ['OpenScore', 'https://github.com/OpenScore'],
  ['PDMX', 'https://github.com/pnlong/PDMX'],
  ['Mutopia', 'https://www.mutopiaproject.org/'],
  ['MIT', 'https://opensource.org/license/mit/'],
  ['Apache-2.0', 'https://www.apache.org/licenses/LICENSE-2.0'],
  ['SIL Open Font License', 'https://openfontlicense.org/'],
  ['CC0 1.0', 'https://creativecommons.org/publicdomain/zero/1.0/'],
  ['MPL-2.0', 'https://www.mozilla.org/MPL/2.0/'],
  ['BSD', 'https://opensource.org/license/bsd-3-clause/'],
  ['GPL', 'https://www.gnu.org/licenses/gpl-3.0.html'],
  ['AGPL', 'https://www.gnu.org/licenses/agpl-3.0.html'],
  ['LGPL', 'https://www.gnu.org/licenses/lgpl-3.0.html'],
  ['Microsoft', 'https://www.microsoft.com/'],
  ['Adobe', 'https://www.adobe.com/'],
] as const

describe('site pages', () => {
  it('site pages ship in all 21 languages in app menu order', () => {
    expect(siteLangs()).toEqual(LANGS)
    expect(Object.keys(files)).toHaveLength(84)
    expect(Object.keys(notFound)).toHaveLength(21)
    for (const lang of LANGS) {
      const prefix = lang === 'en' ? '' : `${lang}/`
      for (const page of [...SITE_PAGES, '404'] as const) {
        const dom = new JSDOM((page === '404' ? notFound : files)[`${prefix}${page}.html`]!)
        const doc = dom.window.document
        const strings = SITE_DICTIONARIES[lang]!
        expect(doc.documentElement.lang).toBe(htmlLang(lang))
        expect(doc.querySelector('h1')!.textContent).toBe(
          page === '404' ? strings.notFoundTitle : brandText(strings[`${page}Title`]),
        )
        expect(
          [...doc.querySelectorAll('.language-list a')].map((a) => a.getAttribute('lang')),
        ).toEqual(menuOrder.map(htmlLang))
        dom.window.close()
      }
    }
  })

  it('the static top bar markup equals the shared component server render', async () => {
    const { TopBar } = await loadShellComponents()
    for (const page of [...SITE_PAGES, '404'] as const) {
      const html = (page === '404' ? notFound : files)[`${page}.html`]!
      const dom = new JSDOM(html)
      const expected = render(TopBar, {
        props: {
          labels: shellEn,
          version: options.version,
          homeHref: page === '404' ? '/' : './',
          homeFileHref: 'index.html',
          installHref: `${page === '404' ? '/' : './'}#/install`,
          installFileHref: 'index.html#/install',
          lang: 'en',
          languages: siteLangs().map((code) => ({
            code,
            href: `${page === '404' ? '/' : ''}${code === 'en' ? '' : `${code}/`}${page}.html`,
            fileHref: page === '404' ? `${code === 'en' ? '' : `${code}/`}${page}.html` : undefined,
            webHref: page === '404' ? undefined : `${code === 'en' ? '' : `${code}/`}${page}`,
          })),
          staticPage: true,
          siteLinks: [
            {
              label: en.navStyles,
              href: `${page === '404' ? '/' : ''}styles/`,
              fileHref: 'styles/index.html',
              current: false,
            },
            {
              label: en.navHelp,
              href: `${page === '404' ? '/' : ''}help`,
              fileHref: 'help.html',
              current: false,
            },
            {
              label: en.navDocs,
              href: `${page === '404' ? '/' : ''}docs`,
              fileHref: 'docs.html',
              current: false,
            },
            ...(['licenses', 'privacy', 'about'] as const).map((target) => ({
              label:
                en[
                  target === 'about'
                    ? 'navAbout'
                    : target === 'privacy'
                      ? 'navPrivacy'
                      : 'navLicenses'
                ],
              href: `${page === '404' ? '/' : ''}${target}`,
              fileHref: `${target}.html`,
              current: target === page,
            })),
            {
              label: en.openApp,
              href: page === '404' ? '/' : './',
              fileHref: 'index.html',
              className: 'site-nav-open',
            },
          ],
        },
      })
      expect(dom.window.document.querySelector('header')!.outerHTML).toBe(
        JSDOM.fragment(expected.body).querySelector('header')!.outerHTML,
      )
      dom.window.close()
    }
  })

  it('static pages put current-page navigation before the language button without an AI control', () => {
    for (const [file, html] of Object.entries({ ...files, ...notFound })) {
      const dom = new JSDOM(html, { url: `https://gladoffice.com/${file}` })
      const doc = dom.window.document
      const bar = doc.querySelector('header')!
      const nav = bar.querySelector('.site-nav')!
      expect(nav, file).not.toBeNull()
      // the site links only; on a phone they and the bar's icons are in the Menu (shell.md)
      const links = [...nav.querySelectorAll<HTMLAnchorElement>('a')]
      const menu = bar.querySelector('.bar-menu')!
      expect(
        [...menu.querySelectorAll('[data-bar-item]')].map((item) => item.textContent?.trim()),
        file,
      ).toEqual([
        ...links.map((a) => a.dataset.label),
        shellStrings[fileLang(file)].language,
        `${shellStrings[fileLang(file)].switchToDark}${shellStrings[fileLang(file)].switchToLight}`,
        shellStrings[fileLang(file)].downloadStorage,
        shellStrings[fileLang(file)].github,
      ])
      const githubItem = menu.querySelector<HTMLAnchorElement>('[data-github]')!
      expect(githubItem.href, file).toBe('https://github.com/gladoffice/gladoffice')
      expect(githubItem.target, file).toBe('_blank')
      expect(githubItem.rel, file).toBe('noopener noreferrer')
      const lang = fileLang(file)
      const strings = SITE_DICTIONARIES[lang]!
      // the Information menu's order (shell.md, Header; owner decision 2026-11-20)
      expect(links.map((a) => a.textContent)).toEqual([
        strings.navStyles,
        strings.navHelp,
        strings.navDocs,
        strings.navLicenses,
        strings.navPrivacy,
        strings.navAbout,
        brandText(strings.openApp),
      ])
      // Styles and Help: the style site and the Help hub in the page language, the language
      // first; Docs in English (docs/spec/styles-site.md, help-site.md, docs-site.md)
      expect(links.map((a) => new URL(a.href).pathname)).toEqual([
        `/${lang === 'en' ? '' : `${lang}/`}styles/`,
        `/${lang === 'en' ? '' : `${lang}/`}help`,
        '/docs',
        ...(['licenses', 'privacy', 'about'] as const).map(
          (page) => `/${sitePagePath(page, lang, siteLangs())}`,
        ),
        '/',
      ])
      // "Open GladOffice" is the bar's pill (shell.md, Top bar)
      expect(links.map((a) => a.className)).toEqual(['', '', '', '', '', '', 'site-nav-open'])
      const current = nav.querySelector('[aria-current="page"]')
      if (file.endsWith('404.html') || file.endsWith('connector.html')) expect(current).toBeNull()
      else
        expect(new URL((current as HTMLAnchorElement).href).pathname).toBe(
          `/${file.replace(/\.html$/, '')}`,
        )
      // the nav sits beside the disclosure, not inside it (docs/spec/shell.md)
      expect(nav.closest('details'), file).toBeNull()
      expect(bar.querySelector('.site-navigation')!.nextElementSibling).toBe(nav)
      expect(nav.nextElementSibling).toBe(bar.querySelector('.language-menu'))
      expect(bar.querySelector('#ai-button')).toBeNull()
      expect(bar.nextElementSibling?.tagName).toBe('MAIN')
      dom.window.close()
    }
  })

  it('static pages end with the site footer in the page language with the current page marked', () => {
    for (const [file, html] of Object.entries({ ...files, ...notFound })) {
      const dom = new JSDOM(html, { url: `https://gladoffice.com/${file}` })
      const doc = dom.window.document
      const footers = doc.querySelectorAll('footer')
      expect(footers, file).toHaveLength(1)
      const footer = footers[0]!
      expect(footer.classList.contains('site-footer')).toBe(true)
      expect(footer.previousElementSibling?.tagName, file).toBe('MAIN')
      const lang = fileLang(file)
      const strings = SITE_DICTIONARIES[lang]!
      const [logo, ...links] = [...footer.querySelectorAll<HTMLAnchorElement>('a')]
      expect(logo!.getAttribute('aria-label')).toBe(shellStrings[lang].brandHome)
      expect(logo!.querySelector('.gladoffice-logo-word'), file).not.toBeNull()
      expect(new URL(logo!.href).pathname).toBe('/')
      expect(logo!.dataset.fileHref).toBe(`${lang === 'en' ? '' : '../'}index.html`)
      expect(links.map((a) => a.textContent)).toEqual([
        strings.navStyles,
        strings.navHelp,
        strings.navLicenses,
        strings.navPrivacy,
        strings.navAbout,
        'GitHub',
      ])
      expect(links.map((a) => new URL(a.href).pathname)).toEqual([
        `/${lang === 'en' ? '' : `${lang}/`}styles/`,
        `/${lang === 'en' ? '' : `${lang}/`}help`,
        ...(['licenses', 'privacy', 'about'] as const).map(
          (page) => `/${sitePagePath(page, lang, siteLangs())}`,
        ),
        '/gladoffice/gladoffice',
      ])
      const depth = file.split('/').length - 1
      expect(links.slice(0, -1).map((a) => a.dataset.fileHref)).toEqual([
        `${'../'.repeat(depth)}${lang === 'en' ? '' : `${lang}/`}styles/index.html`,
        `${'../'.repeat(depth)}${lang === 'en' ? '' : `${lang}/`}help.html`,
        ...(['licenses', 'privacy', 'about'] as const).map(
          (page) => `${'../'.repeat(depth)}${sitePagePath(page, lang, siteLangs())}.html`,
        ),
      ])
      const current = [...footer.querySelectorAll<HTMLAnchorElement>('[aria-current="page"]')]
      if (file.endsWith('404.html') || file.endsWith('connector.html'))
        expect(current, file).toEqual([])
      else
        expect(current.map((a) => new URL(a.href).pathname)).toEqual([
          `/${file.replace(/\.html$/, '')}`,
        ])
      const github = links.at(-1)!
      expect(github.href).toBe(GITHUB)
      expect(github.target).toBe('_blank')
      expect(github.rel).toBe('noopener noreferrer')
      const hint = doc.getElementById(github.getAttribute('aria-describedby')!)!
      expect(hint.textContent).toBe(strings.opensInNewTab)
      for (const a of [logo!, ...links.slice(0, -1)]) expect(a.hasAttribute('target')).toBe(false)
      dom.window.close()
    }
  })

  it('the Styles, Help and Docs footers end with the licence line, its Creative Commons links in a new tab', async () => {
    const chrome = await siteChrome({
      version: options.version,
      langs: STYLE_SITE_LANGS as Lang[],
      labels: () => {
        throw new Error('every style-site language has static pages')
      },
      sectionName: () => 'GladOffice Styles',
    })
    const sections = await Promise.all(
      (['help', 'docs'] as const).map((section) =>
        sectionChrome({
          section,
          version: options.version,
          langs: STYLE_SITE_LANGS as Lang[],
          labels: () => {
            throw new Error('every language has static pages')
          },
          sectionName: () => `GladOffice ${section}`,
        }),
      ),
    )
    for (const [lang, html] of (STYLE_SITE_LANGS as Lang[]).flatMap((code) => [
      [code, chrome.bars[code]!.footer] as const,
      ...sections.map((s) => [code, s.bars[code]!.footer] as const),
    ])) {
      const footer = JSDOM.fragment(html).querySelector('footer')!
      const line = footer.querySelector('.site-footer-licence')!
      expect(footer.lastElementChild?.previousElementSibling, lang).toBe(line)
      const template = SITE_DICTIONARIES[lang]!.footerLicence
      expect(line.textContent, lang).toBe(
        template
          .replace('{text}', 'CC BY-SA 4.0')
          .replace('{pictures}', 'CC0')
          .replace('{code}', 'Apache-2.0'),
      )
      expect(
        [...line.querySelectorAll('a')].map((a) => [
          a.textContent,
          a.getAttribute('href'),
          a.getAttribute('target'),
          a.getAttribute('rel'),
          a.getAttribute('aria-describedby'),
        ]),
        lang,
      ).toEqual([
        [
          'CC BY-SA 4.0',
          'https://creativecommons.org/licenses/by-sa/4.0/legalcode',
          '_blank',
          'noopener noreferrer',
          'site-footer-new-tab',
        ],
        [
          'CC0',
          'https://creativecommons.org/publicdomain/zero/1.0/legalcode',
          '_blank',
          'noopener noreferrer',
          'site-footer-new-tab',
        ],
        ['Apache-2.0', '/licenses/LICENSE', null, null, null],
      ])
    }
  })

  it('the static pages and the style site share one footer with the same links in every language', async () => {
    const chrome = await siteChrome({
      version: options.version,
      langs: STYLE_SITE_LANGS as Lang[],
      labels: () => {
        throw new Error('every style-site language has static pages')
      },
      sectionName: () => 'GladOffice Styles',
    })
    /** a footer's links as absolute paths, labels, current marks and new-tab targets */
    const summary = (footer: Element, url: string) =>
      [...footer.querySelectorAll<HTMLAnchorElement>('a:not(.site-footer-licence a)')].map((a) => [
        new URL(a.getAttribute('href')!, url).href,
        a.textContent,
        a.getAttribute('aria-label'),
        a.getAttribute('target'),
        a.getAttribute('rel'),
        !!a.querySelector('.gladoffice-logo-word'),
      ])
    for (const lang of STYLE_SITE_LANGS as Lang[]) {
      const prefix = lang === 'en' ? '' : `${lang}/`
      const page = new JSDOM(files[`${prefix}about.html`]!).window.document
      const styles = JSDOM.fragment(chrome.bars[lang]!.footer).querySelector('footer')!
      const footer = page.querySelector('footer')!
      expect(summary(styles, `https://gladoffice.com/${prefix}styles/x`), lang).toEqual(
        summary(footer, `https://gladoffice.com/${prefix}about`),
      )
      expect(styles.className).toBe(footer.className)
      // the style site marks Styles current, About marks About
      const current = styles.querySelectorAll<HTMLAnchorElement>('[aria-current="page"]')
      expect(
        [...current].map((a) => a.getAttribute('href')),
        lang,
      ).toEqual([`/${prefix}styles/`])
      expect(styles.querySelector('.site-footer-hint')!.textContent).toBe(
        SITE_DICTIONARIES[lang]!.opensInNewTab,
      )
      // the static pages carry no licence line (docs/spec/shell.md, Site footer)
      expect(footer.querySelector('.site-footer-licence'), lang).toBeNull()
    }
    // Home's footer (the app's strings) says the same in every language
    for (const lang of siteLangs()) {
      const site = SITE_DICTIONARIES[lang]!
      const shell = { ...shellEn, ...shellStrings[lang] }
      expect(
        [
          shell.footerStyles,
          shell.footerHelp,
          shell.footerAbout,
          shell.privacyLink,
          shell.footerLicenses,
          shell.opensInNewTab,
        ],
        lang,
      ).toEqual([
        site.navStyles,
        site.navHelp,
        site.navAbout,
        site.navPrivacy,
        site.navLicenses,
        site.opensInNewTab,
      ])
    }
  })

  it("static pages link Download & storage to the app's Install address and carry no About dialog", () => {
    for (const [file, html] of Object.entries({ ...files, ...notFound })) {
      const url = `https://gladoffice.com/${file.replace(/\.html$/, '')}`
      const dom = new JSDOM(html, { url })
      const doc = dom.window.document
      const strings = shellStrings[fileLang(file)]
      expect(doc.querySelector('#about-dialog, #about-button, [data-about]'), file).toBeNull()
      expect(doc.querySelector('#info-button'), file).toBeNull()
      const download = doc.querySelector<HTMLAnchorElement>('header #download-button')!
      expect(download, file).not.toBeNull()
      expect(download.getAttribute('aria-label')).toBe(strings.downloadStorage)
      expect(download.title).toBe(strings.downloadStorage)
      // the app's Home with the Install dialog over it (shell.md, Install › Address)
      expect(new URL(download.href).pathname, file).toBe('/')
      expect(new URL(download.href).hash, file).toBe('#/install')
      const depth = file.split('/').length - 1
      expect(download.dataset.fileHref, file).toBe(`${'../'.repeat(depth)}index.html#/install`)
      // just before the GitHub link
      expect(download.nextElementSibling?.id, file).toBe('github-link')
      dom.window.close()
    }
  })

  it('the app sets the theme before startup and migrates the old choice', () => {
    const html = withAppTheme(readFileSync(resolve('index.html'), 'utf8'))
    const script = html.match(/<head>[\s\S]*?<script>([\s\S]*?)<\/script>/)?.[1]
    expect(script).toBeDefined()
    const dom = new JSDOM(html, { url: options.siteUrl, runScripts: 'outside-only' })
    const { window } = dom
    mockScheme(window)
    const theme = () => window.document.documentElement.dataset.theme
    const storage = window.localStorage
    const oldKey = 'gladoffice-theme'
    const newKey = 'gladoffice.ui.theme'
    storage.setItem(oldKey, 'dark')
    window.eval(script!)
    expect(theme()).toBe('dark')
    expect(storage.getItem(newKey)).toBe('dark')
    expect(storage.getItem(oldKey)).toBeNull()
    storage.setItem(oldKey, 'dark')
    storage.setItem(newKey, 'light')
    window.eval(script!)
    expect(theme()).toBe('light')
    expect(storage.getItem(oldKey)).toBeNull()
    dom.window.close()

    const rules = parseStaticHeaders(readFileSync(resolve('public/_headers'), 'utf8'))
    const policy = headersForPath(rules, '/index.html')['Content-Security-Policy']!
    const hash = createHash('sha256').update(script!).digest('base64')
    expect(policy.match(/script-src ([^;]+)/)?.[1]).toContain(`'sha256-${hash}'`)
  })

  it("the page's HTML shows Home's English heading only when the app starts in English on Home", () => {
    const html = withAppTheme(readFileSync(resolve('index.html'), 'utf8'))
    const script = html.match(/<head>[\s\S]*?<script>([\s\S]*?)<\/script>/)![1]!
    const shown = (
      address: string,
      stored: Record<string, string> = {},
      languages = ['en-US', 'de'],
    ) => {
      const dom = new JSDOM(html, {
        url: `https://gladoffice.com/${address}`,
        runScripts: 'outside-only',
      })
      const { window } = dom
      mockScheme(window)
      Object.defineProperty(window.navigator, 'languages', { value: languages })
      for (const [key, value] of Object.entries(stored)) window.localStorage.setItem(key, value)
      window.eval(script)
      const first = window.document.querySelector('#app > .first-paint')
      expect(first?.querySelector('h1')?.textContent).toBe(shellEn.slogan)
      expect(first?.querySelector('.subtitle')?.textContent).toBe(shellEn.sloganNote)
      const on = 'firstPaint' in window.document.documentElement.dataset
      dom.window.close()
      return on
    }
    expect(shown('')).toBe(true)
    expect(shown('#/new/docx')).toBe(true)
    expect(shown('', { 'gladoffice.ui.language': 'en' }, ['de'])).toBe(true)
    expect(shown('', {}, ['de', 'en'])).toBe(false)
    expect(shown('', { 'gladoffice.ui.language': 'zh' })).toBe(false)
    expect(shown('', { 'gladoffice-lang': 'fr' })).toBe(false)
    expect(shown('?lang=de')).toBe(false)
    // the desktop quick bar's window is this page too (desktop-electron.md, The quick bar window)
    expect(shown('?quickbar')).toBe(false)
    expect(shown('#/convert')).toBe(false)
    expect(shown('', { 'gladoffice.home.heading': 'hidden' })).toBe(false)
    expect(shown('', { 'gladoffice-home-heading': 'hidden' })).toBe(false)
    // the dev server, whose CSS comes with the script, gets no HTML heading
    expect(withAppTheme(readFileSync(resolve('index.html'), 'utf8'), false)).not.toContain(
      'first-paint"',
    )
    // the stylesheets load before the app's script and its preloads
    expect(
      lowPriorityScripts(
        '<script type="module" crossorigin src="./a.js"></script><link rel="modulepreload" crossorigin href="./b.js"><link rel="stylesheet" crossorigin href="./c.css">',
      ),
    ).toBe(
      '<script type="module" crossorigin fetchpriority="low" src="./a.js"></script><link rel="modulepreload" crossorigin fetchpriority="low" href="./b.js"><link rel="stylesheet" crossorigin href="./c.css">',
    )
  })

  it('the site CSP allows the exact theme and language scripts without arbitrary inline scripts', () => {
    const rules = parseStaticHeaders(readFileSync(resolve('public/_headers'), 'utf8'))
    for (const [file, html] of Object.entries({ ...files, ...notFound })) {
      const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
      expect(scripts, file).toHaveLength(2)
      const policy = headersForPath(rules, `/${file}`)['Content-Security-Policy']!
      const allowed = policy.match(/script-src ([^;]+)/)![1]!
      for (const [, script] of scripts) {
        const hash = createHash('sha256').update(script!).digest('base64')
        expect(allowed, file).toContain(`'sha256-${hash}'`)
      }
      expect(allowed, file).not.toContain("'unsafe-inline'")
      expect(headersForPath(rules, '/missing/deep/path')['Content-Security-Policy']).toBe(policy)
    }
  })

  it("static pages share Home's top bar, icons and translated theme controls", () => {
    const shared = readFileSync(resolve('src/topbar.css'), 'utf8')
    expect(readFileSync(resolve('src/main.ts'), 'utf8')).toContain("import './topbar.css'")
    for (const [file, html] of Object.entries({ ...files, ...notFound })) {
      const dom = new JSDOM(html)
      const doc = dom.window.document
      const strings = shellStrings[fileLang(file)]
      expect(doc.querySelector('style')!.textContent, file).toContain(shared)
      const bar = doc.querySelector('header.shell-bar')!
      expect(
        bar
          .querySelector('.brand')!
          .firstElementChild!.isEqualNode(JSDOM.fragment(gladofficeLogo).firstChild),
        file,
      ).toBe(true)
      expect(bar.querySelector('.shell-tools'), file).not.toBeNull()
      const toggle = bar.querySelector('#theme-button')!
      expect(toggle.getAttribute('data-light-label'), file).toBe(strings.themeIsLight)
      expect(toggle.getAttribute('data-dark-label'), file).toBe(strings.themeIsDark)
      expect(toggle.getAttribute('data-light-title'), file).toBe(strings.switchToDark)
      expect(toggle.getAttribute('data-dark-title'), file).toBe(strings.switchToLight)
      for (const name of ['sun', 'moon'] as const)
        expect(
          toggle
            .querySelector(`[data-icon="${name}"]`)!
            .isEqualNode(JSDOM.fragment(movingIcon(name)).firstChild),
          file,
        ).toBe(true)
      expect(
        bar
          .querySelector('#github-link')!
          .firstElementChild!.isEqualNode(JSDOM.fragment(githubMark()).firstChild),
        file,
      ).toBe(true)
      expect(bar.querySelector('#github-link')!.getAttribute('aria-label'), file).toBe(
        strings.github,
      )
      expect(bar.querySelector('#download-button'), file).not.toBeNull()
      expect(bar.querySelector('#ai-button'), file).toBeNull()
      dom.window.close()
    }
  })

  it('the head script applies the saved or system theme before the body and toggles persistently', async () => {
    for (const saved of [null, 'light', 'dark']) {
      for (const dark of [true, false]) {
        let schemeChanged: () => void = () => {}
        const dom = new JSDOM(files['about.html']!, {
          url: 'https://gladoffice.com/about',
          runScripts: 'dangerously',
          beforeParse(window) {
            if (saved) window.localStorage.setItem('gladoffice.ui.theme', saved)
            window.matchMedia = (query: string) =>
              ({
                get matches() {
                  return query.includes('color-scheme') && dark
                },
                addEventListener(_name: string, listener: () => void) {
                  if (query.includes('color-scheme')) schemeChanged = listener
                },
              }) as unknown as MediaQueryList
          },
        })
        await new Promise<void>((done) =>
          dom.window.addEventListener('DOMContentLoaded', () => done()),
        )
        const doc = dom.window.document
        const initial = saved ?? (dark ? 'dark' : 'light')
        expect(doc.head.querySelector('script'), 'theme script runs before body').not.toBeNull()
        expect(doc.documentElement.dataset.theme).toBe(initial)
        const button = doc.querySelector<HTMLButtonElement>('#theme-button')!
        expect(button.hidden).toBe(false)
        expect(button.getAttribute('aria-label')).toBe(
          initial === 'dark' ? shellEn.themeIsDark : shellEn.themeIsLight,
        )
        button.click()
        const next = initial === 'dark' ? 'light' : 'dark'
        expect(doc.documentElement.dataset.theme).toBe(next)
        expect(dom.window.localStorage.getItem('gladoffice.ui.theme')).toBe(next)
        expect(button.title).toBe(next === 'dark' ? shellEn.switchToLight : shellEn.switchToDark)
        schemeChanged()
        expect(doc.documentElement.dataset.theme).toBe(next)
        dom.window.close()
      }
    }
  })

  it('the theme toggle works when storage is unavailable', async () => {
    const dom = new JSDOM(files['about.html']!, {
      url: 'file:///site/about.html',
      runScripts: 'dangerously',
      beforeParse: mockScheme,
    })
    await new Promise<void>((done) => dom.window.addEventListener('DOMContentLoaded', () => done()))
    const doc = dom.window.document
    expect(doc.documentElement.dataset.theme).toBe('light')
    doc.querySelector<HTMLButtonElement>('#theme-button')!.click()
    expect(doc.documentElement.dataset.theme).toBe('dark')
    doc.querySelector<HTMLButtonElement>('#theme-button')!.click()
    expect(doc.documentElement.dataset.theme).toBe('light')
    dom.window.close()
  })

  // docs/spec/shell.md, Icon hover motion
  it('the static pages carry the icon motion stylesheet and mark the motion level', async () => {
    const sheet = readFileSync(resolve('../../packages/ui/src/icon-motion.css'), 'utf8')
    for (const [file, html] of Object.entries({ ...files, ...notFound }))
      expect(new JSDOM(html).window.document.querySelector('style')!.textContent, file).toContain(
        sheet,
      )
    for (const [saved, reduce, level] of [
      [null, false, 'full'],
      [null, true, 'reduced'],
      ['full', true, 'full'],
      ['off', false, 'off'],
    ] as const) {
      const dom = new JSDOM(files['about.html']!, {
        url: 'https://gladoffice.com/about',
        runScripts: 'dangerously',
        beforeParse(window) {
          if (saved) window.localStorage.setItem('gladoffice.ui.motion', saved)
          window.matchMedia = (query: string) =>
            ({
              matches: query.includes('reduced-motion') && reduce,
              addEventListener() {},
            }) as unknown as MediaQueryList
        },
      })
      expect(dom.window.document.documentElement.dataset.motion, `${saved} ${reduce}`).toBe(level)
      dom.window.close()
    }
  })

  it('all static page external links open safely in a new tab', () => {
    for (const [file, html] of Object.entries({ ...files, ...notFound })) {
      const dom = new JSDOM(html, { url: new URL(file, options.siteUrl).href })
      for (const a of dom.window.document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
        if (!/^https?:$/.test(a.protocol) || a.origin === new URL(options.siteUrl).origin) continue
        expect(a.target, `${file}: ${a.href}`).toBe('_blank')
        expect([...a.relList], `${file}: ${a.href}`).toEqual(['noopener', 'noreferrer'])
      }
      dom.window.close()
    }
  })

  it('static page external text links have a decorative icon and all external links have a localized new-tab hint', () => {
    for (const [file, html] of Object.entries({ ...files, ...notFound })) {
      const lang = (file.includes('/') ? file.split('/')[0] : 'en') as Lang
      const dom = new JSDOM(html, { url: new URL(file, options.siteUrl).href })
      const doc = dom.window.document
      const links = [...doc.querySelectorAll<HTMLAnchorElement>('a[href]')].filter(
        (a) => /^https?:$/.test(a.protocol) && a.origin !== new URL(options.siteUrl).origin,
      )
      expect(links.length, file).toBeGreaterThan(0)
      for (const a of links) {
        if (a.closest('main')) {
          const svg = a.lastElementChild!
          expect(svg.classList.contains('site-external-icon'), a.href).toBe(true)
          expect(svg.getAttribute('aria-hidden'), a.href).toBe('true')
          expect(svg.getAttribute('stroke'), a.href).toBe('currentColor')
        } else {
          expect(a.querySelector('.site-external-icon'), a.href).toBeNull()
          // the top bar's GitHub mark; the About dialog's and the footer's links are text
          expect(a.querySelectorAll('svg'), a.href).toHaveLength(
            a.closest('dialog, footer') ? 0 : 1,
          )
        }
        const hint = doc.getElementById(a.getAttribute('aria-describedby')!)!
        expect(hint.textContent, a.href).toBe(SITE_DICTIONARIES[lang]!.opensInNewTab)
        // a description may be hidden: it is read with its link and never as loose text
        expect(a.closest('footer') ? hint.className === 'site-footer-hint' : hint.hidden).toBe(true)
      }
      dom.window.close()
    }
  })

  it('external-link decoration preserves same-origin and mailto navigation', () => {
    const html =
      '<body><main><a href="/privacy">Privacy</a><a href="https://gladoffice.com/about">About</a><a href="mailto:contact@gladoffice.com">Email</a><a href="#credits">Credits</a><a href="http://example.org/help">Help</a><a href="//example.org/guide">Guide</a></main></body>'
    const dom = new JSDOM(decorateExternalLinks(html, en, options.siteUrl))
    const anchors = [...dom.window.document.querySelectorAll('a')]
    expect(
      anchors
        .slice(0, 4)
        .map((a) => a.outerHTML)
        .join(''),
    ).toBe(html.slice(12, html.indexOf('<a href="http:')))
    for (const a of anchors.slice(4)) {
      expect(a.target).toBe('_blank')
      expect(a.rel).toBe('noopener noreferrer')
      expect(a.querySelector('svg')).not.toBeNull()
    }
    dom.window.close()
  })

  it('every page language has every English key with the same placeholders', () => {
    for (const [lang, strings] of Object.entries(SITE_DICTIONARIES)) {
      expect(Object.keys(strings).sort(), lang).toEqual(Object.keys(en).sort())
      for (const key of Object.keys(en) as (keyof SiteStrings)[]) {
        expect(strings[key].trim(), `${lang}.${key}`).not.toBe('')
        expect(placeholders(strings[key]), `${lang}.${key}`).toEqual(placeholders(en[key]))
      }
    }
  })

  it('new site translations preserve product, project, company and licence names', () => {
    const names = [
      ...creditDestinations.map(([name]) => name),
      'Word',
      'Excel',
      'PowerPoint',
      'PDF',
      'Office',
      'OpenDocument',
      'WebAssembly',
      'Docs',
      'Sheets',
      'Code & Text',
      'Google Fonts',
      'Cloudflare',
      'Web Analytics',
      'IndexedDB',
      'CC0 1.0 Universal',
      'Mozilla Public License 2.0',
      'Apache 2.0',
      '.gladmusic',
      '.docx',
      '.xlsx',
      '.pptx',
      'gladoffice.com',
      'Sound effects analysed from recordings',
    ]
    for (const lang of [
      'fr',
      'de',
      'es',
      'ja',
      'ko',
      'pt',
      'it',
      'ru',
      'ar',
      'hi',
      'id',
      'vi',
      'th',
      'nl',
      'pl',
      'cs',
      'ms',
      'he',
    ] as const) {
      const strings = SITE_DICTIONARIES[lang]!
      expect(strings.builtOnMusic, `${lang}.builtOnMusic`).toContain('Music')
      for (const key of Object.keys(en) as (keyof SiteStrings)[])
        for (const name of names)
          // navDocs is the top bar's link to the developer docs, translated like navHelp
          // (styles-site.md, Labels); everywhere else "Docs" is the app's name
          if (en[key].includes(name) && !(key === 'navDocs' && name === 'Docs'))
            expect(strings[key], `${lang}.${key}: ${name}`).toContain(name)
    }
  })

  it('each page is written once per page language at its clean URL', async () => {
    const langs = siteLangs()
    expect(langs[0]).toBe('en')
    expect(langs).toEqual(LANGS.filter((lang) => SITE_DICTIONARIES[lang]))
    expect(Object.keys(files).sort()).toEqual(
      langs
        .flatMap((lang) => SITE_PAGES.map((page) => `${sitePagePath(page, lang, langs)}.html`))
        .sort(),
    )
    expect(files['about.html']).toContain('<html lang="en-US" dir="ltr">')
    expect(files['zh/privacy.html']).toContain('<html lang="zh-CN" dir="ltr">')
    // a language is a dictionary: adding one adds its pages and nothing else
    const withFrench = await sitePageFiles({
      ...options,
      dictionaries: { en, fr: { ...en, navAbout: 'À propos' } },
    })
    expect(Object.keys(withFrench).sort()).toEqual([
      'about.html',
      'connector.html',
      'fr/about.html',
      'fr/connector.html',
      'fr/licenses.html',
      'fr/privacy.html',
      'licenses.html',
      'privacy.html',
    ])
    expect(withFrench['fr/about.html']).toContain('<html lang="fr-FR" dir="ltr">')
  })

  it('each page has a canonical link and hreflang alternates for every page language', () => {
    const langs = siteLangs()
    for (const [file, html] of Object.entries(files)) {
      const path = file.replace(/\.html$/, '')
      const page = path.split('/').pop()!
      expect(html, file).toContain(`<link rel="canonical" href="https://gladoffice.com/${path}">`)
      const alternates = [
        ...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g),
      ].map((m) => [m[1], m[2]])
      expect(alternates.length, file).toBe(langs.length + 1)
      expect(alternates, file).toContainEqual(['x-default', `https://gladoffice.com/${page}`])
      for (const lang of langs)
        expect(
          alternates.map(([, href]) => href),
          `${file} ${lang}`,
        ).toContain(`https://gladoffice.com/${sitePagePath(page as 'about', lang, langs)}`)
    }
  })

  it('pages link only to official credit destinations and existing site contacts without loading third-party resources', () => {
    const allowed = new Set([
      CLOUDFLARE_PRIVACY,
      GITHUB,
      CONVERTER_BUILD,
      `${GITHUB}/tree/main/packages/pptx-engine/src/vendor/mtx`,
      `${GITHUB}/releases`,
      LIBREOFFICE_SOURCE,
      `mailto:${CONTACT}`,
      // the legal texts of the website text's and the prompts' licences (NOTICE.md)
      CC_BY_SA,
      CC0,
    ])
    for (const [file, html] of Object.entries(files)) {
      const depth = file.split('/').length - 1
      const base = new URL(file, 'https://gladoffice.com/')
      for (const raw of [...attributes(html, 'href'), ...attributes(html, 'src')]) {
        const value = unescape(raw)
        if (/^https:\/\/gladoffice\.com\//.test(value)) continue
        if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(value)) {
          expect(
            allowed.has(value) ||
              (file.endsWith('licenses.html') &&
                creditDestinations.some(([, url]) => url === value)),
            `${file}: ${value}`,
          ).toBe(true)
          continue
        }
        // relative and inside the site
        expect(value.startsWith('/'), `${file}: ${value}`).toBe(false)
        expect(new URL(value, base).origin, `${file}: ${value}`).toBe('https://gladoffice.com')
        expect(value.split('/').filter((part) => part === '..').length).toBeLessThanOrEqual(depth)
      }
      // nothing else reaches out: no stylesheet, font or picture from elsewhere
      expect(html, file).not.toMatch(/url\(\s*['"]?(?:https?:)?\/\//)
      expect(html, file).not.toMatch(/@import|<link rel="stylesheet"|<img|<iframe/)
      // the connector page is install steps only; the other pages name the contact
      if (!file.endsWith('connector.html'))
        expect(html.includes(`href="mailto:${CONTACT}"`), file).toBe(true)
    }
    expect(files['privacy.html']).toContain(`href="${CLOUDFLARE_PRIVACY}"`)
    expect(files['licenses.html']).toContain('href="licenses/THIRD-PARTY-NOTICES.txt"')
    expect(files['zh/licenses.html']).toContain('href="../licenses/THIRD-PARTY-NOTICES.txt"')
    expect(files['zh/about.html']).toContain('href="../"')
  })

  it('the Licences page links named projects, licences and organisations to their official sites in every page language', () => {
    for (const lang of siteLangs()) {
      const file = `${sitePagePath('licenses', lang, siteLangs())}.html`
      const main = withoutExternalHints(files[file]!).match(/<main [^>]*>([\s\S]*?)<\/main>/)![1]!
      for (const [name, url] of creditDestinations) {
        expect(main, `${file}: ${name}`).toContain(
          `<a href="${url}" target="_blank" rel="noopener noreferrer">${name}</a>`,
        )
      }
      expect(main, file).toContain(
        '<a href="https://www.mozilla.org/MPL/2.0/" target="_blank" rel="noopener noreferrer">Mozilla Public License 2.0</a>',
      )
      expect(main, file).toContain(
        '<a href="https://www.apache.org/licenses/LICENSE-2.0" target="_blank" rel="noopener noreferrer">Apache 2.0</a>',
      )
      expect(main, file).not.toMatch(/<a\b[^>]*>[^<]*<a\b/)
    }
  })

  it('credit links preserve escaping and existing anchors and link each destination once per paragraph or list item', async () => {
    const rendered = await sitePageFiles({
      ...options,
      dictionaries: {
        en: {
          ...en,
          openSourceText: 'MIT & <React> "Svelte" {license} {github}',
          licenseLink: 'MIT Svelte',
          templatesText: 'OpenScore, OpenScore; MIT, MIT.',
          builtOnSvelte: 'Svelte SvelteKit xSvelte Svelte2 _Svelte Svelte.',
          builtOnDocs: 'Tiptap Tiptap; ProseMirror ProseMirror.',
          builtOnSheets: 'React Reactivity; MIT MIT Apache License 2.0 Apache-2.0.',
          builtOnCode: 'CodeMirror; marked unmarked; PDFxjs PDF.js opentypeXjs opentype.js.',
          builtOnLayout: 'SIL Open Font License (OFL); MPL 2.0 MPL-2.0.',
          aboutIntro: 'Svelte MIT OpenScore',
        },
      },
    })
    const html = withoutExternalHints(rendered['licenses.html']!)
    const paragraph = html.match(/<p>[\s\S]*?<\/p>/)![0]!
    expect(paragraph).toContain(
      '<a href="https://opensource.org/license/mit/" target="_blank" rel="noopener noreferrer">MIT</a> &amp; &lt;<a href="https://react.dev/" target="_blank" rel="noopener noreferrer">React</a>&gt; &quot;<a href="https://svelte.dev/" target="_blank" rel="noopener noreferrer">Svelte</a>&quot;',
    )
    expect(paragraph).toContain('<a href="licenses/LICENSE">MIT Svelte</a>')
    expect(paragraph).toContain(
      `<a href="${GITHUB}" target="_blank" rel="noopener noreferrer">${GITHUB.replace('https://', '')}</a>`,
    )
    expect(html).toContain(
      '<p><a href="https://github.com/OpenScore" target="_blank" rel="noopener noreferrer">OpenScore</a>, OpenScore; <a href="https://opensource.org/license/mit/" target="_blank" rel="noopener noreferrer">MIT</a>, MIT.</p>',
    )
    expect(html).toContain(
      '<li><a href="https://svelte.dev/" target="_blank" rel="noopener noreferrer">Svelte</a> SvelteKit xSvelte Svelte2 _Svelte Svelte.</li>',
    )
    expect(html).toContain(
      '<li><a href="https://tiptap.dev/" target="_blank" rel="noopener noreferrer">Tiptap</a> Tiptap; <a href="https://prosemirror.net/" target="_blank" rel="noopener noreferrer">ProseMirror</a> ProseMirror.</li>',
    )
    expect(html).toContain(
      '<a href="https://www.apache.org/licenses/LICENSE-2.0" target="_blank" rel="noopener noreferrer">Apache License 2.0</a> Apache-2.0.',
    )
    expect(html).toContain(
      '<a href="https://openfontlicense.org/" target="_blank" rel="noopener noreferrer">SIL Open Font License</a> (OFL); <a href="https://www.mozilla.org/MPL/2.0/" target="_blank" rel="noopener noreferrer">MPL 2.0</a> MPL-2.0.',
    )
    expect(html).toContain(
      'marked</a> unmarked; PDFxjs <a href="https://mozilla.github.io/pdf.js/"',
    )
    expect(html).toContain('opentypeXjs <a href="https://github.com/opentypejs/opentype.js"')
    expect(html).not.toMatch(/<React>|<a\b[^>]*>[^<]*<a\b/)
    expect(rendered['about.html']).toContain('<p class="site-lead">Svelte MIT OpenScore</p>')
  })

  it('the Licences page offers the MTX and LibreOffice sources', () => {
    // docs/spec/site-pages.md, Content; the commit the converter's build scripts name
    const readme = readFileSync(resolve(__dirname, '../../../tools/lo-wasm/README.md'), 'utf8')
    expect(readme).toContain(LIBREOFFICE_COMMIT.slice(0, 9))
    for (const lang of siteLangs()) {
      const file = `${sitePagePath('licenses', lang, siteLangs())}.html`
      const html = files[file]!
      expect(html, file).toContain('LibreOffice')
      expect(html, file).toContain('Mozilla Public License 2.0')
      expect(html, file).toContain(`href="${LIBREOFFICE_SOURCE}"`)
      expect(html, file).toContain(`href="${CONVERTER_BUILD}"`)
      expect(html, file).toContain(`href="${GITHUB}/tree/main/packages/pptx-engine/src/vendor/mtx"`)
    }
    expect(files['privacy.html']).not.toContain('LibreOffice')
  })

  it('pages need no external script and reserve upstream attribution for Licences', () => {
    for (const [file, html] of Object.entries(files)) {
      expect(html, file).not.toMatch(/<script[^>]+src=|\son[a-z]+=/i)
      expect(html, file).not.toMatch(INTERNAL_NAMES)
      if (!file.endsWith('licenses.html')) expect(html, file).not.toMatch(/genoffice|genspark/i)
      expect(html, file).toMatch(/@media \(prefers-color-scheme: dark\)/)
      expect(html, file).toContain(
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
      )
    }
    expect(files['about.html']).toContain('Version <bdi dir="ltr">1.2.3 (abc1234)</bdi>')
  })

  it("the site language dropdown uses Home's icon and links to the same page in every page language", () => {
    const allFiles = { ...files, ...notFound }
    for (const [file, html] of Object.entries(allFiles)) {
      const dom = new JSDOM(html, { url: `https://gladoffice.com/${file}` })
      const document = dom.window.document
      const menu = document.querySelector<HTMLDetailsElement>('details.language-menu')!
      expect(menu, file).not.toBeNull()
      const summary = menu.querySelector('summary.language-button')!
      expect(
        summary.firstElementChild!.isEqualNode(JSDOM.fragment(movingIcon('language')).firstChild),
        file,
      ).toBe(true)
      expect(
        document
          .querySelector('.brand')!
          .firstElementChild!.isEqualNode(JSDOM.fragment(gladofficeLogo).firstChild),
        file,
      ).toBe(true)
      expect(menu.open, file).toBe(false)
      // Native disclosure and real links also work without running the inline script.
      ;(summary as HTMLElement).click()
      expect(menu.open, file).toBe(true)
      const links = [...menu.querySelectorAll<HTMLAnchorElement>('.language-list a')]
      expect(
        links.map((a) => a.hreflang),
        file,
      ).toEqual(menuOrder.map((lang) => (lang === 'zh' ? 'zh-CN' : lang)))
      const page = file.split('/').pop()!
      for (const [index, other] of menuOrder.entries()) {
        const target = `${other === 'en' ? '' : `${other}/`}${page}`
        expect(new URL(links[index]!.href).pathname, file).toBe(`/${target}`)
        expect(allFiles[target], `${file} -> ${target}`).toBeDefined()
        expect(links[index]!.lang, file).toBe(htmlLang(other))
        expect(links[index]!.dir, file).toBe(htmlDir(other))
      }
      expect(menu.querySelectorAll('[aria-current="true"]'), file).toHaveLength(1)
      expect(document.querySelector('header .site-nav'), file).not.toBeNull()
      dom.window.close()
    }
  })

  it('the site language dropdown opens by hover and keyboard and dismisses like Home', async () => {
    const dom = new JSDOM(files['about.html']!, {
      url: 'https://gladoffice.com/about',
      runScripts: 'dangerously',
      beforeParse: mockScheme,
    })
    const { document, Event, KeyboardEvent, MouseEvent } = dom.window
    const menu = document.querySelector<HTMLDetailsElement>('.language-menu')!
    const summary = menu.querySelector<HTMLElement>('summary')!
    const links = [...menu.querySelectorAll<HTMLAnchorElement>('.language-list a')]
    menu.dispatchEvent(Object.assign(new Event('pointerenter'), { pointerType: 'mouse' }))
    expect(menu.open).toBe(true)
    summary.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
    expect(menu.open).toBe(true)
    menu.dispatchEvent(Object.assign(new Event('pointerleave'), { pointerType: 'mouse' }))
    await vi.waitFor(() => expect(menu.open).toBe(false))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    summary.focus()
    expect(menu.open).toBe(true)
    const press = (key: string) =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      )
    press('ArrowDown')
    expect(document.activeElement).toBe(links[0])
    press('End')
    expect(document.activeElement).toBe(links.at(-1))
    press('Home')
    expect(document.activeElement).toBe(links[0])
    press('ArrowUp')
    expect(document.activeElement).toBe(links.at(-1))
    press('Escape')
    expect(menu.open).toBe(false)
    expect(document.activeElement).toBe(summary)
    menu.dispatchEvent(Object.assign(new Event('pointerenter'), { pointerType: 'touch' }))
    summary.click()
    expect(menu.open).toBe(true)
    document.body.dispatchEvent(
      Object.assign(new Event('pointerdown', { bubbles: true }), { pointerType: 'touch' }),
    )
    expect(menu.open).toBe(false)
    summary.click()
    document.querySelector<HTMLElement>('.brand')!.focus()
    expect(menu.open).toBe(false)
    dom.window.close()
  })

  it("a static page's Menu takes the language menu's links and opens its submenus like the app", async () => {
    const dom = new JSDOM(files['zh/about.html']!, {
      url: 'https://gladoffice.com/zh/about',
      runScripts: 'dangerously',
      beforeParse: mockScheme,
    })
    const { document, Event, KeyboardEvent } = dom.window
    const menu = document.querySelector<HTMLDetailsElement>('.bar-menu')!
    const button = menu.querySelector<HTMLElement>('#bar-menu-button')!
    const languages = document.getElementById('bar-menu-language')!
    // the copies: every page language, the page's own checked, file links kept
    const copies = [...languages.querySelectorAll<HTMLAnchorElement>('a[data-sub-item]')]
    expect(copies.map((a) => a.getAttribute('href'))).toEqual(
      [...document.querySelectorAll('.language-list a')].map((a) => a.getAttribute('href')),
    )
    expect(
      copies.filter((a) => a.getAttribute('aria-checked') === 'true').map((a) => a.lang),
    ).toEqual(['zh-CN'])
    expect(copies.every((a) => a.getAttribute('role') === 'menuitemradio')).toBe(true)
    menu.dispatchEvent(Object.assign(new Event('pointerenter'), { pointerType: 'mouse' }))
    expect(button.getAttribute('aria-expanded')).toBe('true')
    const row = languages.parentElement!.querySelector<HTMLElement>('[data-bar-item]')!
    row.parentElement!.dispatchEvent(
      Object.assign(new Event('pointerenter'), { pointerType: 'mouse' }),
    )
    expect(row.getAttribute('aria-expanded')).toBe('true')
    expect(languages.hidden).toBe(false)
    row.focus()
    row.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    )
    expect(languages.hidden).toBe(true)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    document.body.dispatchEvent(
      Object.assign(new Event('pointerdown', { bubbles: true }), { pointerType: 'mouse' }),
    )
    expect(button.getAttribute('aria-expanded')).toBe('false')
    dom.window.close()
  })

  it('the language links name the files, and on the web the addresses the host serves', () => {
    const links = (url: string, script: boolean) => {
      const dom = new JSDOM(files['zh/about.html']!, {
        url,
        ...(script ? { runScripts: 'dangerously', beforeParse: mockScheme } : {}),
      })
      const all = [...dom.window.document.querySelectorAll<HTMLAnchorElement>('.language-list a')]
      const hrefs = all.map((a) => a.href)
      dom.window.close()
      return hrefs
    }
    const at = (root: string, end: string) =>
      menuOrder.map((code) => `${root}${code === 'en' ? '' : `${code}/`}about${end}`)
    // from disk they work with and without a script
    for (const script of [true, false])
      expect(links('file:///site/zh/about.html', script)).toEqual(at('file:///site/', '.html'))
    expect(links(`${options.siteUrl}zh/about`, true)).toEqual(at(options.siteUrl, ''))
  })

  it('the 404 language dropdown resolves local files without changing deployed root links', () => {
    const pages = notFound
    for (const [file, html] of Object.entries(pages)) {
      const dom = new JSDOM(html, {
        url: `file:///site/${file}`,
        runScripts: 'dangerously',
        beforeParse: mockScheme,
      })
      const links = [...dom.window.document.querySelectorAll<HTMLAnchorElement>('.language-list a')]
      expect(links, file).toHaveLength(siteLangs().length)
      for (const [index, other] of menuOrder.entries()) {
        const target = `${other === 'en' ? '' : `${other}/`}404.html`
        expect(html, file).toContain(`href="/${target}"`)
        expect(links[index]!.href, file).toBe(`file:///site/${target}`)
      }
      dom.window.close()
    }
  })

  it('the site language dropdown supports all app languages and both text directions', async () => {
    const dictionaries = Object.fromEntries(LANGS.map((lang) => [lang, en]))
    const pages = {
      ...(await sitePageFiles({ ...options, dictionaries })),
      ...(await notFoundFiles({ ...options, dictionaries })),
    }
    for (const [file, html] of Object.entries(pages)) {
      const lang = (file.includes('/') ? file.split('/')[0] : 'en') as Lang
      const dom = new JSDOM(html)
      const document = dom.window.document
      expect(document.documentElement.dir, file).toBe(htmlDir(lang))
      const links = [...document.querySelectorAll<HTMLAnchorElement>('.language-list a')]
      expect(
        links.map((a) => a.lang),
        file,
      ).toEqual(menuOrder.map(htmlLang))
      expect(
        links.map((a) => a.dir),
        file,
      ).toEqual(menuOrder.map(htmlDir))
      dom.window.close()
    }
  })

  it('the Licences page explains permissions, assets, music and credits in every page language', () => {
    for (const lang of siteLangs()) {
      const strings = SITE_DICTIONARIES[lang]!
      const file = `${sitePagePath('licenses', lang, siteLangs())}.html`
      const html = files[file]!
      expect(html, file).toContain(
        `<h1>${unescape(strings.licensesTitle).replace(/&/g, '&amp;')}</h1>`,
      )
      expect(html, file).toContain(
        `<title>${strings.licensesTitle.replace(/&/g, '&amp;')} · GladOffice</title>`,
      )
      expect(html, file).toContain(
        `<meta name="description" content="${strings.licensesDescription}">`,
      )
      expect(html.match(/<h2>/g), file).toHaveLength(12)
      for (const label of [
        'MIT',
        'CC0 1.0',
        'CC BY-SA 4.0',
        'https://creativecommons.org/licenses/by-sa/4.0/legalcode',
        'https://creativecommons.org/publicdomain/zero/1.0/legalcode',
        '.gladmusic',
        'Phosphor Icons',
        'Octicons',
        'Fluent UI System Icons',
        'Lucide',
        'ISC',
        'three.js',
        'Humaaans',
        'Open Peeps',
        'Pablo Stanley',
        'Kenney',
        'OpenScore',
        'PDMX',
        'Mutopia',
        'GenOffice',
        'Genspark',
        'Apache-2.0',
        'PDFium',
        'PDF.js',
        'HarfBuzz',
        'QuickJS',
        'Tesseract',
        'MPL-2.0',
        'Microsoft',
        'Excel',
        'PowerPoint',
        'MP3',
        'WAV',
        'FLAC',
        'M4A',
        'PDF/PNG/SVG',
      ])
        expect(html, `${file}: ${label}`).toContain(label)
      for (const name of ['LICENSE', 'NOTICE.md', 'THIRD-PARTY-NOTICES.txt'])
        expect(html, file).toContain(`href="${lang === 'en' ? '' : '../'}licenses/${name}"`)
      expect(html, file).toContain(`href="mailto:${CONTACT}"`)
    }
    const html = files['licenses.html']!
    expect(html).toContain(
      'including commercial use, without attribution and without including any licence notice',
    )
    expect(en.openSourceText).toContain('open source under the Apache License 2.0')
    expect(html).not.toMatch(/under the MIT licence|alongside the MIT licence/)
    expect(html).toContain('including whether it infringes anyone’s rights')
    expect(html).toContain('not as recordings')
    expect(html).toContain('synthesis parameters defined in code')
    expect(html).toContain('SIL Open Font License')
    // the people sets of the SVG asset library (svg-asset-library.md, 14 Credits)
    expect(html).toContain('re-cut and rigged for GladOffice')
    expect(html).toContain('coloured with its official palette')
  })

  it('About points to Licences instead of repeating licence details', () => {
    for (const lang of siteLangs()) {
      const html = files[`${sitePagePath('about', lang, siteLangs())}.html`]!
      const main = html.slice(html.indexOf('<main '), html.indexOf('</main>'))
      const strings = SITE_DICTIONARIES[lang]!
      expect(main).toContain(
        `href="${lang === 'en' ? '' : '../'}${sitePagePath('licenses', lang, siteLangs())}"`,
      )
      expect(main).not.toMatch(/THIRD-PARTY-NOTICES|LibreOffice|MIT License/)
      expect(main).toContain(strings.licensesTitle.replace(/&/g, '&amp;'))
    }
  })

  it('every static page, 404 included, starts with a skip link to its content in the page language', () => {
    for (const [file, html] of Object.entries({ ...files, ...notFound })) {
      const lang = (file.includes('/') ? file.split('/')[0] : 'en') as Lang
      const { document } = new JSDOM(html).window
      const first = document.querySelector('a, button, summary')!
      expect(first.className, file).toBe('skip')
      expect(first.textContent, file).toBe(shellStrings[lang].skipToContent)
      expect(document.querySelector(first.getAttribute('href')!)?.localName, file).toBe('main')
    }
  })

  it('site navigation links all three pages in every page language', () => {
    for (const lang of siteLangs()) {
      for (const page of SITE_PAGES) {
        const html = files[`${sitePagePath(page, lang, siteLangs())}.html`]!
        const nav = new JSDOM(html).window.document.querySelector('.site-nav')!.outerHTML
        for (const target of ['about', 'privacy', 'licenses'] as const)
          expect(nav).toContain(
            `href="${lang === 'en' ? '' : '../'}${sitePagePath(target, lang, siteLangs())}"`,
          )
      }
      expect(notFound[lang === 'en' ? '404.html' : `${lang}/404.html`]).toContain(
        `href="/${sitePagePath('licenses', lang, siteLangs())}"`,
      )
    }
  })

  it('the connector page gives the install command per system and the setup command', () => {
    expect(CONNECTOR_COMMANDS).toEqual({
      macLinux: 'curl -fsSL https://gladoffice.com/connector.sh | bash',
      windows: 'irm https://gladoffice.com/connector.ps1 | iex',
      npm: 'npx gladoffice setup',
      remove: 'npx gladoffice setup --remove',
    })
    for (const lang of LANGS) {
      const strings = SITE_DICTIONARIES[lang]!
      const file = `${sitePagePath('connector', lang, LANGS)}.html`
      const dom = new JSDOM(files[file]!)
      const main = dom.window.document.querySelector('main')!
      expect(main.querySelector('h1')!.textContent, file).toBe(strings.connectorTitle)
      expect(
        [...main.querySelectorAll('h3')].map((h) => h.textContent),
        file,
      ).toEqual([strings.connectorMacLinux, strings.connectorWindows, strings.connectorDevelopers])
      const codes = [...main.querySelectorAll('code')]
      expect(
        codes.map((code) => code.textContent),
        file,
      ).toEqual(Object.values(CONNECTOR_COMMANDS))
      for (const code of codes) {
        expect(code.getAttribute('dir'), file).toBe('ltr')
        const copy = code.parentElement!.querySelector('button[data-copy]')!
        expect(copy.getAttribute('data-copy'), file).toBe(code.textContent)
        expect(copy.textContent, file).toBe(strings.copy)
        expect(copy.getAttribute('data-copied'), file).toBe(strings.copied)
        expect(copy.hasAttribute('hidden'), file).toBe(true)
      }
      dom.window.close()
    }
    // the commands are never inside a translated string
    for (const lang of LANGS)
      for (const [key, text] of Object.entries(SITE_DICTIONARIES[lang]!))
        expect(text, `${lang}.${key}`).not.toMatch(/npx |curl |install\.(?:sh|ps1)/)
  })

  it("the build serves the connector's install scripts from the site", () => {
    const rules = parseStaticHeaders(readFileSync(resolve('public/_headers'), 'utf8'))
    for (const [name, source] of [
      ['connector.sh', 'install.sh'],
      ['connector.ps1', 'install.ps1'],
    ] as const) {
      expect(CONNECTOR_SCRIPTS[name]).toBe(
        readFileSync(resolve('../../packages/cli/connector', source), 'utf8'),
      )
      expect(headersForPath(rules, `/${name}`)['Content-Type']).toBe('text/plain; charset=utf-8')
    }
    expect(Object.keys(CONNECTOR_SCRIPTS)).toEqual(['connector.sh', 'connector.ps1'])
  })

  it('the connector page links open in a new tab', () => {
    for (const lang of LANGS) {
      const file = `${sitePagePath('connector', lang, LANGS)}.html`
      const dom = new JSDOM(files[file]!, { url: `https://gladoffice.com/${file}` })
      const links = [...dom.window.document.querySelectorAll<HTMLAnchorElement>('main a')]
      expect(
        links.map((a) => a.href),
        file,
      ).toContain(`${GITHUB}/releases`)
      for (const a of links) {
        expect(new URL(a.href).origin, file).not.toBe('https://gladoffice.com')
        expect(a.target, file).toBe('_blank')
        expect(a.rel, file).toBe('noopener noreferrer')
      }
      dom.window.close()
    }
  })

  it('the connector page is not in the top bar and About links it', () => {
    expect(SITE_PAGES).toContain('connector')
    expect(NAV_PAGES).not.toContain('connector')
    for (const [file, html] of Object.entries({ ...files, ...notFound })) {
      // the header alone: parsing every whole page is slow under load
      const header = JSDOM.fragment(html.slice(html.indexOf('<header'), html.indexOf('</header>')))
      const links = [...header.querySelectorAll('a:not(.language-list a)')]
      expect(
        links.map((a) => a.getAttribute('href')),
        file,
      ).not.toContainEqual(expect.stringContaining('connector'))
    }
    for (const lang of LANGS) {
      const file = `${sitePagePath('about', lang, LANGS)}.html`
      const dom = new JSDOM(files[file]!, { url: `https://gladoffice.com/${file}` })
      const link = [...dom.window.document.querySelectorAll<HTMLAnchorElement>('main a')].find(
        (a) => new URL(a.href).pathname === `/${sitePagePath('connector', lang, LANGS)}`,
      )
      expect(link?.textContent, file).toBe(SITE_DICTIONARIES[lang]!.connectorTitle)
      dom.window.close()
    }
  })

  it('the About page isolates the version as left-to-right text in every page language', () => {
    for (const lang of LANGS) {
      const file = `${sitePagePath('about', lang, LANGS)}.html`
      const dom = new JSDOM(files[file]!, { url: `https://gladoffice.com/${file}` })
      const doc = dom.window.document
      // the page's version line: an isolate holding exactly the version
      const isolates = [...doc.querySelectorAll('main bdi')]
      expect(
        isolates.map((b) => [b.getAttribute('dir'), b.textContent]),
        file,
      ).toEqual([['ltr', options.version]])
      dom.window.close()
    }
  })

  it('the privacy page says what a connected AI tool sees of open and recent files', () => {
    const page = files['privacy.html']!
    expect(page).toContain('it reads without asking you again')
    expect(page).toContain('The lists hold nothing of what is in the files.')
    expect(page).toContain('whether that file is open in GladOffice and has unsaved changes')
  })

  it('the privacy page says what publishing a website sends and where its token stays', () => {
    const section = files['privacy.html']!.match(/<h2>Publishing a website<\/h2>.*?(?=<h2>)/s)![0]
    expect(section).toContain('Cloudflare or GitHub, and to no one else')
    expect(section).toContain(
      'The token or sign-in is never part of a document or a settings backup.',
    )
    expect(section).toContain('Forget token or Sign out removes it')
    expect(section).toContain('everyone can see the files of a public repository')
  })

  it('the privacy page states the Limited Use requirements the Chrome Web Store asks for', () => {
    for (const name of ['privacy.html', 'de/privacy.html', 'zh/privacy.html'])
      expect(files[name], name).toMatch(/Chrome Web Store[^<]*Limited Use/)
  })

  it('the privacy page ends with its date in the page language', () => {
    expect(PRIVACY_UPDATED).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    const last = (html: string) => {
      const main = html.slice(0, html.indexOf('</main>'))
      return main.slice(main.lastIndexOf('<p'))
    }
    expect(last(files['privacy.html']!)).toContain(
      `<time datetime="${PRIVACY_UPDATED}">December 31, 2026</time>`,
    )
    expect(last(files['zh/privacy.html']!)).toContain('2026年12月31日')
    for (const lang of LANGS) {
      const date = new Intl.DateTimeFormat(htmlLang(lang), {
        dateStyle: 'long',
        timeZone: 'UTC',
      }).format(new Date(`${PRIVACY_UPDATED}T00:00:00Z`))
      expect(last(files[`${sitePagePath('privacy', lang, LANGS)}.html`]!)).toContain(
        `<time datetime="${PRIVACY_UPDATED}">${date}</time>`,
      )
    }
    expect(files['about.html']).not.toContain('<time')
  })

  it('the privacy page names no decision service in any page language', () => {
    expect(files['privacy.html']).not.toMatch(/decision service/i)
    for (const lang of LANGS)
      expect(files[`${sitePagePath('privacy', lang, LANGS)}.html`], lang).not.toContain(
        'OpenRouter',
      )
  })

  it('the app links a page in the interface language or else in English', () => {
    for (const lang of LANGS)
      for (const page of SITE_PAGES)
        expect(sitePagePath(page, lang, siteLangs()), `${lang}/${page}`).toBe(
          LANGS.includes(lang) && lang !== 'en' ? `${lang}/${page}` : page,
        )
  })

  it('each page language has a 404 page with root-absolute links home and noindex', () => {
    const langs = siteLangs()
    const pages = notFound
    expect(Object.keys(pages).sort()).toEqual(
      langs.map((lang) => (lang === 'en' ? '404.html' : `${lang}/404.html`)).sort(),
    )
    for (const [file, html] of Object.entries(pages)) {
      const lang = file.includes('/') ? file.split('/')[0]! : 'en'
      const strings = SITE_DICTIONARIES[lang as Lang]!
      // Cloudflare Pages serves it at any depth: local links start at the site root
      for (const raw of [...attributes(html, 'href'), ...attributes(html, 'src')])
        if (raw === GITHUB || raw === '#content') continue
        else expect(raw.startsWith('/') && !raw.startsWith('//'), `${file}: ${raw}`).toBe(true)
      const dom = new JSDOM(html)
      expect(dom.window.document.querySelector('.brand')!.getAttribute('href'), file).toBe('/')
      dom.window.close()
      expect(html, file).toContain(
        `<a href="/" data-file-href="${lang === 'en' ? '' : '../'}index.html">${brandText(strings.openApp)}</a>`,
      )
      expect(html, file).toContain(`<h1>${strings.notFoundTitle}</h1>`)
      expect(html, file).toContain('<meta name="robots" content="noindex">')
      expect(html, file).not.toMatch(
        /rel="canonical"|<link[^>]+hreflang|<script[^>]+src=|\son[a-z]+=/i,
      )
      expect(html, file).toMatch(/@media \(prefers-color-scheme: dark\)/)
      expect(html, file).not.toMatch(/url\(\s*['"]?(?:https?:)?\/\/|@import|<img|<iframe/)
    }
    expect(pages['zh/404.html']).toContain('href="/zh/about"')
    expect(pages['404.html']).toContain('href="/privacy"')
  })
})
