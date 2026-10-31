// SPDX-License-Identifier: Apache-2.0
// The built site (docs/spec/styles-site.md, Acceptance), checked on dist-styles/ after
// `bun run build:styles-site`; skipped when no full build is there.
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CACHE, REPO } from '../src/lib/paths.mjs'
import { previewCacheFile, previewOutFile } from '../src/lib/preview.mjs'
import { SITE_LANGS, type SiteData } from '../src/lib/types'

const OUT = join(REPO, 'dist-styles')
const DATA = join(CACHE, 'site-data.json')
const built = existsSync(join(OUT, 'index.html')) && existsSync(DATA)
const data = built ? (JSON.parse(readFileSync(DATA, 'utf8')) as SiteData) : undefined
const full = !!data && data.styles.every((s) => existsSync(join(OUT, `${s.id}.html`)))

const files: string[] = []
if (built) {
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (lstatSync(path).isSymbolicLink()) continue
      if (lstatSync(path).isDirectory()) walk(path)
      else files.push(relative(OUT, path))
    }
  }
  walk(OUT)
}
const read = (file: string) => readFileSync(join(OUT, file), 'utf8')
const pageFile = (lang: string, style?: string) =>
  `${lang === 'en' ? '' : `${lang}/`}${style ? `${style}.html` : 'index.html'}`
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
        expect(html, where).toContain(
          `<link rel="canonical" href="https://styles.gladoffice.com/${path}"`,
        )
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
      const menu = /<details class="lang">([\s\S]*?)<\/details>/.exec(html)![1]!
      for (const other of SITE_LANGS)
        expect(menu, `${lang} → ${other}`).toContain(
          `href="${other === 'en' ? '/' : `/${other}/`}${style}"`,
        )
    }
  })

  it('pages load nothing from third-party origins and external links open in a new tab', () => {
    const own = /^https:\/\/(?:[a-z0-9-]+\.)?gladoffice\.com(?:\/|$)/
    for (const file of files) {
      if (!/\.(?:html|css|js|json)$/.test(file) || file.startsWith('search-')) continue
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
        expect(url, `${file}: ${url}`).toMatch(own)
      }
      if (!file.endsWith('.html') || file.startsWith('preview/')) continue
      for (const [anchor] of text.matchAll(/<a\b[^>]*href="https?:[^"]*"[^>]*>/g)) {
        expect(anchor, file).toContain('target="_blank"')
        expect(anchor, file).toContain('rel="noopener noreferrer"')
      }
    }
  })

  it('a style page lists every template of the style with links to the app in the page language', () => {
    const style = [...data!.styles].sort((a, b) => b.templates.length - a.templates.length)[3]!
    for (const lang of ['en', 'ja', 'pt'] as const) {
      const html = read(pageFile(lang, style.id))
      const cards = [...html.matchAll(/class="template-use" href="([^"]+)"/g)].map((m) => m[1]!)
      expect(cards.length).toBe(style.templates.length)
      for (const id of style.templates)
        expect(cards, id).toContain(
          `https://gladoffice.com/new?template=${encodeURIComponent(id)}&amp;lang=${lang}`,
        )
      expect(html).toContain(`https://gladoffice.com/?lang=${lang}#/templates/`)
    }
  })

  it('a style page carries its own colours and fonts and one of the compositions', () => {
    for (const s of sample()) {
      const html = read(pageFile('en', s.id))
      expect(html, s.id).toContain(`--s-ground:${s.design.light.ground}`)
      expect(html, s.id).toContain(`--s-ground:${s.design.dark.ground}`)
      expect(html, s.id).toMatch(new RegExp(`<body class="[^"]*\\bv-${s.variant}\\b`))
      expect(html, s.id).toMatch(/<link rel="stylesheet" href="\/f\/[a-z0-9-]+\.css"/)
    }
    const css = read(files.find((f) => /^f\/.*\.css$/.test(f))!)
    expect(css).toMatch(
      /@font-face\{font-family:"[^"]+";[^}]*src:url\("https:\/\/font0\.gladoffice\.com\//,
    )
  })

  it('every preview language is copied with the preview bar', () => {
    const site = process.env.GLADOFFICE_STYLES_PREVIEWS_URL?.trim() || undefined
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

  it('the CSP allows the inline scripts by hash', () => {
    const headers = read('_headers')
    const csp = /^\s+Content-Security-Policy: (.*)$/m.exec(headers)![1]!
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'")
    for (const file of [pageFile('en'), pageFile('ko', sample()[1]!.id), '404.html']) {
      for (const m of read(file).matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
        const hash = createHash('sha256').update(m[1]!).digest('base64')
        expect(csp, file).toContain(`'sha256-${hash}'`)
      }
    }
  })
})

// Home's static pages are built in full even in a quick build (GLADOFFICE_STYLES_ONLY)
describe.skipIf(!built)("the built home's static pages", () => {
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
          ...main.matchAll(/class="style-card" href="\/(?:[a-zA-Z-]+\/)?([a-z0-9-]+)"/g),
        ].map((m) => m[1]!)
        expect(ids.length, file).toBe(n < pages ? size : data!.styles.length - size * (pages - 1))
        seen.push(...ids)
        const path = n === 1 ? root : `${root}page/${n}`
        expect(html, file).toContain(
          `<link rel="canonical" href="https://styles.gladoffice.com/${path}"`,
        )
        if (n > 1)
          expect(html, file).toMatch(/<link rel="prev" href="https:\/\/styles\.gladoffice\.com\//)
        else expect(html, file).not.toContain('rel="prev"')
        if (n < pages)
          expect(html, file).toContain(
            `<link rel="next" href="https://styles.gladoffice.com/${root}page/${n + 1}"`,
          )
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
})
