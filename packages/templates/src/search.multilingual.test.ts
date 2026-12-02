// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
// Modified by GladOffice.
import { readFileSync, readdirSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import type { TemplateMeta } from '@gladoffice/artboard/model'
import { buildSearchIndexFiles } from '../scripts/search-index.mjs'
import { TEST_INDEX, TEST_SEARCH } from './test-catalog'
import { describe, expect, it } from 'vitest'
import {
  arrivingTemplateSearch,
  buildTemplateSearch,
  indexTokens,
  lazyTemplateSearch,
  type SearchResources,
} from '@gladoffice/artboard/search/templateSearch'
import { templateNamesFirst } from '@gladoffice/artboard/search/names-first'
import { CATEGORY_SYNONYMS } from './category-synonyms'
import { readAliases, readStyleNames } from '../scripts/style-names.mjs'
import { readOccasionNames } from '../scripts/occasion-names.mjs'
import { readUseNames } from '../scripts/use-names.mjs'

const index = TEST_INDEX
const engine = buildTemplateSearch(index, { ...TEST_SEARCH, categoryTerms: CATEGORY_SYNONYMS })
const byId = new Map(index.map((m) => [m.id, m]))
const top = (q: string, n = 20) =>
  engine
    .search(q)
    .slice(0, n)
    .map((id) => byId.get(id)!)
const tagged = (q: string, tag: string) =>
  expect(
    top(q).some((m) => m.tags.map((t) => t.toLowerCase()).includes(tag)),
    `${q} → ${tag}`,
  ).toBe(true)
const mostlyCategory = (q: string, cat: string) =>
  expect(
    top(q, 10).filter((m) => m.category === cat).length,
    `${q} → ${cat}`,
  ).toBeGreaterThanOrEqual(7)

describe('search in any language (real catalog)', () => {
  // docs/spec/editors/design.md, Templates › Names first (owner report, 2026-11-27: the
  // template was buried among 362 results); searchCatalog applies `templateNamesFirst`
  const lantern = 'presentation-the-lantern-below-g35380'
  const namesFirst = templateNamesFirst(index)
  const named = (q: string, lang = 'en') => {
    const found = engine.search(q)
    const ids = namesFirst(found, q, lang)
    expect([...ids].sort(), q).toEqual([...found].sort())
    return ids
  }

  it('"The Lantern Below" lists its template first', () => {
    for (const q of ['The Lantern Below', 'the lantern below', 'Lantern Below', 'LANTERN  below'])
      expect(named(q)[0], q).toBe(lantern)
  })

  it('a name in another language comes first', () => {
    expect(named('La lanterne des profondeurs', 'fr')[0]).toBe(lantern)
    expect(named('地底的灯笼', 'zh')[0]).toBe(lantern)
  })

  it('a short query does not promote names that only contain it inside a word', () => {
    for (const q of ['cat', 'car', 'pet']) {
      const ids = named(q, q === 'pet' ? 'fr' : 'en')
      // whatever comes first has the query as a whole word of its English or French name
      const first = byId.get(ids[0]!)!
      const names = [first.name, first.i18n?.fr?.name ?? ''].map((n) =>
        n
          .toLowerCase()
          .normalize('NFKD')
          .replace(/[̀-ͯ]/g, '')
          .split(/[^\p{L}\p{N}]+/u),
      )
      expect(
        names.some((words) => words.includes(q)),
        `${q}: ${first.name}`,
      ).toBe(true)
    }
  })

  it('finds birthday designs in many languages', () => {
    for (const q of [
      'birthday',
      'cumpleaños',
      'anniversaire',
      '生日',
      '誕生日',
      '생일',
      'день рождения',
      'जन्मदिन',
      'วันเกิด',
      'doğum günü',
      'aniversário',
    ])
      tagged(q, 'birthday')
  })
  it('finds weddings', () => {
    for (const q of [
      'hochzeit',
      'boda',
      'matrimonio',
      '婚礼',
      '結婚式',
      '결혼식',
      'свадьба',
      'زفاف',
    ])
      tagged(q, 'wedding')
  })
  it('the search concept breakdancing finds the dancesport-and-breaking template', () => {
    for (const q of ['breakdancing', 'breaking', '霹雳舞'])
      expect(
        top(q).some((m) => m.id === 'website-vireluma-dance-trails-g34125'),
        q,
      ).toBe(true)
  })
  it("a template's subject is found from every UI language", () => {
    // one subject word per UI language (zh-TW typed in Traditional characters)
    for (const q of [
      'porcelain',
      '瓷器',
      '磁器',
      '도자기',
      'porcelaine',
      'porzellan',
      'porcelana',
      'เครื่องลายคราม',
      'porselen',
      'фарфор',
      'خزف',
      'porcellana',
      'porcelán',
      'porselein',
      'porselin',
      'פורצלן',
      'चीनी मिट्टी',
      'đồ sứ',
    ])
      tagged(q, 'porcelain')
    for (const q of ['sauna', 'サウナ', '사우나', 'сауна', 'ساونا', 'ซาวน่า', 'xông hơi', 'סאונה'])
      tagged(q, 'sauna')
    for (const q of ['倉庫', 'entrepôt', 'almacén', 'magazzino', 'sklad', 'gudang', 'nhà kho'])
      tagged(q, 'warehouse')
  })
  it('maps category words in any language', () => {
    for (const q of ['ppt', 'diapositivas', 'スライド', 'презентация', '幻灯片'])
      mostlyCategory(q, 'presentation')
    for (const q of ['currículum', 'lebenslauf', '履歴書', '이력서', '简历'])
      mostlyCategory(q, 'resume')
    for (const q of ['sitio web', 'ウェブサイト', '网站']) mostlyCategory(q, 'website')
  })
  it('keeps diacritic-insensitive results', () => {
    expect(engine.search('resume').slice(0, 10)).toEqual(engine.search('résumé').slice(0, 10))
  })
  it('indexes on-canvas text: a distinctive word from a design finds that design', () => {
    const data = TEST_SEARCH.extras as Record<string, { x?: string }>
    const sample = index.filter((_, i) => i % 170 === 0) // deterministic ~20
    let hits = 0
    for (const m of sample) {
      const word = (data[m.id].x ?? '')
        .split(/\s+/)
        .filter((w) => w.length >= 6)
        .sort((a, b) => b.length - a.length)[0]
      if (!word) continue
      if (engine.search(word).slice(0, 50).includes(m.id)) hits++
    }
    expect(hits).toBeGreaterThanOrEqual(15)
  })
  it('answers natural-language queries with a focused result set', () => {
    // function words are not required; with no exact match, results miss at most one word
    for (const [q, cat] of [
      ['flyer for a bakery', 'flyer'],
      ['resume for a teacher', 'resume'],
      ['poster for a concert', 'poster'],
    ] as const) {
      expect(engine.search(q).length, q).toBeLessThan(400)
      expect(
        top(q, 3).some((m) => m.category === cat),
        q,
      ).toBe(true)
    }
    tagged('flyer for a bakery', 'bakery')
    tagged('resume for a teacher', 'teacher')
  })
})

describe('the results missing one word (real catalog)', () => {
  it('keep the style word', () => {
    // no template is a watercolor wedding invitation: every result is still in watercolor
    const hits = top('蓝色水彩婚礼邀请', 50)
    expect(hits.length).toBeGreaterThan(0)
    for (const m of hits) expect(m.styles, m.id).toContain('watercolor')
  })
})

describe('the search index (real catalog)', () => {
  // docs/spec/editors.md, Templates: the radix tree compares a word's first character
  // with each child of a node in turn, so a wide node makes indexing slow
  it("no node of the catalogue's search index has more than 1,000 children", () => {
    const texts = index.flatMap((m) => [
      m.name,
      m.description ?? '',
      m.category.replace(/-/g, ' '),
      m.author ?? '',
      ...m.tags,
      ...Object.values(m.i18n ?? {}).flatMap((l) => [
        l.name ?? '',
        l.description ?? '',
        ...(l.tags ?? []),
      ]),
    ])
    for (const e of Object.values(TEST_SEARCH.extras!))
      texts.push(...(e.d ?? []), ...(e.t ?? []), e.x ?? '', ...(e.f ?? []), ...(e.s ?? []))
    const terms = new Set(texts.flatMap((text) => indexTokens(text)))
    // a radix node has as many children as the characters that follow its prefix
    const next = new Map<string, Set<string>>()
    for (const term of terms)
      for (let i = 0; i < term.length; i++) {
        const prefix = term.slice(0, i)
        const chars = next.get(prefix) ?? new Set<string>()
        chars.add(term[i]!)
        next.set(prefix, chars)
      }
    let widest = 0
    for (const chars of next.values()) widest = Math.max(widest, chars.size)
    expect(terms.size).toBeGreaterThan(50_000)
    expect(widest).toBeLessThanOrEqual(1_000)
  })

  it(
    'a first search in any script answers like the full index',
    { timeout: 180_000 }, // indexes the whole catalogue three times; slow on a loaded machine
    async () => {
      const resources = { ...TEST_SEARCH, categoryTerms: CATEGORY_SYNONYMS }
      const queries = [
        '海报',
        '婚礼邀请',
        'ポスター',
        '結婚式',
        'resume',
        'poster',
        'invitación boda',
        'cumpleaños',
        // prefixes and typos read many words of the tree
        'pos',
        'resum',
        'weding invitaton',
        'день рожд',
      ]
      // the CJK words added to the index first, last, and between Latin queries
      for (const order of [
        queries,
        [...queries].reverse(),
        ['resume', '海报', 'poster', 'ポスター'],
      ]) {
        const lazy = lazyTemplateSearch(index, resources)
        for (const q of order) {
          await lazy.prepare(q)
          expect(lazy.search(q), q).toEqual(engine.search(q))
          expect(lazy.unknownWords(q), q).toEqual(engine.unknownWords(q))
        }
      }
    },
  )

  it(
    'staged a category at a time, in any order, the index answers like the full index',
    { timeout: 180_000 }, // indexes the whole catalogue; slow on a loaded machine
    async () => {
      // each category's own search file, the lexicon and category terms shared
      const categories = [...new Set(index.map((meta) => meta.category))]
      const files = buildSearchIndexFiles(fileURLToPath(new URL('.', import.meta.url)))
      const data = (category: string): SearchResources => {
        const metas: TemplateMeta[] = JSON.parse(
          readFileSync(new URL(`./catalog/${category}.json`, import.meta.url), 'utf8'),
        )
        return {
          staged: {
            fileIds: metas.map((m) => m.id),
            index: gunzipSync(files.get(category + '.idx')!),
            cjk: async () => gunzipSync(files.get(category + '.cjk')!),
          },
          lexicon: TEST_SEARCH.lexicon,
          categoryTerms: CATEGORY_SYNONYMS,
        }
      }
      const releases: (() => void)[] = []
      const lazy = arrivingTemplateSearch(
        index,
        categories.map((category) => ({
          category,
          resources: new Promise<SearchResources>((resolve) =>
            releases.push(() => resolve(data(category))),
          ),
        })),
      )
      const ready = lazy.prepare('resume')
      // the last category first, then every other one
      for (const at of [...releases.keys()].sort((a, b) => (b % 2) - (a % 2) || b - a)) {
        releases[at]!()
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
      await ready
      for (const q of ['resume', 'pos', 'weding invitaton', '海报', 'ポスター', '婚礼邀请']) {
        await lazy.prepare(q)
        expect(lazy.search(q), q).toEqual(engine.search(q))
        expect(lazy.unknownWords(q), q).toEqual(engine.unknownWords(q))
      }
    },
  )

  it(
    'the index without CJK words answers every other query like the full index',
    { timeout: 180_000 }, // compares every query over the whole catalogue; slow on a loaded machine
    async () => {
      const lazy = lazyTemplateSearch(index, { ...TEST_SEARCH, categoryTerms: CATEGORY_SYNONYMS })
      const cjk = /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/
      const words = [
        ...new Set(
          index.flatMap((m) => [
            ...m.tags,
            ...Object.values(m.i18n ?? {}).flatMap((l) => [l.name ?? '', ...(l.tags ?? [])]),
          ]),
        ),
      ].filter((w) => w && !cjk.test(w))
      // a deterministic sample: whole tags and names, two of them, prefixes and typos
      const queries = words
        .filter((_, i) => i % 1499 === 0)
        .flatMap((w, i) => [
          w,
          `${w} ${words[(i * 7919) % words.length]}`,
          w.slice(0, Math.ceil(w.length / 2)),
          w.length > 4 ? w.slice(0, 2) + w.slice(3) : `${w}s`,
        ])
      expect(queries.length).toBeGreaterThan(60)
      await lazy.prepare('poster')
      for (const q of queries) expect(lazy.search(q), q).toEqual(engine.search(q))
    },
  )
})

describe('styles and looks (real catalog)', () => {
  const lookNames = (lang: string): Record<string, string> =>
    JSON.parse(readFileSync(new URL(`./search/looks.${lang}.json`, import.meta.url), 'utf8'))
  const langs = readdirSync(new URL('./search/', import.meta.url))
    .map((file) => file.match(/^looks\.(.+)\.json$/)?.[1])
    .filter((lang): lang is string => !!lang)
  const styleNames = readStyleNames() as Record<string, Record<string, string[]>>
  // the styles and looks templates have most, by their number of templates
  const counts = new Map<string, number>()
  for (const m of index)
    for (const id of [...(m.styles ?? []), ...(m.looks ?? [])])
      counts.set(id, (counts.get(id) ?? 0) + 1)
  const common = [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([id]) => id)
  const looks = new Set(index.flatMap((m) => m.looks ?? []))
  const nameOf = (lang: string, id: string) =>
    looks.has(id) ? lookNames(lang)[id] : styleNames[lang]?.[id]?.[0]

  it('the Looks filter has names in every language the search lexicon covers', () => {
    expect(langs).toEqual(expect.arrayContaining(['en', 'zh', 'zh-TW']))
    for (const lang of langs)
      for (const id of common.filter((id) => looks.has(id)))
        expect(lookNames(lang)[id], `${lang} ${id}`).toBeTruthy()
  })

  it('满版 (full bleed) finds templates with the full-bleed look, whatever the top five are', () => {
    for (const q of ['满版', '滿版', 'full bleed'])
      expect(
        top(q).filter((m) => m.looks?.includes('full-bleed')).length,
        q,
      ).toBeGreaterThanOrEqual(15)
  })

  it('English and Chinese search terms beyond the names find the style or look', () => {
    // owner decision, 2026-10-28: terms of a reference sheet of web-design styles
    expect(styleNames.en!['web1']![0]).toBe('Early web')
    for (const [q, id] of [
      ['retro web', 'web1'],
      ['early internet', 'web1'],
      ['复古互联网', 'web1'],
      ['bento layout', 'bento-grid'],
      ['便当盒布局', 'bento-grid'],
      ['magazine style', 'editorial-layout'],
      ['杂志编辑风', 'editorial-layout'],
      ['dark tech', 'dark-ground'],
      ['黑色科技', 'dark-ground'],
      ['手绘插画风', 'naive-doodle'],
      ['像素游戏风', 'pixel'],
    ] as const)
      expect(
        top(q).some((m) => m.looks?.includes(id) || m.styles?.includes(id)),
        `${q} → ${id}`,
      ).toBe(true)
  })

  it("a style's alias finds templates with the style", () => {
    // owner decision, 2026-11-09: a style's earlier ids are English terms of it
    const aliases = readAliases() as Record<string, string>
    let checked = 0
    for (const [alias, id] of Object.entries(aliases)) {
      if ((counts.get(id) ?? 0) < 5 || checked >= 5) continue
      const q = alias.replace(/-/g, ' ')
      expect(
        top(q, 40).some((m) => [...(m.styles ?? []), ...(m.looks ?? [])].includes(id)),
        `${q} → ${id}`,
      ).toBe(true)
      checked++
    }
    expect(checked).toBe(5)
  })

  it('the search terms of the look hand-drawn find its templates', () => {
    // parked terms moved in once the look landed (2026-10-30)
    for (const q of ['手绘插画风', 'handgezeichnete Illustration', '手描きイラスト', 'vẽ tay'])
      expect(
        engine.search(q).some((id) => byId.get(id)!.looks?.includes('hand-drawn')),
        q,
      ).toBe(true)
  })

  it(
    "a look's or a style's name in any language finds templates with it",
    { timeout: 60_000 },
    () => {
      for (const lang of langs)
        for (const id of common) {
          const q = nameOf(lang, id)!
          expect(q, `${lang} ${id}`).toBeTruthy()
          expect(
            top(q).some((m) => m.looks?.includes(id) || m.styles?.includes(id)),
            `${lang}: ${q} → ${id}`,
          ).toBe(true)
        }
    },
  )
})

describe('occasions (real catalog)', () => {
  const names = readOccasionNames() as Record<string, Record<string, string[]>>
  const withOccasion = (q: string, id: string) =>
    expect(
      top(q).some((m) => m.occasions?.includes(id)),
      `${q} → ${id}`,
    ).toBe(true)

  // one search per tagged occasion and language: the time grows with every occasion templates
  // use. An occasion's languages are searched one after another: every name stands for the
  // same English words, whose typo matches the engine then looks up once
  it(
    "an occasion's name in any language and its date find its templates",
    { timeout: 180_000 },
    () => {
      const tagged = [...new Set(index.flatMap((m) => m.occasions ?? []))]
      expect(tagged).toEqual(expect.arrayContaining(['halloween', 'mid-autumn-festival']))
      for (const id of tagged)
        for (const lang of Object.keys(names)) {
          const q = names[lang]![id]?.[0]
          if (q) withOccasion(q, id)
        }
      // a fixed date as people type it
      for (const q of [
        '10-31',
        '10/31',
        'oct 31',
        'October 31',
        '31 octobre',
        '31.10.',
        '10月31日',
        '10월 31일',
      ])
        withOccasion(q, 'halloween')
      for (const q of ['07-07', 'july 7', '7 juillet', '7月7日'])
        withOccasion(q, 'world-chocolate-day')
      // an English search term beyond the name
      withOccasion('moon festival', 'mid-autumn-festival')
    },
  )
})

describe('uses (real catalog)', () => {
  const names = readUseNames() as Record<string, Record<string, string[]>>
  // the use cases templates have most, by their number of templates
  const counts = new Map<string, number>()
  for (const m of index) for (const id of m.uses ?? []) counts.set(id, (counts.get(id) ?? 0) + 1)
  const common = [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([id]) => id)
  // and a use case of the sports group (owner, 2026-11-02)
  common.push('sports-club')

  it("a use case's name in any language finds its templates", { timeout: 120_000 }, () => {
    for (const lang of Object.keys(names))
      for (const id of common) {
        const q = names[lang]![id]![0]!
        expect(
          top(q, 40).some((m) => m.uses?.includes(id)),
          `${lang}: ${q} → ${id}`,
        ).toBe(true)
      }
  })
})

describe('synonym groups (real catalog)', () => {
  // owner decision, 2026-11-10: a word of a group finds what the others find, in any language
  const haystack = (m: (typeof index)[number]) =>
    JSON.stringify([
      m,
      TEST_SEARCH.extras![m.id],
      (m.styles ?? []).map((id) => TEST_SEARCH.styleWords![id]),
    ]).toLowerCase()
  const hasTag = (m: (typeof index)[number], tag: string) =>
    m.tags.some((t) => t.toLowerCase() === tag)
  /** the templates tagged `tag` whose data has none of `words` */
  const sayingOnly = (tag: string, words: RegExp) =>
    index.filter((m) => hasTag(m, tag) && !words.test(haystack(m)))

  it('a synonym of a word finds the templates that say only the other word', () => {
    const funny = sayingOnly('funny', /humou?r|hilarious|amusing|comedic|meme|laugh/)
    expect(funny.length).toBeGreaterThan(0)
    const found = (q: string) => new Set(engine.search(q))
    // English "humor" did not reach "funny"; the Chinese for humor was a word for humor only
    for (const q of ['humor', 'humour', 'hilarious', 'amusing', '幽默', '诙谐', '搞笑', '幽默'])
      expect(found(q).has(funny[0]!.id), q).toBe(true)
    // and "funny" finds the templates tagged "humorous"
    const humorous = sayingOnly('humorous', /funny/)
    expect(humorous.length).toBeGreaterThan(0)
    expect(found('funny').has(humorous[0]!.id)).toBe(true)
    // another group: "adorable" is a word for cute
    const cute = sayingOnly('cute', /adorable|lovable|kawaii|cutesy/)
    expect(cute.length).toBeGreaterThan(0)
    for (const q of ['adorable', 'lovable', '萌系', '软萌'])
      expect(found(q).has(cute[0]!.id), q).toBe(true)
  })

  it('the words of a concept match as written, and "adult" is no word for "mature"', () => {
    // one edit from "mature", the concept "sophisticated" stands for, is "nature"
    const nature = sayingOnly('nature', /matur|adult|sophisticated|grown-up|worldly/)
    expect(nature.length).toBeGreaterThan(0)
    for (const q of ['sophisticated', 'worldly', 'adult'])
      expect(engine.search(q), q).not.toContain(nature[0]!.id)
    // the real synonyms of "mature" still find templates that say it
    const mature = index.filter(
      (m) => /\bmature\b/.test(haystack(m)) && !/sophisticated|worldly/.test(haystack(m)),
    )
    expect(mature.length).toBeGreaterThan(0)
    for (const q of ['sophisticated', 'worldly'])
      expect(engine.search(q), q).toContain(mature[0]!.id)
  })
})
