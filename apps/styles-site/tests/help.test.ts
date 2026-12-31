// SPDX-License-Identifier: Apache-2.0
// The Help site (docs/spec/help-site.md, Acceptance): links, apps, formats, icons,
// languages, sitemaps, text marks and the file budget.
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { SITE_DICTIONARIES } from '@gladoffice/web/site'
import { homeCardRegistry } from '@gladoffice/web/src/shell-registry'
import { readAppData, shellDictionaries } from '../src/help/lib/app-data'
import {
  APP_LINKS,
  APP_SLUGS,
  APP_TABLE,
  NAMES_AHEAD_OF_SHELL,
  isAppSlug,
  linkOf,
  makeApps,
} from '../src/help/lib/apps'
import { conversionFormats, makeContent, pagesOf } from '../src/help/lib/content'
import { appDoes, type AppSlug } from '../src/help/lib/apps'
import { CONTENT } from '../src/help/lib/content-files'
import { GLYPHS } from '../src/help/lib/format-icon-data'
import {
  ALIASES,
  appTileUse,
  canonical,
  categoryOf,
  formatIcon,
  formatIconUse,
  glyphUse,
  iconSheet,
  pointIcons,
} from '../src/help/lib/format-icon'
import en from '../src/help/i18n/en'
import { headLinks } from '../src/help/lib/head'
import { INDEX_IDS, allowMissing, makeLinks, pathOf } from '../src/help/lib/links'
import { makeModel } from '../src/help/lib/model'
import { helpSitemap, sitemapLanguages } from '../src/help/lib/sitemap'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { SHORTCUT_APPS } from '../src/help/lib/shortcuts'
import { linkTargets, renderText, targetKind, TextError } from '../src/help/lib/text'
import { REPO } from '../src/lib/paths.mjs'
import { SITE_LANGS } from '../src/lib/types'
import { WEIGHT_BUDGET, pageWeights } from '../scripts/help-weight.mjs'
import { auditFolders } from '../../../tools/site-head-audit.mjs'

const DATA = readAppData(APP_LINKS, await shellDictionaries(SITE_LANGS))
/** the shell's dictionaries but English, read here on their own */
const SHELLS = import.meta.glob<Record<string, string>>(
  ['../../web/src/i18n/*.ts', '!../../web/src/i18n/en*.ts', '!../../web/src/i18n/*.svelte.ts'],
  { eager: true, import: 'default' },
)
const APPS = makeApps(DATA)
const MODEL = makeModel(CONTENT, APPS)
const absolute = (path: string) => new URL(path, 'https://gladoffice.com/').href

/** every string in a value with its JSON path */
function* strings(value: unknown, path = ''): Generator<[string, string]> {
  if (typeof value === 'string') yield [value, path]
  else if (Array.isArray(value))
    for (const [i, v] of value.entries()) yield* strings(v, `${path}[${i}]`)
  else if (value && typeof value === 'object')
    for (const [k, v] of Object.entries(value))
      if (k !== 'src') yield* strings(v, path ? `${path}.${k}` : k)
}
/** every content file's data with a name */
const allFiles = () => [
  ['pages.json', CONTENT.index.en] as const,
  ...CONTENT.pages.flatMap((p) => [
    [p.id, p.en] as const,
    ...Object.entries(p.byLang).map(([l, d]) => [`${l}/${p.id}`, d] as const),
  ]),
]

/** the format ids of the spec's page list (Page list) */
const SPEC_FORMATS =
  `docx doc docm dotx odt rtf gladdoc xlsx xls xlsm xlsb xltx csv tsv ods gladsheet pptx ppt pptm ppsx potx
odp key pdf png jpg webp gif avif tiff psd bmp ico heic tga jxl dng svg glad mp3 wav m4a flac ogg aac opus musicxml mxl
mid abc gladmusic mp4 webm mov m4v epub mobi azw3 fb2 cbz zip 7z tar gz ttf otf woff woff2 eml msg ics vcf
ipynb glb gltf obj stl md txt html css js ts json xml yaml toml py sql srt vtt tex ini log sh
ass lrc mscz gladimage gladaudio gladsound`.split(/\s+/)

describe('help site', () => {
  // the page parts read .cache/help.json, which a build writes: gather it from the app
  // as it is now, so a checkout without a build tests the same data (scripts/help-data.ts)
  beforeAll(() => {
    execFileSync('bun', [join(import.meta.dirname, '..', 'scripts', 'help-data.ts')], {
      cwd: join(import.meta.dirname, '..'),
      stdio: 'ignore',
    })
  }, 120_000)

  it('every help link names a page that exists', () => {
    const links = makeLinks((id) => CONTENT.byId.has(id))
    const missing = new Set<string>()
    for (const [file, data] of allFiles()) {
      const related = 'related' in data ? (data.related as string[]) : []
      const ids = [
        ...related.map((id) =>
          /^[a-z0-9]+$/.test(id) && !(INDEX_IDS as readonly string[]).includes(id)
            ? `formats/${id}`
            : id,
        ),
        ...[...strings(data)].flatMap(([text]) =>
          linkTargets(text).filter((t) => targetKind(t) === 'page'),
        ),
      ]
      for (const id of ids) if (!links.exists(id)) missing.add(`${id} (from ${file})`)
    }
    if (allowMissing()) console.warn([...missing].sort().join('\n'))
    else expect([...missing].sort()).toEqual([])
  })

  // read here, after beforeAll wrote it: elsewhere it could be a stale build's, or half rewritten
  it("the built data has every keyboard page's list in every language", () => {
    const { shortcuts } = JSON.parse(
      readFileSync(join(import.meta.dirname, '..', '.cache', 'help.json'), 'utf8'),
    ) as {
      shortcuts: Record<string, Record<string, { rows: { win: string[]; mac: string[] }[] }[]>>
    }
    for (const app of SHORTCUT_APPS) {
      expect(Object.keys(shortcuts[app] ?? {}), app).toHaveLength(21)
      for (const row of shortcuts[app]!.en!.flatMap((g) => g.rows))
        expect(row.win.length + row.mac.length, app).toBeGreaterThan(0)
    }
    // each page has its own editor's list
    const labels = (app: string) =>
      shortcuts[app]!.en!.flatMap((g) => g.rows.map((r) => (r as { label?: string }).label))
    expect(labels('text')).toContain('Find next')
    expect(labels('audio')).toContain('Play or pause')
  })

  it('every app slug maps to an editor kind and a new link', async () => {
    // lib/parts reads .cache/help.json when it loads: import it after beforeAll wrote it
    const { appNameHtml } = await import('../src/help/lib/parts')
    for (const slug of APP_SLUGS) {
      const { kind, card } = APP_TABLE[slug]
      expect(DATA.editors[kind], slug).toBeDefined()
      // the app's own new link opens this app's Home card or viewer
      expect(DATA.newLinks[linkOf(slug)], slug).toBe(card)
    }
    // `#/new/video` makes a new video (the Video editor, slug `movie`); the Video viewer's
    // link is `player`
    expect(APPS.newLink('video')).toBe('/#/new/player')
    expect(APPS.newLink('movie')).toBe('/#/new/video')
    expect(APPS.newLink('doc')).toBe('/#/new/doc')
    // the SVG editor is called SVG Vector; its slug and link stay svg (owner decision, 2026-11-14)
    expect(APPS.nameOf('svg')).toBe('SVG Vector')
    expect(APPS.newLink('svg')).toBe('/#/new/svg')
    // the editors of this build's Home cards (3D off), and every viewer
    expect(APPS.editors).toHaveLength(13)
    expect(APPS.viewers).toEqual(DATA.viewerKinds)
    // every app has a page
    for (const slug of APP_SLUGS) expect(CONTENT.byId.has(`apps/${slug}`), slug).toBe(true)
    // no app carries a Preview label (architecture.md, Feature switches)
    for (const slug of APP_SLUGS) expect(appNameHtml(slug), slug).not.toContain('Preview')
    expect(JSON.stringify(CONTENT.byId.get('apps/movie'))).not.toMatch(/marked \*\*Preview/)
  })

  it('an app page lists what its Home card opens, saves and exports, a viewer what it opens and exports', () => {
    for (const slug of APP_SLUGS) {
      const card = DATA.homeCategories.find((c) => c.id === APP_TABLE[slug].card)
      const lists = APPS.formatsOf(slug)
      if (card) {
        expect(new Set(lists.opens), slug).toEqual(new Set(card.opens.map(canonical)))
        expect(new Set(lists.saves), slug).toEqual(new Set(card.saves.map(canonical)))
        expect(new Set(lists.exports), slug).toEqual(new Set(card.exports.map(canonical)))
      } else {
        const exts = DATA.editors[APP_TABLE[slug].kind]!.extensions
        expect(new Set(lists.opens), slug).toEqual(new Set(exts.map(canonical)))
        expect(lists.saves, slug).toEqual([])
      }
      // a format is a save or an export, never both, but for a card's alsoSaved: a different
      // writer of the same extension, which Home's tooltip names on both lines too (the SVG
      // editor's Optimized SVG beside its .svg Save; shell.md, Format bubbles)
      const entry = homeCardRegistry.find((c) => c.id === card?.id)
      const alsoSaved = (entry && 'alsoSaved' in entry ? entry.alsoSaved : []).map(canonical)
      for (const ext of lists.exports)
        if (!alsoSaved.includes(ext)) expect(lists.saves, `${slug} ${ext}`).not.toContain(ext)
    }
    expect(APPS.formatsOf('svg').saves).toEqual(['svg'])
    expect(APPS.formatsOf('svg').exports).toContain('svg')
    // the Video viewer's Save frame as PNG, outside its Save As
    expect(new Set(APPS.formatsOf('video').exports)).toEqual(new Set(['webm', 'mp4', 'gif', 'png']))
    // the SVG editor opens Lottie through File › Import Lottie…
    expect(APPS.formatsOf('svg').opens).toEqual(['svg', 'ai', 'lottie', 'json'])
    expect(APPS.formatsOf('music').saves).toEqual(['gladmusic'])
    // a viewer exports what its Save As converts to: an e-book to AZW3
    expect(APPS.formatsOf('ebook').exports).toContain('azw3')
    // spellings fold into one format: jpeg is jpg
    expect(APPS.formatsOf('image').opens).toContain('jpg')
    expect(APPS.formatsOf('image').opens).not.toContain('jpeg')
  })

  it("an app's Opens row shows six common formats and the rest behind +N more", async () => {
    const { CHIPS_SHOWN, shortChips } = await import('../src/help/lib/parts')
    const opens = APPS.formatsOf('text').opens
    expect(opens.length).toBeGreaterThan(CHIPS_SHOWN + 1)
    const row = shortChips(opens, ['md', 'html'], 'en')
    const [shown, rest] = row.split('<li class="more-chips">')
    const exts = (html: string) => [...html.matchAll(/<\/svg>\.([a-z0-9]+)</g)].map((m) => m[1])
    // the fan's formats first, every format once, the rest behind a disclosure without script
    expect(exts(shown!)).toHaveLength(CHIPS_SHOWN)
    expect(exts(shown!).slice(0, 2)).toEqual(['md', 'html'])
    expect(new Set([...exts(shown!), ...exts(rest!)])).toEqual(new Set(opens))
    expect(rest).toContain(`<details><summary>+${opens.length - CHIPS_SHOWN} more</summary>`)
    // a short row has no disclosure
    expect(shortChips(['png', 'jpg'], [], 'en')).not.toContain('<details>')
  })

  it('an app page relates apps only and a format page formats only', async () => {
    const { validatePage } = await import('../src/help/lib/schema')
    const related = (id: string, ids: string[]) => {
      const page = CONTENT.byId.get(id)!
      return validatePage(
        page.kind,
        { ...page.en, related: ids },
        { file: 'f', english: true },
      ).filter((i) => i.field.startsWith('related'))
    }
    expect(related('apps/pdf', ['apps/doc', 'apps/sheet', 'apps/image'])).toEqual([])
    expect(related('apps/pdf', ['apps/doc', 'apps/sheet', 'formats/pdf']).length).toBe(1)
    expect(related('apps/pdf', ['apps/doc', 'apps/sheet', 'convert/pdf-to-docx']).length).toBe(1)
    expect(related('apps/pdf', ['apps/doc']).map((i) => i.reason)).toContain(
      'needs at least 3 items',
    )
    expect(related('formats/epub', ['formats/mobi', 'formats/azw3', 'formats/pdf'])).toEqual([])
    expect(related('formats/epub', ['formats/mobi', 'formats/azw3', 'apps/ebook']).length).toBe(1)
    expect(related('formats/epub', ['formats/mobi', 'formats/azw3', 'mobi']).length).toBe(1)
    // and every page follows it
    // (a guide's related are guides: its own validator, Guide pages)
    for (const page of CONTENT.pages)
      if (page.kind === 'apps' || page.kind === 'formats')
        for (const id of (page.en as { related: string[] }).related)
          expect(id, page.id).toMatch(page.kind === 'apps' ? /^apps\// : /^formats\//)
  })

  it('a format matches its name, extensions and category', async () => {
    const { formatMatches, formatSearchText } = await import('../src/help/lib/format-filter.js')
    const jpg = formatSearchText({
      ext: 'jpg',
      aliases: ['jpeg'],
      name: 'JPEG image',
      category: 'Images',
    })
    for (const q of ['', 'jpg', '.JPG', 'jpeg', '.jpeg', 'JPEG image', 'image', 'images', '  jp  '])
      expect(formatMatches(jpg, q), q).toBe(true)
    for (const q of ['png', 'jpg png', 'document']) expect(formatMatches(jpg, q), q).toBe(false)
    // in the page's language: the category's name is the translated one
    expect(
      formatMatches(
        formatSearchText({
          ext: 'pdf',
          aliases: [],
          name: 'Portable Document Format',
          category: 'PDF',
        }),
        'portable',
      ),
    ).toBe(true)
  })

  it('the conversion map draws every conversion the app does between formats with a page, each format once', () => {
    const groups = MODEL.conversionMap()
    const all = groups.flatMap((g) => g.formats.map((f) => f.ext))
    expect(new Set(all).size).toBe(all.length)
    for (const g of groups)
      for (const f of g.formats) expect(categoryOf(f.ext), f.ext).toBe(g.category)
    const targets = groups.flatMap((g) => g.formats.flatMap((f) => f.targets))
    // every conversion page, linked to its page
    for (const p of MODEL.conversions) {
      const { from, to } = conversionFormats(p.key)
      expect(targets.find((t) => t.from === from && t.to === to)?.page, p.id).toBe(p.id)
    }
    // every other conversion the app does between two formats with a page, once, opening its app
    const caps = APPS.data.conversions.map((c) => `${canonical(c.from)}>${canonical(c.to)}`)
    const hasPage = (ext: string) => CONTENT.byId.has(`formats/${ext}`)
    for (const key of new Set(caps)) {
      const [from, to] = key.split('>') as [string, string]
      if (from === to || !hasPage(from) || !hasPage(to)) continue
      expect(
        targets.filter((t) => t.from === from && t.to === to),
        key,
      ).toHaveLength(1)
    }
    for (const t of targets.filter((t) => !t.page)) {
      expect(caps, `${t.from}>${t.to}`).toContain(`${t.from}>${t.to}`)
      expect(t.apps).toContain(t.app)
    }
    // a format's own map: what converts to it and what it converts to, nothing else
    const own = MODEL.conversionMap({ format: 'heic' }).flatMap((g) =>
      g.formats.flatMap((f) => f.targets),
    )
    expect(own.length).toBeGreaterThan(0)
    for (const t of own) expect([t.from, t.to]).toContain('heic')
    // an app's own map: the conversions that app does
    const image = MODEL.conversionMap({ app: 'image' }).flatMap((g) =>
      g.formats.flatMap((f) => f.targets),
    )
    expect(image.length).toBeGreaterThan(0)
    for (const t of image) expect(t.app).toBe('image')
  })

  it("every conversion page's pair is a real capability", () => {
    // the capability table (@gladoffice/platform/conversions): the pair, done by the page's app
    const caps = APPS.data.conversions.map((c) => ({
      ...c,
      from: canonical(c.from),
      to: canonical(c.to),
    }))
    const missing = MODEL.conversions.filter((page) => {
      const { from, to } = MODEL.pair(page)
      return !caps.some((c) => c.from === from && c.to === to && appDoes(page.en.app as AppSlug, c))
    })
    expect(missing.map((p) => `${p.key} (${p.en.app})`)).toEqual([])
  })

  it('an open-only format is never a target and the map marks it', () => {
    const targets = new Set(MODEL.pairs.map((p) => p.to))
    const only = MODEL.formats.map((f) => f.key).filter(MODEL.isOpenOnly)
    expect(only).toContain('heic')
    for (const ext of only) expect(targets.has(ext), ext).toBe(false)
    // a format written back to its own file is not open-only (a macro workbook)
    expect(MODEL.isOpenOnly('xlsm')).toBe(false)
    // a conversion without a page opens the app that does it
    const heic = MODEL.pairs.find((p) => p.from === 'heic' && p.to === 'webp')
    expect(heic).toMatchObject({ app: 'image' })
    expect(heic?.page).toBeUndefined()
  })

  it("a format page's apps are the editors that open its extension", () => {
    const differ: string[] = []
    for (const page of MODEL.formats) {
      const expected = APPS.appsOpening(page.key)
      expect(expected.length, page.id).toBeGreaterThan(0)
      const listed = page.en.apps.map((a) => a.app)
      if (listed.length !== expected.length || !expected.every((a) => listed.includes(a)))
        differ.push(
          `${page.id}: the page lists ${listed.join(', ')}; file-kind gives ${expected.join(', ')}`,
        )
    }
    expect(differ).toEqual([])
    // File › Open with: Markdown opens in Code & Text and Document
    expect(APPS.appsOpening('md')).toEqual(['text', 'doc'])
  })

  it('a format page lists the conversions that have a page', () => {
    for (const conversion of MODEL.conversions) {
      const { from, to } = MODEL.pair(conversion)
      expect(MODEL.conversionsFrom(from)).toContain(conversion)
      expect(MODEL.conversionsTo(to)).toContain(conversion)
    }
    for (const page of MODEL.formats)
      for (const c of [...MODEL.conversionsFrom(page.key), ...MODEL.conversionsTo(page.key)])
        expect(c.key.split('-to-'), page.id).toContain(page.key)
  })

  it('every format with a page has an icon category', () => {
    for (const ext of [...SPEC_FORMATS, ...MODEL.formats.map((p) => p.key)])
      expect(categoryOf(ext), ext).not.toBe('other')
    // a format page is one per format, never per spelling
    for (const page of MODEL.formats) expect(Object.keys(ALIASES), page.id).not.toContain(page.key)
  })

  it('every glyph a page names is in the icon data', () => {
    for (const page of pagesOf(CONTENT, 'apps'))
      for (const f of page.en.features)
        expect(GLYPHS[f.glyph], `${page.id}: ${f.glyph}`).toBeDefined()
  })

  it('a conversion page names two formats and an app that exist', () => {
    for (const page of MODEL.conversions) {
      const { from, to } = conversionFormats(page.key)
      expect(from, page.id).not.toBe(to)
      for (const ext of [from, to]) {
        expect(categoryOf(ext), `${page.id}: ${ext}`).not.toBe('other')
        expect(canonical(ext), `${page.id}: ${ext} is a spelling`).toBe(ext)
      }
      expect(isAppSlug(page.en.app), `${page.id}: ${page.en.app}`).toBe(true)
    }
  })

  it("app names are the shell's names", () => {
    for (const slug of APP_SLUGS) {
      const card = APP_TABLE[slug].card
      const shell = DATA.labels[card]
      expect(shell, card).toBeDefined()
      expect(APPS.nameOf(slug), slug).toBe(NAMES_AHEAD_OF_SHELL[card] ?? shell)
    }
    // a name decided ahead of the shell is deleted once the shell says the same
    for (const [card, name] of Object.entries(NAMES_AHEAD_OF_SHELL))
      expect(DATA.labels[card], `${card}: delete the override, the shell says "${name}"`).not.toBe(
        name,
      )
    expect(Object.keys(NAMES_AHEAD_OF_SHELL)).toEqual([])
  })

  it("app names in a language are the shell's names in that language", async () => {
    // lib/parts reads .cache/help.json when it loads: import it after beforeAll wrote it
    const { appNameHtml } = await import('../src/help/lib/parts')
    for (const lang of SITE_LANGS) {
      if (lang === 'en') continue
      const shell = SHELLS[`../../web/src/i18n/${lang}.ts`]
      expect(shell, lang).toBeDefined()
      for (const slug of APP_SLUGS) {
        const name = shell![`label_${APP_TABLE[slug].card}`]
        expect(name, `${lang} ${slug}`).toBeDefined()
        expect(APPS.nameOf(slug, lang), `${lang} ${slug}`).toBe(name)
      }
    }
    // English stays the default, and the pages' data (.cache/help.json) has the languages
    expect(APPS.nameOf('doc')).toBe(DATA.labels.docs)
    expect(APPS.nameOf('doc', 'de')).not.toBe(APPS.nameOf('doc'))
    expect(appNameHtml('doc', 'de')).toBe(escapeMarkup(APPS.nameOf('doc', 'de')))
    expect(appNameHtml('doc')).toBe(escapeMarkup(APPS.nameOf('doc')))
  })

  it('chips and linked format icons are left to right', async () => {
    const { chips, iconLinks } = await import('../src/help/lib/parts')
    // a format with a page is a link, one without is a span: both read `.ext` left to right
    const row = chips(['pdf', 'zzz'], 'ar')
    const tags = [...row.matchAll(/<li>(<(?:a|span)\b[^>]*>)/g)].map((m) => m[1]!)
    expect(tags).toHaveLength(2)
    for (const tag of tags) expect(tag).toContain('dir="ltr"')
    const page = MODEL.conversions.find((p) => p.key === 'heic-to-jpg')!
    const icons = iconLinks([page], 'to', 'he')
    const links = [...icons.matchAll(/<a\b[^>]*>/g)].map((m) => m[0])
    expect(links).toHaveLength(1)
    expect(links[0]).toContain('dir="ltr"')
  })

  it('no page text names an internal project or the former product name', () => {
    // built from parts so this file never spells them (as apps/web/tests/site-pages.test.ts)
    const banned = new RegExp(
      [
        '\\boffic' + 'ed\\b',
        'one\\s*true\\s*pdf',
        'open' + 'artboard',
        'svg\\s*' + 'workshop',
        'gen' + 'office',
        'gen' + 'spark',
      ].join('|'),
      'i',
    )
    const found: string[] = []
    for (const [file, data] of allFiles())
      for (const [text, path] of strings(data))
        if (banned.test(text)) found.push(`${file}: ${path}`)
    expect(found).toEqual([])
  })

  it('a fallback page has the English canonical and no hreflang of its own', () => {
    const head = headLinks('apps/pdf', 'de', ['en'], absolute)
    expect(head.translated).toBe(false)
    expect(head.canonical).toBe('https://gladoffice.com/help/apps/pdf')
    expect(head.alternates).toEqual([])
  })

  it('hreflang lists only the translated languages', () => {
    const head = headLinks('formats/epub', 'de', ['en', 'de', 'zh'], absolute)
    expect(head.canonical).toBe('https://gladoffice.com/de/help/formats/epub')
    expect(head.alternates).toEqual([
      { hreflang: 'en', href: 'https://gladoffice.com/help/formats/epub' },
      { hreflang: 'de', href: 'https://gladoffice.com/de/help/formats/epub' },
      { hreflang: 'zh-Hans', href: 'https://gladoffice.com/zh/help/formats/epub' },
      { hreflang: 'x-default', href: 'https://gladoffice.com/help/formats/epub' },
    ])
  })

  it('every page lives under /help, the language first (owner, 2026-12-01)', () => {
    expect(pathOf('help', 'en')).toBe('/help')
    expect(pathOf('help', 'de')).toBe('/de/help')
    expect(pathOf('apps/pdf', 'en')).toBe('/help/apps/pdf')
    expect(pathOf('apps/pdf', 'zh-TW')).toBe('/zh-TW/help/apps/pdf')
    expect(pathOf('formats', 'de')).toBe('/de/help/formats')
    // the built site: nothing at the root but the section, the languages' folders, the
    // sitemaps, the build's record and the host's files
    const out = join(REPO, 'dist-help')
    if (!existsSync(out)) return
    const root = readdirSync(out).filter(
      (name) =>
        !/^(?:help|help\.html|404\.html|_headers|_redirects|gladoffice-build\.json|sitemap-help-[A-Za-z-]+\.xml)$/.test(
          name,
        ) && !/^[a-z]{2}(?:-[A-Z]{2})?$/.test(name),
    )
    expect(root).toEqual([])
    for (const name of readdirSync(out).filter((n) => /^[a-z]{2}(?:-[A-Z]{2})?$/.test(n)))
      expect(readdirSync(join(out, name)).sort(), name).toEqual(['help', 'help.html'])
  })

  it('the help sitemap lists translated pages only', () => {
    const en = CONTENT.byId.get('formats/epub')!.en
    const content = makeContent({
      'en/pages.json': CONTENT.index.en,
      'en/formats/epub.json': en,
      'en/convert/heic-to-jpg.json': CONTENT.byId.get('convert/heic-to-jpg')!.en,
      'fr/formats/epub.json': JSON.parse(
        JSON.stringify(en, (k, v) => (k === 'src' ? undefined : v)),
      ),
    })
    expect(content.issues).toEqual([])
    // every language: each app's keyboard page is translated in all of them (Guide pages)
    expect(sitemapLanguages(content)).toEqual([...SITE_LANGS])
    const de = helpSitemap('de', 'https://gladoffice.com/', content)
    expect(de).toContain('<loc>https://gladoffice.com/de/help/shortcuts/doc</loc>')
    expect(de).not.toContain('<loc>https://gladoffice.com/de/help/formats/epub</loc>')
    const fr = helpSitemap('fr', 'https://gladoffice.com/', content)
    expect(fr).toContain('<loc>https://gladoffice.com/fr/help/formats/epub</loc>')
    expect(fr).not.toContain('<loc>https://gladoffice.com/fr/help/conversions/heic-to-jpg</loc>')
    expect(fr).not.toContain('<loc>https://gladoffice.com/fr/help</loc>')
    const enMap = helpSitemap('en', 'https://gladoffice.com/', content)
    expect(enMap).toContain('<loc>https://gladoffice.com/help</loc>')
    expect(enMap).toContain('<loc>https://gladoffice.com/help/conversions/heic-to-jpg</loc>')
    expect(enMap).not.toContain('https://gladoffice.com/fr/help/conversions/heic-to-jpg')
    // the alternates are in each page's head, not repeated in the sitemaps (Search engines)
    for (const map of [fr, enMap]) expect(map).not.toMatch(/xhtml|hreflang/)
  })

  it('conversion pages live under /help/conversions and nothing links to /convert', () => {
    expect(pathOf('convert', 'en')).toBe('/help/conversions')
    expect(pathOf('convert/heic-to-jpg', 'en')).toBe('/help/conversions/heic-to-jpg')
    expect(pathOf('convert/xls-to-xlsx', 'de')).toBe('/de/help/conversions/xls-to-xlsx')
    expect(pathOf('formats/convert', 'en')).toBe('/help/formats/convert')
    // the built site: no page and no link at /convert, which is the app's (URLs)
    const out = join(REPO, 'dist-help')
    if (!existsSync(out)) return
    expect(existsSync(join(out, 'help', 'convert.html'))).toBe(false)
    expect(existsSync(join(out, 'help', 'convert'))).toBe(false)
    const html = readFileSync(join(out, 'help', 'conversions', 'heic-to-jpg.html'), 'utf8')
    expect(html).not.toMatch(/href="(?:\/[a-z]{2}(?:-[A-Z]{2})?)?\/convert[/"]/)
  })

  it('the text marks render links, bold and code and nothing else', () => {
    const page = (id: string) => (id === 'apps/pdf' ? '/apps/pdf' : undefined)
    expect(renderText('**Edit** the `.pdf` in the [PDF app](apps/pdf).', { page })).toBe(
      '<b>Edit</b> the <code>.pdf</code> in the <a href="/apps/pdf">PDF app</a>.',
    )
    expect(renderText('See [the spec](https://example.org/a?b=1&c=2).', { page })).toBe(
      'See <a href="https://example.org/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer" aria-describedby="site-external-link-hint">the spec</a>.',
    )
    expect(renderText('[Privacy](/privacy)', { page })).toBe('<a href="/privacy">Privacy</a>')
    // an app route of the main site (the intro's Install link)
    expect(renderText('[Install it](/#/install)', { page })).toBe(
      '<a href="/#/install">Install it</a>',
    )
    expect(() => renderText('[x](/#/a b)', { page })).toThrow(TextError)
    // HTML is text; a missing page is its label; _italic_ and # are plain
    expect(renderText('<script>x</script> _a_ # b', { page })).toBe(
      '&lt;script&gt;x&lt;/script&gt; _a_ # b',
    )
    expect(renderText('[Gone](apps/none)', { page })).toBe('Gone')
    expect(() => renderText('[x](javascript:alert(1))', { page })).toThrow(TextError)
    expect(() => renderText('**open', { page })).toThrow(TextError)
  })

  it('the format icon is the same SVG for the same input', () => {
    const a = formatIcon({ ext: 'epub', size: 64 })
    expect(formatIcon({ ext: '.EPUB', size: 64 })).toBe(a)
    expect(a).toMatch(/^<svg [^>]*viewBox="0 0 64 64"/)
    expect(a).not.toMatch(/\bid=|<text|font-family/)
    // a spelling has its format's colours and its own label
    expect(formatIcon({ ext: 'jpeg' }).slice(0, 400)).toBe(formatIcon({ ext: 'jpg' }).slice(0, 400))
    expect(formatIcon({ ext: 'docx', size: 24 })).not.toBe(formatIcon({ ext: 'docx', size: 48 }))
  })

  it("each icon is drawn once in the site's icon file and every reference has its symbol", () => {
    const body = [
      formatIconUse({ ext: 'epub', size: 64 }),
      formatIconUse({ ext: 'epub', size: 96 }),
      formatIconUse({ ext: 'jpeg', size: 18, label: false }),
      formatIconUse({ ext: 'pdf', size: 24 }),
      appTileUse({ kind: 'pdf', size: 28 }),
      glyphUse('check', 20),
      glyphUse('check', 20),
    ].join('')
    const sheet = iconSheet(body)
    // a file of its own (Icons): a standalone SVG, nothing for a page's layout
    expect(sheet).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"><defs>/)
    expect(pointIcons(body, '/help/_assets/icons.0123456789.svg')).toBe(
      body.replaceAll('<use href="#ki-', '<use href="/help/_assets/icons.0123456789.svg#ki-'),
    )
    const ids = [...sheet.matchAll(/<symbol id="([^"]+)"/g)].map((m) => m[1])
    expect(ids).toEqual(['ki-fl-epub', 'ki-fsb-jpeg', 'ki-fs-pdf', 'ki-t-pdf', 'ki-g-check'])
    // the symbol is the inline icon's drawing, its label letters each outlined once
    const [, page, fill] = /<path d="([^"]+)" fill="([^"]+)"/.exec(formatIcon({ ext: 'epub' }))!
    expect(sheet).toContain(`<path id="ki-s-page-l" d="${page}" style=`)
    expect(sheet).toContain(`<use href="#ki-s-page-l" fill="${fill}"/>`)
    // what every icon of a cut shares is drawn once: a chip's blank page is two references
    const chip = /<symbol id="ki-fsb-jpeg".*?<\/symbol>/.exec(sheet)![0]
    expect(chip).toMatch(
      /^<symbol [^>]*><use href="#ki-s-page-s" fill="#[0-9a-f]{6}"\/><use href="#ki-s-top-s" fill="#[0-9a-f]{6}"\/><\/symbol>$/,
    )
    expect(sheet.split('<g id="ki-s-top-s"').length - 1).toBe(1)
    expect(sheet).not.toMatch(/\d\.\d{6,}/)
    for (const ch of 'EPUBDF') expect(sheet.split(`<path id="ki-l-${ch}"`).length - 1, ch).toBe(1)
    expect(sheet).toContain('<use href="#ki-l-E"')
    expect(() => iconSheet('<use href="#ki-g-no-such-glyph"/>')).toThrow()
    expect(iconSheet('<p>no icons</p>')).toBe('')
    // the built site: pages refer to the one icon file, which has a symbol for every
    // reference and no unused one; each icon reserves its size before the file arrives
    const out = join(REPO, 'dist-help')
    if (!existsSync(out)) return
    const files = readdirSync(join(out, 'help', '_assets')).filter((f) =>
      /^icons\.[0-9a-f]{10}\.svg$/.test(f),
    )
    expect(files).toHaveLength(1)
    const file = `/help/_assets/${files[0]}`
    const iconFile = readFileSync(join(out, file), 'utf8')
    const symbols = new Set([...iconFile.matchAll(/<symbol id="(ki-[^"]+)"/g)].map((m) => m[1]))
    const refs = new Set<string>()
    const pages: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(dir, { withFileTypes: true }))
        if (name.isDirectory() && name.name !== '_assets') walk(join(dir, name.name))
        else if (name.name.endsWith('.html')) pages.push(join(dir, name.name))
    }
    walk(out)
    for (const page of pages) {
      const html = readFileSync(page, 'utf8')
      expect(html, page).not.toMatch(/<symbol |href="#ki-/)
      for (const m of html.matchAll(/<use href="([^"#]*)#(ki-[^"]+)"/g)) {
        expect(m[1], page).toBe(file)
        refs.add(m[2]!)
      }
    }
    expect(symbols).toEqual(refs)
    const defined = [...iconFile.matchAll(/<(?:symbol|path|g) id="(ki-[^"]+)"/g)].map((m) => m[1])
    expect(new Set(defined).size).toBe(defined.length)
    for (const page of [
      'help/apps/pdf.html',
      'help/formats/pdf.html',
      'help/conversions/heic-to-jpg.html',
      'help/conversions.html',
    ]) {
      const html = readFileSync(join(out, page), 'utf8')
      for (const [svg] of html.matchAll(
        /<svg [^>]*><use href="\/help\/_assets\/icons[^>]*><\/svg>/g,
      ))
        expect(svg, page).toMatch(/ width="\d+" height="\d+"/)
    }
  })

  it('the Help 404 page links to the hub and the app and is not indexed', () => {
    const page = readFileSync(join(REPO, 'apps/styles-site/src/help/pages/404.astro'), 'utf8')
    // every visible word comes from the dictionary
    for (const key of ['notFoundTitle', 'notFoundText', 'notFoundHub', 'notFoundApp'] as const) {
      expect(page).toContain(`s.${key}`)
      expect(en[key]).toBeTruthy()
    }
    const out = join(REPO, 'dist-help')
    if (!existsSync(out)) return
    const html = readFileSync(join(out, '404.html'), 'utf8')
    expect(html).toContain('<meta name="robots" content="noindex">')
    expect(html).not.toContain('rel="canonical"')
    expect(html).not.toContain('rel="alternate"')
    expect(html).not.toContain('application/ld+json')
    const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'))
    expect(main).toContain(`<h1>${en.notFoundTitle}</h1>`)
    expect(main).toMatch(/<a class="btn" href="\/help">/)
    expect(main).toContain(`<a href="/">${en.notFoundApp}</a>`)
  })

  it('the logo wordmark is drawn once and the page script is one cached file', async () => {
    const { chromeScriptPath, shareLogo } = await import('../src/help/lib/chrome-files.mjs')
    const word = '<path class="gladoffice-logo-word" transform="translate(1 2)" d="M0 0h9"/>'
    const { parts, defs } = shareLogo(`<header>${word}</header>`, `<footer>${word}</footer>`)
    expect(parts.join('')).not.toContain('d="M0 0h9"')
    expect(parts[1]).toBe(
      '<footer><use class="gladoffice-logo-word" transform="translate(1 2)" href="#gl-logo-word"/></footer>',
    )
    expect(defs).toContain('<path id="gl-logo-word" d="M0 0h9"/>')
    expect(shareLogo('<p>no logo</p>').defs).toBe('')
    // GitHub's mark, in the bar and in the phone's Menu
    const mark = shareLogo('<a><path d="M8 0c4.42 0z"/></a><a><path d="M8 0c4.42 0z"/></a>')
    expect(mark.parts).toEqual(['<a><use href="#gl-github"/></a><a><use href="#gl-github"/></a>'])
    expect(mark.defs).toContain('<path id="gl-github" d="M8 0c4.42 0z"/>')
    expect(chromeScriptPath('x')).toMatch(/^\/help\/_assets\/site\.[0-9a-f]{10}\.js$/)
    // the built pages: one wordmark path each, the script as a file beside them
    const out = join(REPO, 'dist-help')
    if (!existsSync(out)) return
    const html = readFileSync(join(out, 'help', 'conversions', 'heic-to-jpg.html'), 'utf8')
    expect(html.match(/<path id="gl-logo-word"/g)).toHaveLength(1)
    expect(html.match(/<path class="gladoffice-logo-word"/g)).toBeNull()
    expect(html.match(/<use href="#gl-github"\/>/g)).toHaveLength(2)
    // the theme script is minified, and no tag repeats what another says
    expect(/<script>([\s\S]*?)<\/script>/.exec(html)![1]!.trim()).not.toContain('\n')
    expect(html).not.toMatch(/og:locale:alternate|twitter:(?:title|description)/)
    const src = /<script src="(\/help\/_assets\/site\.[0-9a-f]{10}\.js)" defer><\/script>/.exec(
      html,
    )?.[1]
    expect(src).toBeDefined()
    expect(existsSync(join(out, src!.slice(1)))).toBe(true)
  })

  it('the map script is the shared core followed by the Help part', async () => {
    const { MAP_CORE, MAP_SCRIPT, mapScript } = await import('../src/help/lib/chrome-files.mjs')
    const { createRequire } = await import('node:module')
    const core = readFileSync(createRequire(import.meta.url).resolve(MAP_CORE), 'utf8')
    const own = readFileSync(join(REPO, 'apps', 'styles-site', MAP_SCRIPT), 'utf8')
    const script = mapScript(core, own)
    // one classic script: the core's function without `export`, then the site's part using it
    expect(script).not.toMatch(/^export /m)
    expect(script.indexOf('function mountConvertMap(')).toBeLessThan(
      script.indexOf('mountConvertMap({'),
    )
    expect(() => new Function(script)).not.toThrow()
  })

  it('a help page stays under its weight budget', () => {
    // the 100 KB line holds for English pages only (owner, 2026-11-17)
    const tmp = mkdtempSync(join(tmpdir(), 'help-weight-'))
    try {
      for (const [file, size] of [
        ['help/formats/a.html', 50_000],
        ['help/formats/c.html', 50_000],
        ['help/formats/b.html', 120_000],
        ['th/help/formats/a.html', 120_000],
        ['zh-TW/help/conversions/a-to-b.html', 120_000],
      ] as const) {
        mkdirSync(join(tmp, file, '..'), { recursive: true })
        writeFileSync(join(tmp, file), 'x'.repeat(size))
      }
      expect(pageWeights(tmp).over).toEqual(['help/formats/b.html: 120000 bytes (budget 100000)'])
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
    const out = join(REPO, 'dist-help')
    if (!existsSync(out)) return
    const { over } = pageWeights(out)
    expect(over).toEqual([])
    // the chrome's copies carry no hydration markers; the label outlines no space before a minus
    const pdf = readFileSync(join(out, 'help/formats/pdf.html'), 'utf8')
    expect(pdf).not.toMatch(/<!--(?:\[-?\d*|\]|)-->/)
    expect(pdf).not.toMatch(/<path id="ki-l-[^"]+" d="[^"]* -/)
    expect(WEIGHT_BUDGET).toEqual({
      typical: 60_000,
      page: 100_000,
      convertIndex: 400_000,
      site: 400_000_000,
    })
  })

  it('titles and descriptions are unique across the site', () => {
    const titles = new Map<string, string>()
    const descriptions = new Map<string, string>()
    const meta = [
      ...Object.entries(CONTENT.index.en).map(([k, m]) => [`pages.json ${k}`, m] as const),
      ...CONTENT.pages.map((p) => [p.id, p.en] as const),
    ]
    const dupes: string[] = []
    for (const [id, m] of meta) {
      if (titles.has(m.title)) dupes.push(`title of ${id} and ${titles.get(m.title)}`)
      if (descriptions.has(m.description))
        dupes.push(`description of ${id} and ${descriptions.get(m.description)}`)
      titles.set(m.title, id)
      descriptions.set(m.description, id)
    }
    expect(dupes).toEqual([])
  })

  it.skipIf(!existsSync(join(REPO, 'dist-help', 'help.html')))(
    'the built Help passes the head audit',
    () => {
      const { pages, errors } = auditFolders({ help: join(REPO, 'dist-help') })
      expect(pages.length).toBeGreaterThan(CONTENT.pages.length)
      expect(errors).toEqual([])
    },
    300_000,
  )

  it('the built site stays under the file budget', () => {
    // one HTML file per page and language, the sitemaps, the stylesheet, _headers, _redirects
    const planned = (CONTENT.pages.length + INDEX_IDS.length) * 21 + 21 + 8
    expect(planned).toBeLessThanOrEqual(9000)
    const out = join(REPO, 'dist-help')
    if (!existsSync(out)) return
    let n = 0
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (lstatSync(path).isSymbolicLink()) continue
        if (statSync(path).isDirectory()) walk(path)
        else n++
      }
    }
    walk(out)
    expect(n).toBeLessThanOrEqual(9000)
  })

  it('the top bar has Help and Docs links after Styles and the footer a Help link', () => {
    const barsFile = join(mkdtempSync(join(tmpdir(), 'help-bars-')), 'bars.json')
    // the bars as the build renders them: the shell's Svelte components on the server, under Bun
    // (as scripts/chrome.ts and scripts/help-data.ts); vitest compiles Svelte for the browser
    const code = `
      const { sectionChrome, siteChrome } = await import(${JSON.stringify(join(REPO, 'apps/web/config/site-pages.ts'))})
      const labels = () => { throw new Error('every language has static pages') }
      const styles = await siteChrome({ version: '1', langs: ['en', 'de'], labels, sectionName: () => 'GladOffice Styles' })
      const help = await sectionChrome({ section: 'help', version: '1', langs: ['en', 'de'], labels, sectionName: () => 'GladOffice Help' })
      await Bun.write(${JSON.stringify(barsFile)}, JSON.stringify({ styles: styles.bars, help: help.bars }))`
    // a file, not stdout: Bun's -e cuts a large stdout pipe short (the bars passed 146 KB)
    execFileSync('bun', ['-e', code], { cwd: REPO, encoding: 'utf8', maxBuffer: 64 << 20 })
    const { styles, help } = JSON.parse(readFileSync(barsFile, 'utf8')) as Record<
      'styles' | 'help',
      Record<string, { topbar: string; hub?: string; footer: string }>
    >
    const links = (bar: string) =>
      [
        ...bar
          .slice(bar.indexOf('class="site-nav"'))
          .matchAll(/<a (?:class="([^"]*)" )?href="([^"]*)"[^>]*data-label="([^"]*)"/g),
      ]
        .filter((m) => !m[1]?.includes('site-nav-tool'))
        .map((m) => [m[3], m[2], m[1] ?? ''])
    // the German labels of Help and Docs are the static pages' own strings (styles-site.md, Labels)
    const german = SITE_DICTIONARIES.de!
    for (const bar of [styles.de!.topbar, help.de!.topbar]) {
      const list = links(bar)
      const i = list.findIndex(([label]) => label === german.navStyles)
      expect(list[i + 1]?.slice(0, 2)).toEqual([german.navHelp, '/de/help'])
      expect(list[i + 2]?.slice(0, 2)).toEqual([german.navDocs, '/docs'])
      expect(list.at(-1)?.[2]).toBe('site-nav-open')
    }
    // on a Help page: "/ Help" to the hub, the Help link current, no search
    const bar = help.en!.topbar
    expect(bar).toMatch(/class="brand brand-section" href="\/help"/)
    expect(bar).toMatch(/href="\/help"[^>]*data-label="Help" aria-current="page"/)
    expect(bar).not.toContain('data-bar-search')
    expect(help.en!.hub).toMatch(/brand-section"[^>]*aria-current="page"/)
    // the site footer: Help right after Styles, current on a Help page (shell.md, Site footer)
    const footerLinks = (footer: string) =>
      [...footer.matchAll(/<a\b[^>]*\shref="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((m) => [m[2], m[1]])
    for (const footer of [styles.de!.footer, help.de!.footer]) {
      const list = footerLinks(footer)
      const i = list.findIndex(([label]) => label === german.navStyles)
      expect(list[i + 1]).toEqual([german.navHelp, '/de/help'])
    }
    expect(help.en!.footer).toMatch(/href="\/help"[^>]*aria-current="page"/)
    expect(styles.en!.footer).not.toMatch(/href="\/help"[^>]*aria-current/)
  })
})
