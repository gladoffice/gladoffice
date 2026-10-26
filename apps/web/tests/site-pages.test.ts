// SPDX-License-Identifier: Apache-2.0
// docs/spec/site-pages.md: the static site pages the build writes.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { LANGS, type Lang } from '@gladoffice/i18n'
import { describe, expect, it } from 'vitest'
import {
  CLOUDFLARE_PRIVACY,
  CONTACT,
  CONVERTER_BUILD,
  GITHUB,
  LIBREOFFICE_COMMIT,
  LIBREOFFICE_SOURCE,
  notFoundFiles,
  PRIVACY_UPDATED,
  SITE_PAGES,
  siteLangs,
  sitePageFiles,
} from '../config/site-pages'
import { SITE_DICTIONARIES, type SiteStrings } from '../site'
import { en } from '../site/en'
import { sitePagePath } from '../src/site-links'

const options = { version: '1.2.3 (abc1234)', siteUrl: 'https://gladoffice.com/' }
const files = sitePageFiles(options)
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
const attributes = (html: string, name: string) =>
  [...html.matchAll(new RegExp(`\\s${name}="([^"]*)"`, 'g'))].map((m) => m[1]!)
const unescape = (text: string) =>
  text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')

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
  ['Mediabunny', 'https://mediabunny.dev/'],
  ['LibreOffice', 'https://www.libreoffice.org/'],
  ['MicroType Express', 'https://github.com/umanwizard/libeot'],
  ['Phosphor Icons', 'https://phosphoricons.com/'],
  ['TheGallery', 'https://github.com/GuyWithTwoCats/TheGallery'],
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
  it('every page language has every English key with the same placeholders', () => {
    for (const [lang, strings] of Object.entries(SITE_DICTIONARIES)) {
      expect(Object.keys(strings).sort(), lang).toEqual(Object.keys(en).sort())
      for (const key of Object.keys(en) as (keyof SiteStrings)[]) {
        expect(strings[key].trim(), `${lang}.${key}`).not.toBe('')
        expect(placeholders(strings[key]), `${lang}.${key}`).toEqual(placeholders(en[key]))
      }
    }
  })

  it('each page is written once per page language at its clean URL', () => {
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
    const withFrench = sitePageFiles({
      ...options,
      dictionaries: { en, fr: { ...en, navAbout: 'À propos' } },
    })
    expect(Object.keys(withFrench).sort()).toEqual([
      'about.html',
      'fr/about.html',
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
      LIBREOFFICE_SOURCE,
      `mailto:${CONTACT}`,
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
      const main = files[file]!.match(/<main>([\s\S]*?)<\/main>/)![1]!
      for (const [name, url] of creditDestinations) {
        expect(main, `${file}: ${name}`).toContain(
          `<a href="${url}" rel="noopener noreferrer">${name}</a>`,
        )
      }
      expect(main, file).toContain(
        '<a href="https://www.mozilla.org/MPL/2.0/" rel="noopener noreferrer">Mozilla Public License 2.0</a>',
      )
      expect(main, file).toContain(
        '<a href="https://www.apache.org/licenses/LICENSE-2.0" rel="noopener noreferrer">Apache 2.0</a>',
      )
      expect(main, file).not.toMatch(/<a\b[^>]*>[^<]*<a\b|\starget=/)
    }
  })

  it('credit links preserve escaping and existing anchors and link each destination once per paragraph or list item', () => {
    const rendered = sitePageFiles({
      ...options,
      dictionaries: {
        en: {
          ...en,
          openSourceText: 'MIT & <React> "Svelte" {license} {github}',
          licenseLink: 'MIT Svelte',
          templatesGallery: 'TheGallery, TheGallery; MIT, MIT.',
          builtOnSvelte: 'Svelte SvelteKit xSvelte Svelte2 _Svelte Svelte.',
          builtOnDocs: 'Tiptap Tiptap; ProseMirror ProseMirror.',
          builtOnSheets: 'React Reactivity; MIT MIT Apache License 2.0 Apache-2.0.',
          builtOnCode: 'CodeMirror; marked unmarked; PDFxjs PDF.js opentypeXjs opentype.js.',
          builtOnLayout: 'SIL Open Font License (OFL); MPL 2.0 MPL-2.0.',
          aboutIntro: 'Svelte MIT TheGallery',
        },
      },
    })
    const html = rendered['licenses.html']!
    const paragraph = html.match(/<p>[\s\S]*?<\/p>/)![0]!
    expect(paragraph).toContain(
      '<a href="https://opensource.org/license/mit/" rel="noopener noreferrer">MIT</a> &amp; &lt;<a href="https://react.dev/" rel="noopener noreferrer">React</a>&gt; &quot;<a href="https://svelte.dev/" rel="noopener noreferrer">Svelte</a>&quot;',
    )
    expect(paragraph).toContain('<a href="licenses/LICENSE">MIT Svelte</a>')
    expect(paragraph).toContain(`<a href="${GITHUB}">${GITHUB.replace('https://', '')}</a>`)
    expect(html).toContain(
      '<p><a href="https://github.com/GuyWithTwoCats/TheGallery" rel="noopener noreferrer">TheGallery</a>, TheGallery; <a href="https://opensource.org/license/mit/" rel="noopener noreferrer">MIT</a>, MIT.</p>',
    )
    expect(html).toContain(
      '<li><a href="https://svelte.dev/" rel="noopener noreferrer">Svelte</a> SvelteKit xSvelte Svelte2 _Svelte Svelte.</li>',
    )
    expect(html).toContain(
      '<li><a href="https://tiptap.dev/" rel="noopener noreferrer">Tiptap</a> Tiptap; <a href="https://prosemirror.net/" rel="noopener noreferrer">ProseMirror</a> ProseMirror.</li>',
    )
    expect(html).toContain(
      '<a href="https://www.apache.org/licenses/LICENSE-2.0" rel="noopener noreferrer">Apache License 2.0</a> Apache-2.0.',
    )
    expect(html).toContain(
      '<a href="https://openfontlicense.org/" rel="noopener noreferrer">SIL Open Font License</a> (OFL); <a href="https://www.mozilla.org/MPL/2.0/" rel="noopener noreferrer">MPL 2.0</a> MPL-2.0.',
    )
    expect(html).toContain(
      'marked</a> unmarked; PDFxjs <a href="https://mozilla.github.io/pdf.js/"',
    )
    expect(html).toContain('opentypeXjs <a href="https://github.com/opentypejs/opentype.js"')
    expect(html).not.toMatch(/<React>|<a\b[^>]*>[^<]*<a\b/)
    expect(rendered['about.html']).toContain('<p class="site-lead">Svelte MIT TheGallery</p>')
  })

  it('the Licences page offers the MTX and LibreOffice sources', () => {
    // docs/spec/site-pages.md, Content; the commit the converter's build scripts name
    const readme = readFileSync(resolve(__dirname, '../../../tools/lo-wasm/README.md'), 'utf8')
    expect(readme).toContain(LIBREOFFICE_COMMIT.slice(0, 9))
    for (const file of ['licenses.html', 'zh/licenses.html', 'zh-TW/licenses.html']) {
      const html = files[file]!
      expect(html, file).toContain('LibreOffice')
      expect(html, file).toContain('Mozilla Public License 2.0')
      expect(html, file).toContain(`href="${LIBREOFFICE_SOURCE}"`)
      expect(html, file).toContain(`href="${CONVERTER_BUILD}"`)
      expect(html, file).toContain(`href="${GITHUB}/tree/main/packages/pptx-engine/src/vendor/mtx"`)
    }
    expect(files['privacy.html']).not.toContain('LibreOffice')
  })

  it('pages need no script and reserve upstream attribution for Licences', () => {
    for (const [file, html] of Object.entries(files)) {
      expect(html, file).not.toMatch(/<script|\son[a-z]+=/i)
      expect(html, file).not.toMatch(/gladoffice|one\s*true\s*pdf|artboard/i)
      if (!file.endsWith('licenses.html'))
        expect(html, file).not.toMatch(/genoffice|genspark|gladoffice-pdf|artboard/i)
      expect(html, file).toMatch(/@media \(prefers-color-scheme: dark\)/)
      expect(html, file).toContain(
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
      )
    }
    expect(files['about.html']).toContain('Version 1.2.3 (abc1234)')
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
      expect(html.match(/<h2>/g), file).toHaveLength(11)
      for (const label of [
        'MIT',
        'CC0 1.0',
        '.gladmusic',
        'TheGallery',
        'Kyle Provost',
        'Phosphor Icons',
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
      for (const name of ['LICENSE', 'NOTICE', 'THIRD-PARTY-NOTICES.txt'])
        expect(html, file).toContain(`href="${lang === 'en' ? '' : '../'}licenses/${name}"`)
      expect(html, file).toContain(`href="mailto:${CONTACT}"`)
    }
    const html = files['licenses.html']!
    expect(html).toContain(
      'including commercial use, without attribution and without including any licence notice',
    )
    expect(html).toContain('not as recordings')
    expect(html).toContain('synthesis parameters defined in code')
    expect(html).toContain('SIL Open Font License')
  })

  it('About points to Licences instead of repeating licence details', () => {
    for (const lang of siteLangs()) {
      const html = files[`${sitePagePath('about', lang, siteLangs())}.html`]!
      const main = html.slice(html.indexOf('<main>'), html.indexOf('</main>'))
      const strings = SITE_DICTIONARIES[lang]!
      expect(main).toContain(
        `href="${lang === 'en' ? '' : '../'}${sitePagePath('licenses', lang, siteLangs())}"`,
      )
      expect(main).not.toMatch(/THIRD-PARTY-NOTICES|LibreOffice|MIT License/)
      expect(main).toContain(strings.licensesTitle.replace(/&/g, '&amp;'))
    }
  })

  it('site navigation links all three pages in every page language', () => {
    for (const lang of siteLangs()) {
      for (const page of SITE_PAGES) {
        const html = files[`${sitePagePath(page, lang, siteLangs())}.html`]!
        const nav = html.match(/<nav class="site-nav">(.*?)<\/nav>/)![1]!
        for (const target of ['about', 'privacy', 'licenses'] as const)
          expect(nav).toContain(
            `href="${lang === 'en' ? '' : '../'}${sitePagePath(target, lang, siteLangs())}"`,
          )
      }
      expect(notFoundFiles(options)[lang === 'en' ? '404.html' : `${lang}/404.html`]).toContain(
        `href="/${sitePagePath('licenses', lang, siteLangs())}"`,
      )
    }
  })

  it('the privacy page ends with its date in the page language', () => {
    expect(PRIVACY_UPDATED).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    const last = (html: string) => html.slice(html.lastIndexOf('<p'), html.indexOf('</main>'))
    expect(last(files['privacy.html']!)).toContain(
      `<time datetime="${PRIVACY_UPDATED}">October 17, 2026</time>`,
    )
    expect(last(files['zh/privacy.html']!)).toContain('2026年10月17日')
    expect(files['about.html']).not.toContain('<time')
  })

  it('the app links a page in the interface language or else in English', () => {
    const langs: Lang[] = ['en', 'zh', 'zh-TW']
    expect(sitePagePath('about', 'en', langs)).toBe('about')
    expect(sitePagePath('privacy', 'zh', langs)).toBe('zh/privacy')
    expect(sitePagePath('privacy', 'zh-TW', langs)).toBe('zh-TW/privacy')
    expect(sitePagePath('about', 'fr', langs)).toBe('about')
    expect(sitePagePath('licenses', 'fr', langs)).toBe('licenses')
    expect(sitePagePath('licenses', 'zh', langs)).toBe('zh/licenses')
    expect(sitePagePath('licenses', 'zh-TW', langs)).toBe('zh-TW/licenses')
  })

  it('each page language has a 404 page with root-absolute links home, no script and noindex', () => {
    const langs = siteLangs()
    const pages = notFoundFiles(options)
    expect(Object.keys(pages).sort()).toEqual(
      langs.map((lang) => (lang === 'en' ? '404.html' : `${lang}/404.html`)).sort(),
    )
    for (const [file, html] of Object.entries(pages)) {
      const lang = file.includes('/') ? file.split('/')[0]! : 'en'
      const strings = SITE_DICTIONARIES[lang as Lang]!
      // Cloudflare Pages serves it at any depth: every link starts at the site root
      for (const raw of [...attributes(html, 'href'), ...attributes(html, 'src')])
        expect(raw.startsWith('/') && !raw.startsWith('//'), `${file}: ${raw}`).toBe(true)
      expect(html, file).toContain('<a class="site-logo" href="/"')
      expect(html, file).toContain(`<a href="/">${strings.openApp}</a>`)
      expect(html, file).toContain(`<h1>${strings.notFoundTitle}</h1>`)
      expect(html, file).toContain('<meta name="robots" content="noindex">')
      expect(html, file).not.toMatch(/rel="canonical"|hreflang|<script|\son[a-z]+=/i)
      expect(html, file).toMatch(/@media \(prefers-color-scheme: dark\)/)
      expect(html, file).not.toMatch(/url\(\s*['"]?(?:https?:)?\/\/|@import|<img|<iframe/)
    }
    expect(pages['zh/404.html']).toContain('href="/zh/about"')
    expect(pages['404.html']).toContain('href="/privacy"')
  })
})
