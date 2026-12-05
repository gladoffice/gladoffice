// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import type { TemplateLibrary } from '../components/config'
import type { TemplateMeta } from '../types'
import {
  catalogCategories,
  categoryScope,
  categoryTree,
  getCatalogSearch,
  lexiconLoader,
  loadCatalog,
  searchCatalog,
} from './catalogSearch'
import { fetchNamesFor } from '../i18n/template-names'
import { Stager, toIndexed } from '../search/stage'
import { encodeStaged, idsFingerprint } from '../search/staged-file.mjs'
import { lexiconBucket } from '../search/lexicon-shards.mjs'
const meta: TemplateMeta = {
  id: 'a',
  name: 'Clean resume',
  category: 'resume',
  tags: [],
  width: 1,
  height: 1,
  palette: [],
}

it('orders catalogue categories by count and keeps ties in their previous order', () => {
  const index = ['poster', 'resume', 'flyer', 'poster', 'flyer'].map((category, i) => ({
    id: String(i),
    category,
  }))
  const categories = ['resume', 'flyer', 'poster']
  expect(catalogCategories({ index, categories })).toEqual(['flyer', 'poster', 'resume'])
  expect(categories).toEqual(['resume', 'flyer', 'poster'])
  expect(catalogCategories({ index })).toEqual(['poster', 'flyer', 'resume'])
  // New catalogue entries change the order without changing the category definitions.
  index.push({ id: '5', category: 'resume' }, { id: '6', category: 'resume' })
  expect(catalogCategories({ index, categories })).toEqual(['resume', 'flyer', 'poster'])
})

it('leaves out a category without templates, so All never loads its missing catalogue', async () => {
  // a category defined before any template is in it (template-semantics.md, Static designs
  // from video templates: Vertical Post) has no catalogue file
  const index = [{ id: 'a', category: 'poster' }]
  const categories = ['poster', 'vertical-post']
  expect(catalogCategories({ index, categories })).toEqual(['poster'])
  const loadCategory = vi.fn(async (category: string) => {
    if (category !== 'poster') throw new Error(`catalog/${category}.json: not found`)
    return [{ ...meta, category: 'poster' }]
  })
  const metas = await loadCatalog({ index, categories, loadCategory } as never)
  expect(metas.map((m) => m.id)).toEqual(['a'])
  expect(loadCategory).toHaveBeenCalledTimes(1)
})

// docs/spec/shell.md, Category groups
const grouped = {
  index: ['poster', 'website', 'poster', 'presentation', 'logo', 'mobile-app', 'resume'].map(
    (category, i) => ({ id: String(i), category }),
  ),
  categoryGroups: [
    { id: 'presentation', categories: ['presentation'], icon: '<svg></svg>' },
    { id: 'website-app', name: () => 'Website & App', categories: ['website', 'mobile-app'] },
    { id: 'videos', name: () => 'Video', categories: ['video', 'mobile-video'] },
    { id: 'designs', name: () => 'Design', categories: ['poster', 'resume'] },
  ],
}

it('groups categories under their editors, leaves out empty groups and appends ungrouped categories', () => {
  expect(categoryTree(grouped).map(({ id, children, icon }) => ({ id, children, icon }))).toEqual([
    // a group of its own category is that category, with its icon
    { id: 'presentation', children: undefined, icon: '<svg></svg>' },
    { id: 'website-app', children: ['website', 'mobile-app'], icon: undefined },
    // no video category in the catalogue: no Video entry
    { id: 'designs', children: ['poster', 'resume'], icon: undefined },
    { id: 'logo', children: undefined, icon: undefined },
  ])
  // without groups: the flat list by count
  expect(categoryTree({ index: grouped.index }).map(({ id }) => id)).toEqual(
    catalogCategories({ index: grouped.index }),
  )
})

it("a group's scope is its categories in the catalogue", () => {
  expect(categoryScope(grouped, 'website-app')).toEqual(['website', 'mobile-app'])
  expect(categoryScope(grouped, 'presentation')).toEqual(['presentation'])
  expect(categoryScope(grouped, 'poster')).toEqual(['poster'])
})

describe('getCatalogSearch', () => {
  it('reports failed search data and retries next time', async () => {
    const loadSearchResources = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({})
    const library: TemplateLibrary = {
      index: [meta],
      loadCategory: async () => [meta],
      load: vi.fn(),
      loadSearchResources,
    }
    await expect(getCatalogSearch(library)).rejects.toThrow('offline')
    expect((await getCatalogSearch(library)).search('resume')).toEqual(['a'])
    expect(loadSearchResources).toHaveBeenCalledTimes(2)
  })

  it('loads category metadata and search data only in the requested scope', async () => {
    const loadCategory = vi.fn(async (_category: string) => [meta])
    const loadSearchResources = vi.fn(async () => ({}))
    const library: TemplateLibrary = {
      index: [meta, { ...meta, id: 'b', category: 'poster' }],
      loadCategory,
      loadSearchResources,
      load: vi.fn(),
    }
    expect(await loadCatalog(library, ['resume'])).toEqual([meta])
    expect(loadSearchResources).not.toHaveBeenCalled()
    expect((await getCatalogSearch(library, ['resume'])).search('clean')).toEqual(['a'])
    expect(loadCategory.mock.calls.every(([category]) => category === 'resume')).toBe(true)
    expect(loadSearchResources).toHaveBeenCalledExactlyOnceWith('resume')
  })
})

describe('searchCatalog', () => {
  const shards: Record<string, Record<string, string[]>> = {
    de: { 'clean resume': ['lebenslauf'] },
    fr: { 'clean resume': ['cv épuré'] },
    ja: { 'clean resume': ['履歴書'] },
    zh: { 'clean resume': ['简历'] },
  }
  const libraryWith = () => {
    const loadLexicon = vi.fn(async (lang: string, _n: number) => shards[lang] ?? {})
    const library: TemplateLibrary = {
      index: [meta],
      loadCategory: async () => [meta],
      loadSearchResources: async () => ({}),
      load: vi.fn(),
      lexiconShards: { de: 1, fr: 1, ja: 1, ko: 1, zh: 1, 'zh-TW': 1 },
      loadLexicon,
    }
    return { library, loaded: () => loadLexicon.mock.calls.map(([lang]) => lang).sort() }
  }

  it("loads the UI language's shard, and none for English", async () => {
    const english = libraryWith()
    expect(await searchCatalog(english.library, 'resume', 'en')).toEqual(['a'])
    expect(english.loaded()).toEqual([])
    const german = libraryWith()
    expect(await searchCatalog(german.library, 'lebenslauf', 'de')).toEqual(['a'])
    expect(german.loaded()).toEqual(['de'])
  })

  it("the picker's lexicon loads the shards a template search would, each once", async () => {
    const { library, loaded } = libraryWith()
    const lexicon = lexiconLoader(library, () => 'de')!
    const tables = await lexicon('简历')
    expect(tables).toHaveLength(5)
    expect(tables).toEqual(expect.arrayContaining([shards.de, shards.zh, shards.ja]))
    expect(loaded()).toEqual(['de', 'ja', 'ko', 'zh', 'zh-TW'])
    expect(await lexicon('履歴書')).toEqual([])
    expect(lexiconLoader({ ...library, loadLexicon: undefined }, () => 'de')).toBeUndefined()
  })

  it("loads the shards of the query's writing system", async () => {
    const { library, loaded } = libraryWith()
    expect(await searchCatalog(library, '履歴書', 'en')).toEqual(['a'])
    expect(loaded()).toEqual(['ja', 'ko', 'zh', 'zh-TW'])
    // once per engine
    await searchCatalog(library, '简历', 'en')
    expect(loaded()).toEqual(['ja', 'ko', 'zh', 'zh-TW'])
  })

  it('fetches the lexicon shards while the index builds', async () => {
    let release!: () => void
    const searchData = new Promise<object>((resolve) => (release = () => resolve({})))
    const { library, loaded } = libraryWith()
    library.loadSearchResources = () => searchData
    const results = searchCatalog(library, 'lebenslauf 履歴書', 'de')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(loaded()).toEqual(['de', 'ja', 'ko', 'zh', 'zh-TW'])
    release()
    expect(await results).toEqual(['a'])
  })

  it('a Latin word that matches nothing loads the Latin-script shards', async () => {
    const { library, loaded } = libraryWith()
    expect(await searchCatalog(library, 'lebenslauf', 'en')).toEqual(['a'])
    expect(loaded()).toEqual(['de', 'fr'])
  })

  it('a Latin query loads the English shard of style and look terms', async () => {
    const { library, loaded } = libraryWith()
    library.lexiconShards = { ...library.lexiconShards, en: 1 }
    shards.en = { 'clean resume': ['tidy cv'] }
    try {
      expect(await searchCatalog(library, 'tidy cv', 'de')).toEqual(['a'])
      expect(loaded()).toContain('en')
      const cjk = libraryWith()
      cjk.library.lexiconShards = { ...cjk.library.lexiconShards, en: 1 }
      await searchCatalog(cjk.library, '履歴書', 'de')
      expect(cjk.loaded()).not.toContain('en')
    } finally {
      delete shards.en
    }
  })

  // docs/spec/shell.md, Home › Templates › Search by id
  const battery = 'video-how-a-battery-stores-energy-g35211'
  const idLibrary = () => {
    const loadSearchResources = vi.fn(async () => ({}))
    const library: TemplateLibrary = {
      index: [
        meta,
        { id: 'video-battery-basics-g1', category: 'video' },
        { id: battery, category: 'video' },
        { id: 'poster-spring-sale-g35211', category: 'poster' },
      ],
      loadCategory: async (category) =>
        category === 'resume'
          ? [meta]
          : category === 'video'
            ? [
                { ...meta, id: 'video-battery-basics-g1', name: 'Battery basics', category },
                { ...meta, id: battery, name: 'How a battery stores energy', category },
              ]
            : [{ ...meta, id: 'poster-spring-sale-g35211', name: 'Spring sale', category }],
      load: vi.fn(),
      loadSearchResources,
    }
    return { library, loadSearchResources }
  }

  it('searching a template id shows that template first', async () => {
    const { library, loadSearchResources } = idLibrary()
    for (const query of [battery, `  ${battery.toUpperCase()} `])
      expect(await searchCatalog(library, query, 'de'), query).toEqual([battery])
    expect(await searchCatalog(library, battery, 'ja', ['video'])).toEqual([battery])
    // an id is looked up in the catalogue's index, without the word search's data
    expect(loadSearchResources).not.toHaveBeenCalled()
    // outside the scope it finds nothing
    expect(await searchCatalog(library, battery, 'en', ['resume'])).toEqual([])
  })

  it('searching its g-number finds it', async () => {
    const { library } = idLibrary()
    expect(await searchCatalog(library, 'g35211', 'en', ['video'])).toEqual([battery])
    expect(await searchCatalog(library, 'G35211', 'en')).toEqual([
      battery,
      'poster-spring-sale-g35211',
    ])
    expect(await searchCatalog(library, 'battery-stores-energy-g35211', 'en', ['video'])).toEqual([
      battery,
    ])
    // a g-number among words comes first, before the words' own results
    expect((await searchCatalog(library, 'basics g35211', 'en', ['video']))[0]).toBe(battery)
    // a number is the whole number: g3521 is another template
    expect(await searchCatalog(library, 'g3521', 'en', ['video'])).toEqual([])
  })

  it('a pasted template link finds its template', async () => {
    const { library } = idLibrary()
    expect(
      await searchCatalog(library, `https://gladoffice.com/app/#/templates/${battery}`, 'en'),
    ).toEqual([battery])
  })

  it('numbered shards preserve phrase, diacritic and unspaced CJK search', async () => {
    const count = 64
    const tables: Record<string, string[]>[] = Array.from({ length: count }, () => ({}))
    const terms = ['café épuré', '履歴書', '简历', 'geburtstagsfeier']
    for (const term of terms) (tables[lexiconBucket(term, count)]['clean resume'] ??= []).push(term)
    const loadLexicon = vi.fn(async (_lang: string, n: number) => tables[n])
    const library: TemplateLibrary = {
      index: [meta],
      loadCategory: async () => [meta],
      load: vi.fn(),
      lexiconShards: { de: count },
      loadLexicon,
    }
    for (const query of ['CAFE EPURE', '履歴書简历', 'geburtstagsfeier', 'café épuré'])
      expect(await searchCatalog(library, query, 'de'), query).toEqual(['a'])
    const loaded = loadLexicon.mock.calls.map(([, n]) => n)
    expect(new Set(loaded).size).toBe(loaded.length)
    expect(loaded.length).toBeLessThan(count)
    for (const term of terms) expect(loaded).toContain(lexiconBucket(term, count))
  })
})

// docs/spec/editors/design.md, Templates › Names first
describe('names first', () => {
  const rows: TemplateMeta[] = (
    [
      ['deck', 'Lantern Festival Below Deck', ['lantern', 'below', 'lantern', 'below']],
      ['sequel', 'The Lantern Below: Second Dive', ['story']],
      ['exact', 'The Lantern Below', ['story']],
      ['tags', 'Harbour Night', ['lantern', 'below', 'lantern']],
      ['one', 'Lantern Walk', ['lantern']],
      ['french', 'Harbour Story', ['lantern', 'below'], { fr: { name: 'La lanterne du port' } }],
    ] as const
  ).map(([id, name, tags, i18n]) => ({
    ...meta,
    id,
    name,
    category: 'presentation',
    tags: [...tags],
    ...(i18n ? { i18n } : {}),
  }))
  // with search data, as every real library has: its query expansion drops function words
  const libraryOf = (): TemplateLibrary => ({
    index: rows,
    loadCategory: async () => rows,
    loadSearchResources: async () => ({ categoryTerms: { presentation: ['slides'] } }),
    load: vi.fn(),
  })

  it('a template named by the query comes first, then names holding the phrase', async () => {
    const library = libraryOf()
    const ids = await searchCatalog(library, 'The Lantern  BELOW', 'en')
    expect(ids.slice(0, 2)).toEqual(['exact', 'sequel'])
    // then the names holding each query word as a whole word, before the tag matches
    expect(ids[2]).toBe('deck')
    expect(ids.indexOf('tags')).toBeGreaterThan(2)
  })

  it('a name matches without its function words required', async () => {
    const library = libraryOf()
    // "the" is no required word: the names holding both words come before a tag match
    const ids = await searchCatalog(library, 'lantern below', 'en')
    expect(new Set(ids.slice(0, 3))).toEqual(new Set(['exact', 'sequel', 'deck']))
    expect(ids.indexOf('tags')).toBeGreaterThan(2)
    expect((await searchCatalog(library, 'the lantern below deck', 'en'))[0]).toBe('deck')
    // a name in another language counts, its function words ("du") aside
    expect((await searchCatalog(library, 'lanterne port', 'fr'))[0]).toBe('french')
  })

  it('names first changes only the order', async () => {
    const library = libraryOf()
    const engine = await getCatalogSearch(library)
    for (const query of ['The Lantern Below', 'lantern', 'below deck', 'harbour', 'zzqx']) {
      const ids = await searchCatalog(library, query, 'en')
      expect([...ids].sort(), query).toEqual([...engine.search(query)].sort())
    }
  })

  // review of 2026-12-02: whole words only
  const short: TemplateMeta[] = (
    [
      ['catalogue', 'Catalogue Spring Sale', ['cat', 'car', 'pet', 'gato']],
      ['cartagena', 'Cartagena Card', ['cat', 'car', 'pet']],
      [
        'breakfast',
        'Breakfast Menu',
        ['cat', 'car', 'pet', 'gato'],
        { fr: { name: 'Petit-déjeuner' } },
      ],
      ['cat-day', 'International Cat Day', ['cat']],
      ['car-wash', 'Car Wash Flyer', ['car']],
      ['pet-shop', 'The Pet Shop', ['pet']],
    ] as const
  ).map(([id, name, tags, i18n]) => ({
    ...meta,
    id,
    name,
    category: 'poster',
    tags: [...tags],
    ...(i18n ? { i18n } : {}),
  }))
  const shortLibrary = (extra: Partial<TemplateLibrary> = {}): TemplateLibrary => ({
    index: short,
    loadCategory: async () => short,
    loadSearchResources: async () => ({ categoryTerms: { poster: ['affiche'] } }),
    load: vi.fn(),
    ...extra,
  })

  it('a short query does not promote names that only contain it inside a word', async () => {
    const library = shortLibrary()
    const engine = await getCatalogSearch(library)
    for (const [query, lang, named] of [
      ['cat', 'en', 'cat-day'],
      ['car', 'en', 'car-wash'],
      ['pet', 'fr', 'pet-shop'],
    ] as const) {
      const ids = await searchCatalog(library, query, lang)
      // the whole word comes first, every other template in the search's order
      expect(ids, query).toEqual([named, ...engine.search(query).filter((id) => id !== named)])
    }
  })

  it('a one-letter query keeps the engine order', async () => {
    const library = shortLibrary()
    const engine = await getCatalogSearch(library)
    for (const query of ['c', 'p', 'the', 'a'])
      expect(await searchCatalog(library, query, 'en'), query).toEqual(engine.search(query))
  })

  it('a name from the names files counts', async () => {
    // Spanish names live in the catalogue's names files, not in the metadata
    const library = shortLibrary({
      loadNames: async (_category: string, lang: string): Promise<Record<string, string>> =>
        lang === 'es' ? { breakfast: 'Desayuno con gato' } : {},
    })
    expect((await searchCatalog(library, 'gato', 'es'))[0]).toBe('breakfast')
    // in another language that name is not the template's
    expect((await searchCatalog(library, 'gato', 'fr'))[0]).toBe('catalogue')
  })

  // owner decision, 2026-12-02: the names files are not in the search index
  it("a name in the interface language's names file finds its template", async () => {
    const library = shortLibrary({
      loadNames: async (_category: string, lang: string): Promise<Record<string, string>> =>
        lang === 'es'
          ? { cartagena: 'Gato', breakfast: 'Desayuno con gato', 'pet-shop': 'Tienda de mascotas' }
          : {},
    })
    const engine = await getCatalogSearch(library)
    expect(engine.search('mascotas')).toEqual([])
    expect(await searchCatalog(library, 'mascotas', 'es')).toEqual(['pet-shop'])
    expect(await searchCatalog(library, 'tienda de mascotas', 'es')).toEqual(['pet-shop'])
    // added in its tier: the exact name first, then the names holding the word, then the rest
    expect(engine.search('gato')).not.toContain('cartagena')
    expect(await searchCatalog(library, 'gato', 'es')).toEqual([
      'cartagena',
      'breakfast',
      ...engine.search('gato').filter((id) => id !== 'breakfast'),
    ])
  })

  // reviews of 2026-12-02
  it('the results never wait for the names files', async () => {
    const library = shortLibrary({ loadNames: () => new Promise<Record<string, string>>(() => {}) })
    const engine = await getCatalogSearch(library)
    expect(await searchCatalog(library, 'gato', 'es')).toEqual(engine.search('gato'))
  })

  it('a names file that fails is asked for again only in another language', async () => {
    const loadNames = vi.fn(
      async (_category: string, lang: string): Promise<Record<string, string>> => {
        if (lang === 'en') return {}
        throw new Error('offline')
      },
    )
    // the cards' own names come in the interface language (template-names.ts): not these
    const asked = () => loadNames.mock.calls.filter(([, lang]) => lang !== 'en').length
    const library = shortLibrary({ loadNames })
    const engine = await getCatalogSearch(library)
    for (const query of ['gato', 'gatos', 'cat'])
      expect(await searchCatalog(library, query, 'es'), query).toEqual(
        // names first by the template names alone
        await searchCatalog(shortLibrary(), query, 'es'),
      )
    expect(asked()).toBe(1)
    await searchCatalog(library, 'gato', 'ja')
    await searchCatalog(library, 'gato', 'es')
    expect(asked()).toBe(3)
    expect(engine.search('gato').length).toBeGreaterThan(0)
  })

  // second review: a failure is per file and per language, forgotten on any language change
  it('a failed names file is asked for again after a change to English and back, not for another scope', async () => {
    let offline = true
    const loadNames = vi.fn(
      async (_category: string, lang: string): Promise<Record<string, string>> => {
        if (lang === 'en' || !offline) return {}
        throw new Error('offline')
      },
    )
    const asked = (category: string) =>
      loadNames.mock.calls.filter(([c, lang]) => c === category && lang === 'es').length
    const flyer = { ...short[0]!, id: 'flyer-gato', name: 'Gato Flyer', category: 'flyer' }
    const all = [...short, flyer]
    const library = shortLibrary({
      loadNames,
      index: all,
      loadCategory: async (category: string) => all.filter((m) => m.category === category),
    })
    await searchCatalog(library, 'gato', 'es')
    expect(asked('poster')).toBe(1)
    // another scope in the same language asks for no file again
    await searchCatalog(library, 'gato', 'es', ['poster'])
    expect(asked('poster')).toBe(1)
    // English, then Spanish again: the failed file is asked for again
    offline = false
    await searchCatalog(library, 'gato', 'en')
    await searchCatalog(library, 'gato', 'es')
    expect(asked('poster')).toBe(2)
    expect(asked('flyer')).toBe(2)
  })

  // third review: the switch is seen even when no search runs in between
  it('a failed names file is asked for again after a language switch with no search between', async () => {
    let offline = true
    const library = shortLibrary({
      loadNames: async (_category: string, lang: string): Promise<Record<string, string>> => {
        if (lang !== 'es') return {}
        if (offline) throw new Error('offline')
        return { 'pet-shop': 'Tienda de mascotas' }
      },
    })
    expect(await searchCatalog(library, 'mascotas', 'es')).toEqual([])
    offline = false
    fetchNamesFor('en')
    fetchNamesFor('es')
    try {
      expect(await searchCatalog(library, 'mascotas', 'es')).toEqual(['pet-shop'])
    } finally {
      fetchNamesFor('en')
    }
  })

  it('a search replaced before its names arrive builds no names index', async () => {
    let arrive: ((names: Record<string, string>) => void) | undefined
    const library = shortLibrary({
      loadNames: (_category: string, lang: string) =>
        lang === 'es'
          ? new Promise<Record<string, string>>((resolve) => (arrive = resolve))
          : Promise.resolve({}),
    })
    const engine = await getCatalogSearch(library)
    // the catalogue's engine carries its names-first order (catalogEngine)
    const { namesFirst } = engine as typeof engine & {
      namesFirst: import('../search/names-first').TemplateNamesFirst
    }
    const prepare = vi.spyOn(namesFirst, 'prepare')
    const replaced = new AbortController()
    await searchCatalog(library, 'gato', 'es', undefined, replaced.signal)
    replaced.abort()
    arrive!({})
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(prepare).not.toHaveBeenCalled()
    prepare.mockRestore()
  })

  it('a search replaced while its names index builds ranks no names', async () => {
    const loadNames = vi.fn(
      async (_category: string, _lang: string): Promise<Record<string, string>> => ({}),
    )
    const library = shortLibrary({ loadNames })
    const engine = await getCatalogSearch(library)
    const replaced = new AbortController()
    const search = engine.search.bind(engine)
    const spy = vi.spyOn(engine, 'search').mockImplementation((query) => {
      const ids = search(query)
      replaced.abort()
      return ids
    })
    expect(await searchCatalog(library, 'gato', 'es', undefined, replaced.signal)).toEqual([])
    spy.mockRestore()
  })

  it('a one-character query or one of stop words alone loads no names', async () => {
    const loadNames = vi.fn(
      async (_category: string, _lang: string): Promise<Record<string, string>> => ({}),
    )
    const library = shortLibrary({ loadNames })
    for (const query of ['g', 'de', 'el', 'de la']) await searchCatalog(library, query, 'es')
    expect(loadNames.mock.calls.filter(([, lang]) => lang === 'es')).toEqual([])
  })

  // retro review of template-search-2: a query typed over runs no search
  it('a search whose query was replaced reads no index', async () => {
    const library = shortLibrary()
    const engine = await getCatalogSearch(library)
    const search = vi.spyOn(engine, 'search')
    const replaced = new AbortController()
    const ids = searchCatalog(library, 'cat', 'en', undefined, replaced.signal)
    replaced.abort()
    expect(await ids).toEqual([])
    expect(search).not.toHaveBeenCalled()
    // a search that is not replaced answers
    expect(
      await searchCatalog(library, 'cat', 'en', undefined, new AbortController().signal),
    ).not.toEqual([])
    search.mockRestore()
  })

  it('a names file of another language adds nothing', async () => {
    const library = shortLibrary({
      loadNames: async (_category: string, lang: string): Promise<Record<string, string>> =>
        lang === 'es' ? { cartagena: 'Gato', 'pet-shop': 'Tienda de mascotas' } : {},
    })
    const engine = await getCatalogSearch(library)
    for (const lang of ['en', 'fr'])
      for (const query of ['mascotas', 'gato'])
        expect([...(await searchCatalog(library, query, lang))].sort(), query).toEqual(
          [...engine.search(query)].sort(),
        )
  })
})

it("a search fetches each category's index file and no text", async () => {
  const rows = [meta, { ...meta, id: 'b', category: 'poster' }, { ...meta, id: 'c' }]
  const loadSearchResources = vi.fn(async () => {
    throw new Error('text unavailable')
  })
  const loadSearchIndex = vi.fn(async (category: string) => {
    const own = rows.filter((m) => m.category === category)
    const stager = new Stager()
    own.forEach((m, i) => stager.add(toIndexed(m, { t: ['fixtureword'] }), i))
    const fileIds = own.map((m) => m.id)
    return {
      fileIds,
      categoryTerms: { poster: ['affiche'] },
      index: encodeStaged(stager.packWords(), {
        docs: own.length,
        ids: idsFingerprint(fileIds),
        styles: [],
      }),
    }
  })
  const library = {
    index: [...rows].reverse(),
    loadCategory: async (category: string) => rows.filter((m) => m.category === category),
    loadSearchResources,
    loadSearchIndex,
  }
  expect(await searchCatalog(library, 'fixtureword', 'en')).toEqual(['c', 'b', 'a'])
  expect(await searchCatalog(library, 'affiche', 'en')).toEqual(['b'])
  expect(loadSearchIndex.mock.calls.flat().sort()).toEqual(['poster', 'resume'])
  expect(loadSearchResources).not.toHaveBeenCalled()
})

// docs/spec/editors/design.md, Templates › search index › First search in All
it('the first search in All shows its results within a few seconds, on Fast 4G too', async () => {
  // what keeps it there: every category's catalogue and index file are asked for at once, never
  // one after another, and one that fails is answered from its own text alone
  const categories = ['resume', 'poster', 'flyer']
  const rows = categories.map((category, i) => ({ ...meta, id: `t${i}`, category }))
  const asked: string[] = []
  const releases: (() => void)[] = []
  const later = <T>(name: string, value: () => T) => {
    asked.push(name)
    return new Promise<T>((resolve, reject) =>
      releases.push(() => {
        try {
          resolve(value())
        } catch (error) {
          reject(error as Error)
        }
      }),
    )
  }
  const file = (category: string) => {
    const own = rows.filter((m) => m.category === category)
    const stager = new Stager()
    own.forEach((m, i) => stager.add(toIndexed(m, { t: ['fixtureword'] }), i))
    const fileIds = own.map((m) => m.id)
    const index = encodeStaged(stager.packWords(), {
      docs: own.length,
      ids: idsFingerprint(fileIds),
      styles: [],
    })
    return { fileIds, index }
  }
  const loadSearchResources = vi.fn(async (_category: string) => ({
    extras: { t2: { t: ['fixtureword'] } },
  }))
  const library = {
    index: rows,
    categories,
    loadCategory: (category: string) =>
      later(`catalog/${category}`, () => rows.filter((m) => m.category === category)),
    loadSearchIndex: (category: string) =>
      later(`search/${category}`, () => {
        if (category === 'flyer') throw new Error('503')
        return file(category)
      }),
    loadSearchResources,
  }
  const results = searchCatalog(library, 'fixtureword', 'en')
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(asked.sort()).toEqual(
    [...categories.map((c) => `catalog/${c}`), ...categories.map((c) => `search/${c}`)].sort(),
  )
  for (const release of releases) release()
  expect((await results).sort()).toEqual(['t0', 't1', 't2'])
  expect(loadSearchResources).toHaveBeenCalledExactlyOnceWith('flyer')
})
