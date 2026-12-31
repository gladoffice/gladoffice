// SPDX-License-Identifier: Apache-2.0
// The built site (docs/spec/styles-site.md, Acceptance), checked on dist-styles/ (the English
// pages and the shared files in dist-styles/styles/, another language's pages in
// dist-styles/<lang>/styles/, the language first; owner, 2026-12-01) after
// `bun run build:styles-site`; skipped when no full build is there. The tests name a file by its
// path within the site, the language's folder first (`de/c/painting.html`), as Astro writes it;
// `real`, `prod` and `href` turn that into the folder's path and the addresses.
import { orderStyles } from '../src/lib/order'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CACHE, REPO } from '../src/lib/paths.mjs'
import { previewCacheFile, previewOutFile } from '../src/lib/preview.mjs'
import { SITE_LANGS, type SiteData } from '../src/lib/types'

const ROOT = join(REPO, 'dist-styles')
const OUT = join(ROOT, 'styles')
/** a language's folder at the start of a path within the site */
const LANG_DIR = /^([a-z]{2}(?:-[A-Z]{2})?)\//
/** where a path within the site is: `de/c/x.html` in `de/styles/c/x.html` (URLs) */
const real = (path: string) => {
  const lang = LANG_DIR.exec(path)?.[1]
  return lang ? `${lang}/styles/${path.slice(lang.length + 1)}` : `styles/${path}`
}
/** a page's address from the site root: `/de/styles/c/x` for `de/c/x` */
const href = (path: string) => `/${real(path)}`
/** a page's production address */
const prod = (path: string) => `https://gladoffice.com${href(path)}`
/** the production address of the shared files under /styles/ */
const PROD = 'https://gladoffice.com/styles/'
const DATA = join(CACHE, 'site-data.json')
const built = existsSync(join(OUT, 'index.html')) && existsSync(DATA)
const data = built ? (JSON.parse(readFileSync(DATA, 'utf8')) as SiteData) : undefined
const full = !!data && data.styles.every((s) => existsSync(join(OUT, `${s.id}.html`)))

const files: string[] = []
if (built) {
  const walk = (dir: string, base: string, prefix: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (lstatSync(path).isSymbolicLink()) continue
      if (lstatSync(path).isDirectory()) walk(path, base, prefix)
      else files.push(`${prefix}${relative(base, path)}`)
    }
  }
  walk(OUT, OUT, '')
  for (const lang of SITE_LANGS.filter((l) => l !== 'en' && existsSync(join(ROOT, l, 'styles'))))
    walk(join(ROOT, lang, 'styles'), join(ROOT, lang, 'styles'), `${lang}/`)
}
const read = (file: string) => readFileSync(join(ROOT, real(file)), 'utf8')
const pageFile = (lang: string, style?: string) =>
  `${lang === 'en' ? '' : `${lang}/`}${style ? `${style}.html` : 'index.html'}`
/**
 * The preview site the build wrote to (GLADOFFICE_STYLES_PREVIEWS_URL at build time), read
 * from the built Home's share picture so a plain test run checks a deploy build too; none
 * when the previews sit in the style site's own `preview/`.
 */
const previewSite = (() => {
  if (!built) return undefined
  const og = /<meta property="og:image" content="([^"]*)"/.exec(read('index.html'))?.[1]
  return og && !og.startsWith(`${PROD}preview/`) ? og.slice(0, og.lastIndexOf('share/')) : undefined
})()
/** the sub-categories that have styles, as `<family>/<sub>` */
const subs = () => [...new Set(data!.styles.map((s) => s.category))]
const hreflang = (lang: string) => (lang === 'zh' ? 'zh-Hans' : lang === 'zh-TW' ? 'zh-Hant' : lang)
/** a sample of style pages: every composition, and the first and last ids */
const sample = () => {
  const seen = new Set<string>()
  const out = [data!.styles[0]!, data!.styles.at(-1)!]
  for (const s of data!.styles)
    if (!seen.has(s.variant)) {
      seen.add(s.variant)
      out.push(s)
    }
  return out
}

// The release suite's `sites` job builds the site first and sets GLADOFFICE_STYLES_SITE_BUILT=1
// (docs/testing/ci.md), so a missing or partial build fails there instead of skipping every
// test below; a plain local run without a build still skips them.
it('the built style site is there when the gate expects it', () => {
  if (process.env.GLADOFFICE_STYLES_SITE_BUILT !== '1') return
  expect(
    full,
    `GLADOFFICE_STYLES_SITE_BUILT=1 but ${ROOT} holds no full build: run bun run build:styles-site first`,
  ).toBe(true)
})

describe.skipIf(!full)('the built style site', () => {
  it('every style has a page in every language', () => {
    const have = new Set(files)
    for (const lang of SITE_LANGS) {
      expect(have.has(pageFile(lang)), lang).toBe(true)
      expect(have.has(`${lang === 'en' ? '' : `${lang}/`}404.html`), lang).toBe(true)
      for (const s of data!.styles)
        expect(have.has(pageFile(lang, s.id)), `${lang} ${s.id}`).toBe(true)
    }
  })

  it('every sub-category has a page in every language, listing its styles', () => {
    const have = new Set(files)
    for (const lang of SITE_LANGS) {
      const root = lang === 'en' ? '' : `${lang}/`
      for (const sub of subs()) {
        const file = `${root}c/${sub}.html`
        expect(have.has(file), file).toBe(true)
      }
    }
    // one page in full: its heading, breadcrumb, canonical, alternates and every style once
    const sub = subs()[5]!
    const [family, id] = sub.split('/')
    for (const lang of ['en', 'zh'] as const) {
      const root = lang === 'en' ? '' : `${lang}/`
      const html = read(`${root}c/${sub}.html`)
      const name = data!.styles.find((s) => s.category === sub)!.subcategory[lang]
      expect(html).toMatch(
        new RegExp(`<h1[^>]*>${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</h1>`),
      )
      expect(html).toContain(`<title>${name} · `)
      expect(html).toContain(`<link rel="canonical" href="${prod(`${root}c/${sub}`)}"`)
      for (const other of SITE_LANGS)
        expect(html).toContain(
          `hreflang="${hreflang(other)}" href="${prod(`${other === 'en' ? '' : `${other}/`}c/${sub}`)}"`,
        )
      expect(html).toMatch(/<nav class="crumbs[^"]*" aria-label="[^"]+">/)
      // the sidebar's link to this page, current
      expect(html).toContain(`href="${href(`${root}c/${sub}`)}" aria-current="page"`)
      const listed = [
        ...html.matchAll(/class="style-card" href="\/(?:[a-zA-Z-]+\/)?styles\/([^"/]+)"/g),
      ].map((m) => m[1])
      const want = data!.styles.filter((s) => s.category === `${family}/${id}`).map((s) => s.id)
      expect(new Set(listed)).toEqual(new Set(want))
      expect(listed.length).toBe(want.length)
      const blocks = [
        ...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g),
      ].map((m) => JSON.parse(m[1]!))
      expect(blocks.map((b) => b['@type'])).toEqual(['CollectionPage', 'BreadcrumbList'])
      expect(blocks[1].itemListElement).toHaveLength(3)
    }
  })

  it('every page has a title, a description, a canonical link and complete hreflang alternates', () => {
    for (const lang of SITE_LANGS)
      for (const style of [undefined, ...sample().map((s) => s.id)]) {
        const html = read(pageFile(lang, style))
        const where = `${lang} ${style ?? 'home'}`
        expect(html, where).toMatch(/<title>[^<]{3,}<\/title>/)
        expect(html, where).toMatch(/<meta name="description" content="[^"]{20,}"/)
        const path = style
          ? `${lang === 'en' ? '' : `${lang}/`}${style}`
          : lang === 'en'
            ? ''
            : `${lang}/`
        expect(html, where).toContain(`<link rel="canonical" href="${prod(path)}"`)
        for (const other of SITE_LANGS)
          expect(html, `${where} → ${other}`).toContain(`hreflang="${hreflang(other)}"`)
        expect(html, where).toContain('hreflang="x-default"')
        expect(html, where).toContain(`<html lang="${hreflang(lang)}"`)
      }
  })

  it('the language switch links the same page in every language', () => {
    const style = sample()[2]!.id
    for (const lang of SITE_LANGS) {
      const html = read(pageFile(lang, style))
      const menu = /<div class="language-list[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(html)![1]!
      for (const other of SITE_LANGS)
        expect(menu, `${lang} → ${other}`).toContain(
          `href="${href(`${other === 'en' ? '' : `${other}/`}${style}`)}"`,
        )
      expect(menu).not.toContain('#gladoffice-lang-')
    }
  })

  it('pages load nothing from third-party origins and external links open in a new tab', () => {
    const own = /^https:\/\/(?:[a-z0-9-]+\.)?gladoffice\.com(?:\/|$)/
    for (const file of files) {
      if (
        !/\.(?:html|css|js|json)$/.test(file) ||
        file.startsWith('search-') ||
        file.startsWith('synonyms-')
      )
        continue
      const text = read(file)
      // every URL a page or style sheet loads: our own sites, or the SVG namespace (a page's
      // text, a template's own text included, may name other sites; it never loads them)
      const loads = file.endsWith('.html')
        ? [
            ...text.matchAll(/\s(?:src|srcset|poster|data)="(https?:[^"]+)"/g),
            ...text.matchAll(/<link\b[^>]*\shref="(https?:[^"]+)"/g),
            ...text.matchAll(/url\(\s*(?:&quot;|["'])?(https?:[^"')&]+)/g),
          ].map((m) => m[1]!)
        : [...text.matchAll(/https?:\/\/[^\s"'<>)\\`]+/g)].map((m) => m[0])
      for (const url of loads) {
        if (url.startsWith('http://www.w3.org/')) continue
        // the Svelte runtime's error messages name their documentation; nothing loads it
        if (file.endsWith('.js') && url.startsWith('https://svelte.dev/e/')) continue
        // the prompt box writes a Google Fonts link into the prompt text when the user picks
        // that option (stylepick.md 8.1); the page itself never loads it
        if (file.endsWith('.js') && url.startsWith('https://fonts.googleapis.com/css2')) continue
        expect(url, `${file}: ${url}`).toMatch(own)
      }
      if (!file.endsWith('.html') || file.startsWith('preview/')) continue
      for (const [anchor] of text.matchAll(/<a\b[^>]*href="https?:[^"]*"[^>]*>/g)) {
        expect(anchor, file).toContain('target="_blank"')
        expect(anchor, file).toContain('rel="noopener noreferrer"')
      }
    }
  })

  it('the quote category reads as quote cards, not quotation marks', () => {
    expect(data!.categoryLabels.en.quote).toBe('Quote')
    expect(data!.categoryLabels.zh.quote).toBe('摘录')
    expect(data!.categoryLabels['zh-TW'].quote).toBe('摘錄')
  })

  it('a style page lists its templates by category, ten or five at most a group, with links to the app in the page language', async () => {
    const { templateGroups } = await import('../src/lib/template-groups')
    const style = [...data!.styles].sort((a, b) => b.templates.length - a.templates.length)[3]!
    for (const lang of ['en', 'ja', 'pt'] as const) {
      const html = read(pageFile(lang, style.id))
      const uses = [...html.matchAll(/class="template-use" href="([^"]+)"/g)].map((m) => m[1]!)
      const cards = [...html.matchAll(/class="template-link" href="([^"]+)"/g)].map((m) => m[1]!)
      const shown = templateGroups(
        style.templates.map((id) => data!.templates[id]!),
        lang,
      )!.flatMap((g) => g.cards.map((t) => t.id))
      expect(uses.length).toBe(shown.length)
      expect(cards.length).toBe(shown.length)
      for (const id of shown) {
        expect(uses, id).toContain(`/new?template=${encodeURIComponent(id)}&amp;lang=${lang}`)
        expect(cards, id).toContain(`/?lang=${lang}#/templates/${encodeURIComponent(id)}`)
      }
      // the card link and Use are siblings, never nested
      for (const m of html.matchAll(/<a class="template-link"[^>]*>([\s\S]*?)<\/a>/g))
        expect(m[1]).not.toContain('<a ')
    }
  })

  it('the headings have short anchors, and no id repeats on a page', () => {
    for (const lang of ['en', 'zh'] as const) {
      const files = [...sample().map((st) => pageFile(lang, st.id)), pageFile(lang, 'calendar')]
      for (const file of files) {
        const ids = [...read(file).matchAll(/ id="([^"]+)"/g)].map((m) => m[1]!)
        expect(
          ids.filter((id) => id.endsWith('-heading')),
          file,
        ).toEqual([])
        expect(new Set(ids).size, file).toBe(ids.length)
      }
    }
    const html = read(pageFile('en', sample()[0]!.id))
    for (const id of ['in-gladoffice', 'templates', 'start-blank', 'prompt', 'similar'])
      expect(html).toContain(` id="${id}"`)
  })

  it('a style page offers a blank in its style in the twelve formats, in a fixed order, under In GladOffice', async () => {
    const { FORMATS } = await import('../src/lib/formats')
    const style = sample()[2]!
    for (const lang of ['en', 'fr', 'zh'] as const) {
      const html = read(pageFile(lang, style.id))
      const section = /<section class="templates"[\s\S]*?<\/section>/.exec(html)![0]
      // one h2 after the GladOffice mark, then its two h3s
      expect(section).toMatch(/<h2 id="in-gladoffice">(?:<!--\[-->)?<svg class="glad-mark"/)
      expect([...section.matchAll(/<h3 /g)]).toHaveLength(2)
      const links = [...section.matchAll(/<a class="blank-format" href="([^"]+)"([^>]*)>/g)]
      expect(links.map((m) => /format=([a-z-]+)/.exec(m[1]!)![1])).toEqual([...FORMATS])
      for (const [, href, rest] of links) {
        expect(href).toMatch(
          new RegExp(`^/new\\?format=[a-z-]+&amp;style=${style.id}&amp;lang=${lang}$`),
        )
        expect(rest).toContain('target="_blank" rel="noopener noreferrer"')
        expect(rest).toContain(style.names[lang].replace(/&/g, '&amp;'))
        expect(rest).toMatch(/aria-label="[^"]*GladOffice[^"]*\([^)]+\)"/)
      }
      // the name starts with the label shown (Label in name)
      for (const [, rest, label] of section.matchAll(
        /<a class="blank-format" href="[^"]+"([^>]*)>([^<]+)<\/a>/g,
      ))
        expect(rest).toContain(`aria-label="${label!.trim()} — `)
    }
  })

  it('a style page carries its own colours and fonts and one of the compositions', () => {
    for (const s of sample()) {
      const html = read(pageFile('en', s.id))
      expect(html, s.id).toContain(`--s-ground:${s.design.light.ground}`)
      expect(html, s.id).toContain(`--s-ground:${s.design.dark.ground}`)
      expect(html, s.id).toMatch(new RegExp(`<body class="[^"]*\\bv-${s.variant}\\b`))
      expect(html, s.id).toMatch(/<link rel="stylesheet" href="\/styles\/f\/[a-z0-9-]+\.css"/)
    }
    const css = read(files.find((f) => /^f\/.*\.css$/.test(f))!)
    expect(css).toMatch(
      // the font site, or the repository's fonts in a build for local review (--local-assets)
      /@font-face\{font-family:"[^"]+";[^}]*src:url\("(?:https:\/\/font0\.gladoffice\.com\/|\/styles\/_font\/)/,
    )
  })

  it('every preview language is copied with the preview bar', () => {
    const site = previewSite
    let checked = 0
    for (const s of data!.styles) {
      if (s.hero?.kind !== 'site') continue
      for (const lang of s.hero.langs ?? []) {
        if (!existsSync(previewCacheFile(CACHE, s.hero.id, lang))) continue
        const file = previewOutFile(REPO, site, lang, s.hero.id)
        expect(existsSync(file), `${s.hero.id} ${lang}`).toBe(true)
        if (checked++ < 50)
          expect(readFileSync(file, 'utf8')).toContain('<script data-preview-bar>')
      }
    }
    expect(checked).toBeGreaterThan(0)
    // the page's frame shows one of them, in the page's language when it has it
    const style = data!.styles.find(
      (s) => s.hero?.kind === 'site' && (s.hero.langs?.length ?? 0) > 1,
    )!
    const src = /<iframe[^>]*\ssrc="([^"]+)"/.exec(read(pageFile('ja', style.id)))![1]!
    expect(src).toMatch(/\/(ja|en|[a-z]{2,3}(?:-[A-Z]{2})?)\/[^/]+\.html$/)
  })

  it('the live preview is a lazy iframe sandboxed with allow-scripts only, titled with the template', () => {
    let checked = 0
    for (const lang of ['en', 'ja'])
      for (const s of data!.styles) {
        if (s.hero?.kind !== 'site') continue
        const frames = read(pageFile(lang, s.id)).match(/<iframe\b[^>]*>/g) ?? []
        // a website whose preview is not rendered yet shows a still instead
        expect(frames.length, `${lang} ${s.id}`).toBeLessThanOrEqual(1)
        const frame = frames[0]
        if (!frame) continue
        // allow-same-origin beside allow-scripts would let the framed page reach the style
        // site's storage and document
        expect(/\ssandbox="([^"]*)"/.exec(frame)?.[1], `${lang} ${s.id}`).toBe('allow-scripts')
        expect(frame).toContain('loading="lazy"')
        expect(/\stitle="([^"]+)"/.exec(frame)?.[1]).toBeTruthy()
        checked++
      }
    expect(checked).toBeGreaterThan(0)
  })

  it("every page wears the main site's top bar with the Styles link current", () => {
    for (const lang of SITE_LANGS)
      for (const file of [
        pageFile(lang),
        pageFile(lang, sample()[0]!.id),
        `${lang === 'en' ? '' : `${lang}/`}404.html`,
      ]) {
        const html = read(file)
        expect(html, file).toContain('<header class="shell-bar">')
        expect(html, file).toContain('id="theme-button"')
        // Download & storage into the app; no Information menu or About dialog (shell.md, Header)
        expect(html, file).toContain('id="download-button" href="/#/install"')
        expect(html, file).not.toContain('id="info-button"')
        expect(html, file).not.toContain('about-dialog')
        expect(html, file).toContain('id="site-external-link-hint"')
        const nav = /<nav class="site-nav"[^>]*>([\s\S]*?)<\/nav>/.exec(html)![1]!
        // every anchor, whatever its attributes' order (`<a class="site-nav-open" href="/">`)
        const links = [...nav.matchAll(/<a\b([^>]*)>/g)].map((m) => [
          /\shref="([^"]+)"/.exec(m[1]!)![1],
          m[1]!.includes('aria-current="page"'),
        ])
        expect(
          links.map((m) => m[0]),
          file,
        ).toEqual([
          href(lang === 'en' ? '' : `${lang}/`),
          `/${lang === 'en' ? '' : `${lang}/`}help`,
          '/docs',
          expect.stringMatching(/^\/(?:[a-zA-Z-]+\/)?licenses$/),
          expect.stringMatching(/^\/(?:[a-zA-Z-]+\/)?privacy$/),
          expect.stringMatching(/^\/(?:[a-zA-Z-]+\/)?about$/),
          '/',
        ])
        expect(
          links.filter((m) => m[1]).map((m) => m[0]),
          file,
        ).toEqual([href(lang === 'en' ? '' : `${lang}/`)])
        // the old header and theme scripts are gone
        expect(html, file).not.toContain('data-theme-toggle')
        // the style site's own bar is merged into the top bar
        expect(html, file).not.toContain('class="bar"')
        if (file === pageFile(lang, sample()[0]!.id)) {
          const header = /<header class="shell-bar">([\s\S]*?)<\/header>/.exec(html)![1]!
          expect(header, file).toMatch(/<div class="shell-search"[^>]*>[\s\S]*role="combobox"/)
        }
      }
  })

  it("every page ends with the main site's footer with the Styles link current", () => {
    for (const lang of SITE_LANGS)
      for (const file of [
        pageFile(lang),
        pageFile(lang, sample()[0]!.id),
        `${lang === 'en' ? '' : `${lang}/`}404.html`,
      ]) {
        const html = read(file)
        const footers = [...html.matchAll(/<footer\b[^>]*>([\s\S]*?)<\/footer>/g)]
        expect(footers, file).toHaveLength(1)
        expect(footers[0]![0], file).toMatch(/^<footer class="site-footer"/)
        // after the page's content
        expect(html.indexOf('</main>'), file).toBeLessThan(footers[0]!.index!)
        const links = [...footers[0]![1]!.matchAll(/<a\b([^>]*)>/g)].map((m) => m[1]!)
        const hrefOf = (attrs: string) => /\shref="([^"]+)"/.exec(attrs)![1]
        const prefix = lang === 'en' ? '' : `${lang}/`
        // the logo, Styles, Help, Licenses, Privacy, About and GitHub (shell.md, Site footer;
        // owner decision 2026-11-20), then the licence line's CC BY-SA 4.0, CC0 and Apache-2.0
        expect(links.map(hrefOf), file).toEqual([
          '/',
          href(prefix),
          `/${prefix}help`,
          expect.stringMatching(/^\/(?:[a-zA-Z-]+\/)?licenses$/),
          expect.stringMatching(/^\/(?:[a-zA-Z-]+\/)?privacy$/),
          expect.stringMatching(/^\/(?:[a-zA-Z-]+\/)?about$/),
          'https://github.com/gladoffice/gladoffice',
          'https://creativecommons.org/licenses/by-sa/4.0/legalcode',
          'https://creativecommons.org/publicdomain/zero/1.0/legalcode',
          '/licenses/LICENSE',
        ])
        expect(links.filter((a) => a.includes('aria-current="page"')).map(hrefOf), file).toEqual([
          href(prefix),
        ])
        // GitHub and the Creative Commons links open in a new tab
        for (const i of [6, 7, 8])
          expect(links[i], file).toContain('target="_blank" rel="noopener noreferrer"')
        expect(links[9], file).not.toContain('target=')
        // the style site's own footer is gone
        expect(html, file).not.toContain('class="foot"')
      }
  })

  it('the logo, a slash and Styles are one link to the style home in every language', async () => {
    const strings = Object.fromEntries(
      await Promise.all(
        SITE_LANGS.map(async (lang) => [lang, (await import(`../src/i18n/${lang}.ts`)).default]),
      ),
    ) as Record<string, { siteName: string; navStyles: string }>
    for (const lang of SITE_LANGS)
      for (const [file, current] of [
        [pageFile(lang), true],
        [pageFile(lang, sample()[0]!.id), false],
        [`${lang === 'en' ? '' : `${lang}/`}404.html`, false],
      ] as const) {
        const header = /<header class="shell-bar">([\s\S]*?)<\/header>/.exec(read(file))![1]!
        // the header's links before its tools: only the brand
        const start = header.slice(0, header.indexOf('<div class="shell-tools"'))
        const anchors = [...start.matchAll(/<a\b[^>]*>/g)].map((m) => m[0])
        expect(anchors, file).toHaveLength(1)
        const brand = anchors[0]!
        const home = href(lang === 'en' ? '' : `${lang}/`)
        expect(brand, file).toMatch(/class="brand[ "]/)
        expect(brand, file).toContain(`href="${home}"`)
        expect(brand, file).toContain(
          `data-file-href="${lang === 'en' ? '' : '../'}${lang === 'en' ? '' : `${lang}/`}styles/index.html"`,
        )
        expect(brand, file).toContain(`aria-label="${strings[lang]!.siteName}"`)
        // no version tooltip on the style site's brand
        expect(brand, file).not.toContain('title=')
        expect(brand.includes('aria-current="page"'), file).toBe(current)
        // logo, slash and "Styles" inside the one link
        const inner = /<a\b[^>]*class="brand[^>]*>([\s\S]*?)<\/a>/.exec(start)![1]!
        expect(inner, file).toContain('class="gladoffice-logo"')
        expect(inner, file).toMatch(
          /<span class="shell-section-slash" aria-hidden="true">\/<\/span>/,
        )
        expect(inner, file).toContain(
          `<span class="shell-section">${strings[lang]!.navStyles}</span>`,
        )
      }
  })

  it("the prompt data buckets hold every style's prompt data in every site language", () => {
    for (const lang of SITE_LANGS) {
      const seen = new Set<string>()
      for (let n = 0; n < 32; n++) {
        const file = `prompt/${lang}/${String(n).padStart(2, '0')}.json`
        if (!files.includes(file)) continue
        const bucket = JSON.parse(read(file)) as Record<string, { id: string; palette: unknown }>
        for (const [id, d] of Object.entries(bucket)) {
          expect(d.id).toBe(id)
          expect(d.palette).toBeTruthy()
          seen.add(id)
        }
      }
      for (const s of data!.styles) expect(seen.has(s.id), `${lang} ${s.id}`).toBe(true)
    }
    expect(files.filter((f) => f.startsWith('prompt/'))).toHaveLength(SITE_LANGS.length * 32)
  })

  it("a style page's prompt box ends with the note in its language", async () => {
    const escape = (t: string) =>
      t
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/'/g, '&#39;')
        .replace(/"/g, '&#34;')
    const style = sample()[0]!.id
    for (const lang of SITE_LANGS) {
      const { promptNote } = (await import(`../src/i18n/${lang}.ts`)).default as {
        promptNote: string
      }
      const html = read(pageFile(lang, style))
      const box = html.slice(html.indexOf('<section class="prompt"'))
      const section = box.slice(0, box.indexOf('</section>'))
      const note = section.match(/<p class="note prompt-note"[^>]*>([^<]*)<\/p>/)
      expect(note?.[1], lang).toBe(escape(promptNote))
      expect(section.indexOf('<textarea'), lang).toBeLessThan(section.indexOf('prompt-note'))
    }
  })

  it('the favourites page is noindex, in no sitemap, and says without JavaScript that it needs it', async () => {
    const { default: en } = await import('../src/i18n/en')
    for (const lang of SITE_LANGS) {
      const root = lang === 'en' ? '' : `${lang}/`
      const html = read(`${root}favourites.html`)
      expect(html, lang).toContain('<meta name="robots" content="noindex"')
      expect(html, lang).toMatch(/<noscript><p class="favourites-noscript">[^<]+<\/p><\/noscript>/)
      expect(html, lang).toContain(`href="${href(`${root}favourites`)}"`)
      const xml = readFileSync(join(ROOT, `sitemap-styles-${lang}.xml`), 'utf8')
      expect(xml, lang).not.toContain('favourites')
    }
    expect(read('favourites.html')).toContain(en.favouritesNoScript)
  })

  it("every style card and the style page carry a hidden star beside the card's link", () => {
    const style = sample()[0]!
    for (const file of [pageFile('en'), pageFile('zh', style.id)]) {
      const html = read(file)
      const stars = [...html.matchAll(/<button[^>]*\bdata-fav="([^"]+)"[^>]*>/g)]
      expect(stars.length, file).toBeGreaterThan(0)
      for (const [tag] of stars) {
        expect(tag, file).toMatch(/\shidden(?:[\s>=])/)
        expect(tag, file).toMatch(/data-add="[^"]+"/)
        expect(tag, file).toMatch(/data-remove="[^"]+"/)
      }
      // never inside a link
      for (const m of html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g))
        expect(m[1], file).not.toContain('data-fav=')
    }
    // the style page's own star, by its name
    expect(read(pageFile('en', style.id))).toMatch(
      new RegExp(`class="fav-btn top-fav"[^>]*data-fav="${style.id}"`),
    )
  })

  it('the sitemaps list every page with its alternates, within the sitemap limits', () => {
    const pages = Math.ceil(data!.styles.length / 48)
    for (const lang of SITE_LANGS) {
      const xml = readFileSync(join(ROOT, `sitemap-styles-${lang}.xml`), 'utf8')
      const root = lang === 'en' ? '' : `${lang}/`
      const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!)
      // the listing pages, the calendar, the families' pages, one page per sub-category and
      // one per style
      expect(subs().length).toBe(83)
      const families = new Map<string, number>()
      for (const s of data!.styles) families.set(s.family, (families.get(s.family) ?? 0) + 1)
      const familyPages = [...families.values()].reduce((n, c) => n + Math.ceil(c / 48), 0)
      expect(locs.length, lang).toBe(pages + 1 + familyPages + subs().length + data!.styles.length)
      for (const sub of subs()) expect(locs).toContain(prod(`${root}c/${sub}`))
      for (const family of families.keys()) {
        expect(locs).toContain(prod(`${root}c/${family}`))
        expect(existsSync(join(ROOT, real(`${root}c/${family}.html`))), family).toBe(true)
      }
      expect(locs.length).toBeLessThan(50_000)
      expect(Buffer.byteLength(xml)).toBeLessThan(50 * 1024 * 1024)
      expect(locs).toContain(prod(root))
      expect(locs).toContain(prod(`${root}page/2`))
      for (const s of data!.styles) expect(locs).toContain(prod(`${root}${s.id}`))
      expect(xml.match(/hreflang="x-default"/g)!.length).toBe(locs.length)
      expect(xml.match(/<xhtml:link /g)!.length).toBe(locs.length * (SITE_LANGS.length + 1))
    }
  })

  it('every page has its sharing data and JSON-LD', () => {
    const style = sample()[0]!
    for (const lang of ['en', 'zh'] as const) {
      const html = read(pageFile(lang, style.id))
      for (const meta of ['og:title', 'og:description', 'og:url', 'og:image', 'og:locale'])
        expect(html, meta).toMatch(new RegExp(`<meta property="${meta}" content="[^"]+"`))
      expect(html).toContain('<meta name="twitter:card" content="summary_large_image"')
      const blocks = [
        ...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g),
      ].map((m) => JSON.parse(m[1]!))
      expect(blocks.map((b) => b['@type'])).toEqual(['DefinedTerm', 'BreadcrumbList'])
      expect(blocks[0].name).toBe(style.names[lang])
      expect(blocks[0].url).toBe(prod(`${lang === 'en' ? '' : `${lang}/`}${style.id}`))
      expect(blocks[1].itemListElement).toHaveLength(4)
      expect(blocks[1].itemListElement[2].item).toBe(
        prod(`${lang === 'en' ? '' : `${lang}/`}c/${style.category}`),
      )
      const home = read(pageFile(lang))
      const list = JSON.parse(
        /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(home)![1]!,
      )
      expect(list['@type']).toBe('CollectionPage')
      expect(list.mainEntity.itemListElement).toHaveLength(48)
    }
  })

  it('every page names its share picture, 1200 × 630 JPEG, at an absolute address beside the previews', () => {
    const previews = previewSite
    const base = previews
      ? `${previews.endsWith('/') ? previews : `${previews}/`}share/`
      : `${PROD}preview/share/`
    const meta = (html: string, property: string) =>
      new RegExp(`<meta property="${property}" content="([^"]*)"`).exec(html)?.[1]
    const style = sample()[1]!
    const sub = subs()[0]!
    for (const [lang, file] of [
      ['en', pageFile('en', style.id)],
      ['zh', pageFile('zh', style.id)],
      ['en', pageFile('en')],
      ['fr', 'fr/calendar.html'],
      ['ja', `ja/c/${sub}.html`],
      ['ko', 'ko/page/2.html'],
    ] as const) {
      const html = read(file)
      const url = meta(html, 'og:image')!
      expect(url, file).toMatch(
        new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}[0-9a-f]{16}\\.jpg$`),
      )
      expect(meta(html, 'og:image:type'), file).toBe('image/jpeg')
      expect(meta(html, 'og:image:width'), file).toBe('1200')
      expect(meta(html, 'og:image:height'), file).toBe('630')
      expect(meta(html, 'og:image:alt'), file).toBeTruthy()
      expect(html, file).toContain(`<meta name="twitter:image" content="${url}"`)
      expect(html, file).toContain('<meta name="twitter:card" content="summary_large_image"')
      // every other language as an alternate locale
      expect([
        ...html.matchAll(/<meta property="og:locale:alternate" content="([a-z]{2}_[A-Z]{2})"/g),
      ]).toHaveLength(SITE_LANGS.length - 1)
      // the file is there, beside the previews, 1200 × 630
      const name = url.slice(url.lastIndexOf('/') + 1)
      const out = previews
        ? join(REPO, 'dist-styles-preview', 'share', name)
        : join(OUT, 'preview', 'share', name)
      expect(existsSync(out), out).toBe(true)
      expect(jpegSize(readFileSync(out)), out).toEqual([1200, 630])
      if (lang !== 'en') expect(html).toContain(`<html lang="${hreflang(lang)}"`)
    }
    // Home's further pages name Home's picture
    expect(meta(read('ko/page/2.html'), 'og:image')).toBe(meta(read('ko/index.html'), 'og:image'))
    // a picture has no text, so every language of a page names the same one
    expect(meta(read(pageFile('zh', style.id)), 'og:image')).toBe(
      meta(read(pageFile('en', style.id)), 'og:image'),
    )
    expect(meta(read(pageFile('fr')), 'og:image')).toBe(meta(read(pageFile('ko')), 'og:image'))
  })

  it('the header rules give the style Worker the site-wide headers and its own policy', () => {
    const headers = readFileSync(join(ROOT, '_headers'), 'utf8')
    const paths = [...headers.matchAll(/^(\/\S*)$/gm)].map((m) => m[1]!)
    expect(paths[0]).toBe('/*')
    for (const path of paths.slice(1)) expect(path).toMatch(/^\/styles\//)
    expect(headers).toMatch(/^\/\*\n {2}X-Content-Type-Options: nosniff\n/m)
    expect(headers).toContain('  Referrer-Policy: no-referrer\n')
    expect(headers).not.toContain('Cross-Origin-Embedder-Policy')
  })

  it('the CSP allows the inline scripts by hash', () => {
    const headers = readFileSync(join(ROOT, '_headers'), 'utf8')
    const csp = /^\s+Content-Security-Policy: (.*)$/m.exec(headers)![1]!
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'")
    for (const file of [pageFile('en'), pageFile('ko', sample()[1]!.id), '404.html']) {
      for (const m of read(file).matchAll(
        /<script(?![^>]*\b(?:src=|type="application\/ld\+json"))[^>]*>([\s\S]*?)<\/script>/g,
      )) {
        const hash = createHash('sha256').update(m[1]!).digest('base64')
        expect(csp, file).toContain(`'sha256-${hash}'`)
      }
    }
  })
})

/** a JPEG's width and height, from its first start-of-frame marker */
function jpegSize(bytes: Buffer): [number, number] | undefined {
  let at = 2
  while (at < bytes.length) {
    const marker = bytes[at + 1]!
    const length = bytes.readUInt16BE(at + 2)
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)]
    at += 2 + length
  }
  return undefined
}

/** the default order (owner decision, 2026-11-02): most templates first, ties by id A to Z */
const defaultOrder = () =>
  orderStyles(
    data!.styles,
    data!.browse.en.families.flatMap((f) => f.children.map((c) => `${f.id}/${c.id}`)),
  ).map((s) => s.id)
const cardIds = (html: string) =>
  [...html.matchAll(/class="style-card" href="\/(?:[a-zA-Z-]+\/)?styles\/([a-z0-9-]+)"/g)].map(
    (m) => m[1]!,
  )

// Home's static pages are built in full even in a quick build (GLADOFFICE_STYLES_ONLY)
describe.skipIf(!built)("the built home's static pages", () => {
  it('Home, its pages, the sub-category pages and the browse index list the styles with the families and their sub-categories taking turns, each by number of templates, ties by id', () => {
    const order = defaultOrder()
    const pages = Math.ceil(order.length / 48)
    for (const lang of ['en', 'zh', 'ko'] as const) {
      const root = lang === 'en' ? '' : `${lang}/`
      const seen = Array.from({ length: pages }, (_, i) =>
        cardIds(read(i === 0 ? `${root}index.html` : `${root}page/${i + 1}.html`)),
      ).flat()
      expect(seen, lang).toEqual(order)
      // no family headings break the list
      expect(read(`${root}index.html`)).not.toMatch(/<section class="family"/)
      for (const sub of subs().slice(0, 12)) {
        const want = order.filter((id) => data!.styles.find((s) => s.id === id)!.category === sub)
        expect(cardIds(read(`${root}c/${sub}.html`)), `${lang} ${sub}`).toEqual(want)
      }
      const rows = JSON.parse(read(`browse-${lang}.json`)) as { rows: unknown[][] } | unknown[][]
      const list = Array.isArray(rows) ? rows : rows.rows
      expect(
        list.map((r) => r[0]),
        lang,
      ).toEqual(order)
    }
  })

  it('the static home pages list every style once, with prev and next links', () => {
    const size = 48
    const pages = Math.ceil(data!.styles.length / size)
    for (const lang of ['en', 'zh', 'pt'] as const) {
      const root = lang === 'en' ? '' : `${lang}/`
      const seen: string[] = []
      for (let n = 1; n <= pages; n++) {
        const file = n === 1 ? `${root}index.html` : `${root}page/${n}.html`
        const html = read(file)
        const main = /<div class="catalogue">([\s\S]*?)<\/div>\s*<nav class="pager"/.exec(html)![1]!
        const ids = [
          ...main.matchAll(/class="style-card" href="\/(?:[a-zA-Z-]+\/)?styles\/([a-z0-9-]+)"/g),
        ].map((m) => m[1]!)
        expect(ids.length, file).toBe(n < pages ? size : data!.styles.length - size * (pages - 1))
        seen.push(...ids)
        const path = n === 1 ? root : `${root}page/${n}`
        expect(html, file).toContain(`<link rel="canonical" href="${prod(path)}"`)
        if (n > 1)
          expect(html, file).toMatch(
            /<link rel="prev" href="https:\/\/gladoffice\.com\/(?:[a-zA-Z-]+\/)?styles\//,
          )
        else expect(html, file).not.toContain('rel="prev"')
        if (n < pages)
          expect(html, file).toContain(`<link rel="next" href="${prod(`${root}page/${n + 1}`)}"`)
        else expect(html, file).not.toContain('<link rel="next"')
        // every page has its own title
        expect(html, file).toMatch(
          n === 1 ? /<title>[^<]+<\/title>/ : new RegExp(`<title>[^<]*${n}[^<]*</title>`),
        )
      }
      expect(new Set(seen).size, lang).toBe(data!.styles.length)
      expect(seen.length, lang).toBe(data!.styles.length)
    }
  })

  it("a style page's pictures load lazily", () => {
    const style = data!.styles.find((s) => s.pictures?.length)!
    const top = /<div class="top-pictures"[\s\S]*?<\/div>/.exec(read(pageFile('en', style.id)))![0]
    const pictures = [...top.matchAll(/<img([^>]*)>/g)].map((m) => m[1]!)
    expect(pictures.length).toBeGreaterThan(0)
    for (const img of pictures) expect(img).toContain('loading="lazy"')
  })

  it('a list page loads its first four card pictures at once with high priority and the rest lazily', () => {
    for (const file of ['index.html', 'page/2.html', 'zh/index.html']) {
      const main = /<div class="catalogue">([\s\S]*?)<\/div>\s*<nav class="pager"/.exec(
        read(file),
      )![1]!
      const pictures = [...main.matchAll(/<a class="style-card"[^>]*>\s*<img([^>]*)>/g)].map(
        (m) => m[1]!,
      )
      expect(pictures.length, file).toBeGreaterThan(4)
      pictures.forEach((img, i) => {
        if (i < 4) {
          expect(img, file).toContain('fetchpriority="high"')
          expect(img, file).not.toContain('loading=')
        } else {
          expect(img, file).toContain('loading="lazy"')
          expect(img, file).not.toContain('fetchpriority')
        }
      })
    }
  })
})

describe.skipIf(!built)("today's style in the build", () => {
  it('every page but a style page carries the small today table inline, each theme is its own stylesheet, and only the calendar loads its dates', async () => {
    const { gzipSync } = await import('node:zlib')
    let head = ''
    for (const lang of SITE_LANGS) {
      const prefix = lang === 'en' ? '' : `${lang}/`
      for (const file of [`${prefix}index.html`, `${prefix}calendar.html`, `${prefix}404.html`]) {
        const html = read(file)
        const inHead = html.slice(0, html.indexOf('<body'))
        const script = [...inHead.matchAll(/<script>([\s\S]*?)<\/script>/g)]
          .map((m) => m[1]!)
          .find((text) => text.includes('gladofficeToday'))
        expect(script, file).toBeTruthy()
        // the same table on every page, at most 4 KB compressed
        head ||= script!
        expect(script, file).toBe(head)
        expect(html.includes('/styles/t/calendar-'), file).toBe(file.endsWith('calendar.html'))
      }
    }
    expect(gzipSync(head).length).toBeLessThan(4096)
    // one stylesheet per occasion, in one folder named by their content
    const sheets = files.filter((f) => /^t\/[0-9a-f]{10}\/[a-z0-9-]+\.css$/.test(f))
    // under its id, with one MMDD sheet per fixed date
    expect(sheets.length).toBe(
      data!.today.occasions.length +
        new Set(data!.today.occasions.flatMap((o) => (o.date ? [o.date] : []))).size,
    )
    expect(head).toContain(`/styles/${sheets[0]!.slice(0, 13)}`)
    for (const sheet of sheets.slice(0, 20)) {
      const css = read(sheet)
      expect(css, sheet).toContain('--s-surface:')
      expect(css, sheet).toContain('--today-name-zh-TW:')
      expect(gzipSync(css).length, sheet).toBeLessThan(2048)
    }
    // a style page carries none of it
    const style = files.find(
      (f) =>
        /^[a-z0-9-]+\.html$/.test(f) &&
        !['index.html', 'calendar.html', 'favourites.html', '404.html'].includes(f),
    )
    if (style) expect(read(style)).not.toContain('/styles/t/')
  })
})
