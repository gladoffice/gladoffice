// SPDX-License-Identifier: MIT
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { brotliCompress, constants } from 'node:zlib'
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { CATALOGUE_NAME_LANGS } from '../scripts/translations-core.mjs'
import { SHELF_CATEGORIES, SHELF_LANGS, SHELF_POOL } from '../scripts/shelf-core.mjs'
import {
  CATALOGUE_BUDGETS,
  categoryFileBudget,
  readNames,
  splitLexicon,
} from '../scripts/catalog-files.mjs'
import { decodeShelf, decodeSummary } from '../scripts/summary-core.mjs'

const read = (file: string) => readFileSync(new URL(file, import.meta.url))
const brotli = promisify(brotliCompress)
const json = (file: string) => JSON.parse(read(file).toString())
/** the catalogue summary's entries and Home's shelf cards, decoded from their columns */
const summaryEntries = () => decodeSummary(json('./index.json'))
const shelfCards = () => decodeShelf(json('./shelf.json'), summaryEntries())

describe('category catalogue', () => {
  it('regional templates and Midsummer celebrations are grouped by what they are made for', () => {
    const summary = summaryEntries() as { id: string; occasions?: string[] }[]
    const idsFor = (occasion: string) =>
      summary.filter((entry) => entry.occasions?.includes(occasion)).map((entry) => entry.id)

    expect(idsFor('christmas-eve')).not.toContain('mobile-video-were-engaged-g35310')
    expect(idsFor('summer-solstice')).toEqual(
      expect.arrayContaining([
        'card-midsommar-woven-wreath-g7193',
        'invitation-uppsala-summer-playbill-g9264',
        'story-midsummer-supper-club-g35059',
        'uppsala-midsummer-invite-astra150',
        'vertical-post-borgund-timber-playhouse-g3376',
        'vertical-post-meridian-solstice-herbarium-g5085',
      ]),
    )
    expect(idsFor('summer-solstice')).not.toContain('website-saint-johns-almanac-g33617')
    expect(idsFor('summer-solstice')).not.toContain('website-mola-yoga-day-g33614')
    expect(idsFor('tet')).toHaveLength(12)
    expect(idsFor('seollal')).toEqual(['vertical-post-dalbit-seollal-garden-glyph-g7367'])
    for (const id of [...idsFor('tet'), ...idsFor('seollal')]) {
      expect(idsFor('chinese-new-year')).not.toContain(id)
    }
    expect(idsFor('juneteenth')).toContain('flyer-freedom-day-marquee-g3200')
    expect(idsFor('juneteenth')).not.toContain('resume-abernathy-archive-current-g5200')
    expect(idsFor('cinco-de-mayo')).toContain('flyer-talavera-workshop-fiesta-g5173')
    expect(idsFor('bastille-day')).toContain('flyer-july-bal-village-mosaic-g7240')
    expect(idsFor('onam')).toEqual([
      'video-onam-leaf-snake-boat-g44208',
      'poster-local1000-kerala-onam-sadya-g20854',
    ])
    expect(idsFor('yalda')).toEqual(['invitation-local1000-yalda-night-pomegranate-g20954'])
  })

  it('the catalogue build writes the style and picture counts Home names', () => {
    expect(json('./counts.json')).toEqual({
      styles: (json('../styles/styles.json') as unknown[]).length,
      // the image library's pictures (picture-library.test.ts checks it against library.json)
      pictures: expect.any(Number),
    })
  })

  it('category files cover every template without duplicate metadata', () => {
    const summary = summaryEntries()
    const ids: string[] = []
    for (const category of new Set(summary.map((m) => m.category))) {
      const metas = json(`./catalog/${category}.json`) as { id: string; category: string }[]
      const search = json(`./search/${category}.json`)
      expect(metas.every((m) => m.category === category)).toBe(true)
      expect(Object.keys(search.extras).sort()).toEqual(metas.map((m) => m.id).sort())
      expect(Object.keys(search)).toEqual(['extras', 'styleWords'])
      ids.push(...metas.map((m) => m.id))
    }
    // numbered shards collectively keep every language's concepts
    for (const [lang, count] of Object.entries(
      json('./lexicon-shards.json') as Record<string, number>,
    )) {
      const concepts = new Set<string>()
      for (let n = 0; n < count; n++)
        Object.keys(json(`./search/lexicon.${lang}.${n}.json`)).forEach((c) => concepts.add(c))
      // English concepts are the keys; its shard holds only style and look search terms
      expect(concepts.size, lang).toBeGreaterThan(lang === 'en' ? 0 : 1000)
    }
    expect(ids.sort()).toEqual(summary.map((m) => m.id).sort())
    // names files: a reader language of a category, naming only its templates
    for (const file of readdirSync(new URL('./catalog/', import.meta.url))) {
      const match = file.match(/^([a-z-]+)\.([a-zA-Z-]+)\.json$/)
      if (!match) continue
      const [, category, lang] = match
      expect(CATALOGUE_NAME_LANGS, file).toContain(lang)
      const own = new Set(summary.filter((m) => m.category === category).map((m) => m.id))
      expect(
        Object.keys(json(`./catalog/${file}`)).every((id) => own.has(id)),
        file,
      ).toBe(true)
    }
    expect(new Set(ids).size).toBe(ids.length)
    for (const m of summary)
      expect(
        Object.keys(m)
          .filter((key) => !['tr', 'occasions', 'importance'].includes(key))
          .sort(),
      ).toEqual(['category', 'id'])
  })

  // docs/spec/template-semantics.md, Importance and the library's order
  it('the catalogue carries importance and occasions into the summary', () => {
    type Entry = { id: string; category: string; occasions?: string[]; importance?: number }
    const summary = summaryEntries()
    const metas = new Map<string, Entry>()
    for (const category of new Set(summary.map((m) => m.category)))
      for (const m of json(`./catalog/${category}.json`) as Entry[]) metas.set(m.id, m)
    for (const m of summary) {
      const meta = metas.get(m.id)!
      expect(m.occasions, m.id).toEqual(meta.occasions)
      expect(m.importance, m.id).toEqual(meta.importance)
    }
    // the templates that list occasions are in the summary with them
    expect(summary.filter((m) => m.occasions?.length).length).toBeGreaterThan(400)
  })

  // docs/spec/template-semantics.md, Creation time
  it('the catalogue lists templates newest first, ties by file name', () => {
    const dir = new URL('../templates/', import.meta.url)
    const created = new Map(
      readdirSync(dir)
        .filter((f) => f.endsWith('.json'))
        .map((f) => {
          // the time is right after the id, near the top of the file: read only the head
          // (the templates hold about 1.5 GB)
          const fd = openSync(new URL(f, dir), 'r')
          const buf = Buffer.alloc(4096)
          const head = buf.toString('utf8', 0, readSync(fd, buf, 0, 4096, 0))
          closeSync(fd)
          return [f.replace(/\.json$/, ''), /"created":\s*"([^"]+)"/.exec(head)?.[1] ?? '']
        }),
    )
    const expected = [...created.keys()].sort((a, b) =>
      created.get(a)! !== created.get(b)!
        ? created.get(a)! < created.get(b)!
          ? 1
          : -1
        : a < b
          ? -1
          : 1,
    )
    const summary = summaryEntries().map((m) => m.id)
    expect(summary).toEqual(expected)
    // each category file keeps the same order
    for (const category of new Set(summaryEntries().map((m) => m.category))) {
      const ids = (json(`./catalog/${category}.json`) as { id: string }[]).map((m) => m.id)
      const rank = new Map(summary.map((id, i) => [id, i]))
      expect(ids, category).toEqual([...ids].sort((a, b) => rank.get(a)! - rank.get(b)!))
    }
  })

  it('the catalogue metadata carries no creation time', () => {
    const files = ['./index.json', './shelf.json']
    for (const file of readdirSync(new URL('./catalog/', import.meta.url)))
      files.push(`./catalog/${file}`)
    for (const file of files) expect(read(file).toString(), file).not.toMatch(/"created"/)
  })

  it("Home's pools pick by file name, not by creation time", () => {
    // the rotation test below compares the pools with the catalogue in file-name order
    const ids = shelfCards().map((m) => m.id)
    expect(ids).toEqual([...ids].sort())
  })

  it("search data does not repeat a template's own tags", () => {
    const summary = summaryEntries()
    for (const category of new Set(summary.map((m) => m.category))) {
      const metas = json(`./catalog/${category}.json`) as { id: string; tags: string[] }[]
      const extras = json(`./search/${category}.json`).extras as Record<string, { t?: string[] }>
      for (const m of metas) {
        const own = new Set(m.tags.map((tag) => tag.toLowerCase()))
        expect(
          (extras[m.id].t ?? []).filter((tag) => own.has(tag.toLowerCase())),
          m.id,
        ).toEqual([])
      }
    }
  })

  // 351 files at quality 11 take about 480 s of one core (2026-12-07), so four pool threads need
  // more than 180 s on a loaded machine; the sizes keep their budgets
  it('catalogue payloads stay within their Brotli budgets', { timeout: 600_000 }, async () => {
    // docs/spec/quality.md (Budgets): per category, each file alone, no ceiling over all;
    // compressed on the thread pool, several files at once, as check-web-build does
    const bytes = async (file: string) => {
      const data = read(file)
      const out = await brotli(data, {
        params: {
          [constants.BROTLI_PARAM_QUALITY]: 11,
          [constants.BROTLI_PARAM_SIZE_HINT]: data.length,
        },
      })
      return out.length
    }
    const [index, shelf] = await Promise.all([bytes('./index.json'), bytes('./shelf.json')])
    expect(index + shelf).toBeLessThan(CATALOGUE_BUDGETS.summary)
    const files = ['catalog', 'search'].flatMap((folder) =>
      readdirSync(new URL(`./${folder}/`, import.meta.url)).map((file) => `${folder}/${file}`),
    )
    const sizes = await Promise.all(files.map((path) => bytes(`./${path}`)))
    files.forEach((path, i) => {
      const budget = categoryFileBudget(path)
      expect(budget, path).toBeDefined()
      expect(sizes[i], path).toBeLessThan(budget!)
    })
  })

  it('each kind of category file has its own budget', () => {
    expect(categoryFileBudget('catalog/presentation.json')).toBe(500 * 1024)
    expect(categoryFileBudget('catalog/presentation.zh-TW.json')).toBe(500 * 1024)
    expect(categoryFileBudget('search/presentation.json')).toBe(1024 * 1024)
    expect(categoryFileBudget('search/presentation.idx')).toBe(1024 * 1024)
    expect(categoryFileBudget('search/presentation.cjk')).toBe(1024 * 1024)
    expect(categoryFileBudget('search/lexicon.zh-TW.0.json')).toBe(128 * 1024)
    expect(categoryFileBudget('search/lexicon.th.12.json')).toBe(128 * 1024)
    expect(categoryFileBudget('search/looks.en.json')).toBe(128 * 1024)
    expect(categoryFileBudget('search/uses.zh-TW.json')).toBe(128 * 1024)
    expect(categoryFileBudget('library/photo.json')).toBeUndefined()
  })
})

it(
  'growing lexicons split into numbered shards below the unchanged budget',
  { timeout: 60_000 },
  async () => {
    const source = Object.fromEntries(
      Array.from({ length: 5000 }, (_, i) => [
        `concept-${i}`,
        [0, 1, 2].map((n) => createHash('sha256').update(`${i}:${n}`).digest('hex')),
      ]),
    )
    const shards = splitLexicon(source)
    expect(shards.length).toBeGreaterThan(1)
    const merged: Record<string, string[]> = {}
    for (const shard of shards) {
      const bytes = await brotli(Buffer.from(JSON.stringify(shard)), {
        params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
      })
      expect(bytes.length).toBeLessThan(128 * 1024)
      for (const [concept, terms] of Object.entries(shard)) (merged[concept] ??= []).push(...terms)
    }
    for (const concept of Object.keys(source))
      expect(merged[concept].sort(), concept).toEqual(source[concept].sort())
    expect(splitLexicon({ harbour: ['puerto'] })).toEqual([{ harbour: ['puerto'] }])
  },
)

type Meta = {
  id: string
  name: string
  category: string
  i18n?: Record<string, { name?: string }>
} & Record<string, unknown>

/** The full catalogue of the strip's categories, its names files merged into `i18n`. */
function fullCatalogue(): Meta[] {
  return SHELF_CATEGORIES.flatMap((category) => {
    const metas = json(`./catalog/${category}.json`) as Meta[]
    for (const lang of CATALOGUE_NAME_LANGS) {
      const file = new URL(`./catalog/${category}.${lang}.json`, import.meta.url)
      const names = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as object) : {}
      for (const meta of metas) {
        const name = (names as Record<string, string>)[meta.id]
        if (name) meta.i18n = { ...meta.i18n, [lang]: { name } }
      }
    }
    return metas
  }).sort((a, b) => (a.id < b.id ? -1 : 1))
}

it(
  'Home shelf candidates give every UI language the rotation of the full catalogue',
  { timeout: 120_000 },
  async () => {
    const { pickOnePerCategory } = await import('../../artboard/src/gallery/shelves')
    const candidates = shelfCards() as Meta[]
    const all = fullCatalogue()
    const curated = Object.values(json('./featured.json') as Record<string, string[]>).flat()
    const shown = (list: Meta[], locale: string, date: Date) =>
      pickOnePerCategory(list as never, {
        categories: SHELF_CATEGORIES,
        locale,
        curated,
        pool: SHELF_POOL,
        date,
      }).map((meta) => `${meta.id} ${meta.i18n?.[locale]?.name ?? meta.name}`)
    expect(SHELF_LANGS).toHaveLength(21)
    for (const locale of SHELF_LANGS)
      // one whole cycle of the rotation
      for (let day = 0; day < SHELF_POOL; day++) {
        const date = new Date(2026, 9, 19 + day, 12)
        const picks = shown(candidates, locale, date)
        expect(picks, `${locale} ${day}`).toEqual(shown(all, locale, date))
        expect(picks).toHaveLength(SHELF_CATEGORIES.length)
      }
  },
)

it('catalogue rebuilds read back the names files, so the shelf keeps its names', () => {
  // build-lexicon.mjs rewrites shelf.json from the catalogue alone: without the names
  // files its cards lose their zh-TW, es, ja and ko names
  const root = fileURLToPath(new URL('..', import.meta.url))
  const names = readNames(root)
  expect(Object.keys(names).sort()).toEqual([...CATALOGUE_NAME_LANGS].sort())
  for (const lang of CATALOGUE_NAME_LANGS)
    for (const category of SHELF_CATEGORIES) {
      const file = new URL(`./catalog/${category}.${lang}.json`, import.meta.url)
      if (!existsSync(file)) continue
      for (const [id, name] of Object.entries(JSON.parse(readFileSync(file, 'utf8'))))
        expect(names[lang]![id], `${lang} ${id}`).toBe(name)
    }
})

it('Home shelf candidates carry only what a card needs', () => {
  const candidates = shelfCards() as Meta[]
  const allowed = [
    'id',
    'name',
    'category',
    'width',
    'height',
    'palette',
    'author',
    'lang',
    'pageCount',
    'scroll',
    'photos',
    'images',
    'tr',
    'i18n',
  ]
  // a pool for each strip category and language, shared where languages agree
  expect(candidates.length).toBeGreaterThan(SHELF_CATEGORIES.length * SHELF_POOL)
  expect(candidates.length).toBeLessThan(SHELF_CATEGORIES.length * SHELF_POOL * SHELF_LANGS.length)
  for (const meta of candidates) {
    expect(
      Object.keys(meta).filter((key) => !allowed.includes(key)),
      meta.id,
    ).toEqual([])
    expect((meta.palette as string[]).length).toBeLessThanOrEqual(2)
    for (const entry of Object.values(meta.i18n ?? {})) expect(Object.keys(entry)).toEqual(['name'])
  }
})

it("the catalogue carries uses and the gallery's use names per language", () => {
  const catalogue = readdirSync(new URL('./catalog/', import.meta.url))
    .filter((file) => /^[a-z-]+\.json$/.test(file))
    .flatMap((file) => JSON.parse(read(`./catalog/${file}`).toString()) as { uses?: string[] }[])
  const names = (lang: string) =>
    JSON.parse(read(`./search/uses.${lang}.json`).toString()) as {
      groups: Record<string, string>
      uses: Record<string, [string, string]>
    }
  const en = names('en')
  // most templates have a use; every id the catalogue lists has a name and a group
  expect(catalogue.filter((m) => m.uses?.length).length / catalogue.length).toBeGreaterThan(0.9)
  for (const m of catalogue)
    for (const id of m.uses ?? []) {
      expect(en.uses[id], id).toBeDefined()
      expect(en.groups[en.uses[id]![1]], id).toBeDefined()
    }
  expect(Object.keys(en.groups)).toHaveLength(15)
  // every interface language has its names, Traditional Chinese generated
  for (const lang of ['zh', 'zh-TW', 'fr', 'ja', 'ar', 'he', 'hi', 'ms']) {
    const table = names(lang)
    expect(Object.keys(table.uses), lang).toEqual(Object.keys(en.uses))
    expect(Object.keys(table.groups), lang).toEqual(Object.keys(en.groups))
  }
  expect(names('zh-TW').groups['real-estate-architecture']).toBe('地產與建築')
})

// owner decision, 2026-11-14 (docs/spec/video.md, 1): every video template is a real video
it('every video template has motion', () => {
  const still: string[] = []
  const moves = (els: { animation?: unknown; animations?: unknown[]; children?: unknown[] }[]) =>
    els.some(
      (el): boolean =>
        !!el.animation ||
        !!el.animations?.length ||
        moves((el.children ?? []) as Parameters<typeof moves>[0]),
    )
  for (const category of ['video', 'mobile-video', 'social-story']) {
    for (const { id } of json(`./catalog/${category}.json`) as { id: string }[]) {
      const t = json(`../templates/${id}.json`) as { pages: { elements: [] }[] }
      if (!t.pages.some((p) => moves(p.elements))) still.push(id)
    }
  }
  expect(still).toEqual([])
})
