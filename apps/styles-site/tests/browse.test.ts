// SPDX-License-Identifier: Apache-2.0
// Home's browser (docs/spec/styles-site.md, Browsing the styles): the index, the filters,
// the address and the pages.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  OPEN_KEY,
  chooseOpen,
  favouriteRows,
  filterRows,
  isOpen,
  known,
  readOpen,
  toggleOpen,
  writeOpen,
  orderStyles,
  pageOf,
  pagerNumbers,
  pictureAt,
  rowOf,
  rowPicture,
  subcategories,
  temperamentOf,
  type BrowseDefs,
  type Row,
} from '../src/lib/browse'
import { CACHE } from '../src/lib/paths.mjs'
import { SITE_LANGS, type SiteData, type Style } from '../src/lib/types'
import {
  PAGE_SIZE,
  SITE_BASE,
  browseUrl,
  facetLink,
  familyLink,
  familyPath,
  favouritesPath,
  pageKey,
  langRoot,
  listPath,
  pageCount,
  pagePath,
  readBrowse,
  site,
  subPath,
  type BrowseState,
} from '../src/lib/urls'

const style = (
  id: string,
  family: string,
  name: string,
  facets: Partial<Style['facets']> = {},
  templates = 0,
) =>
  ({
    id,
    family,
    templates: Array.from({ length: templates }, (_, i) => `t${i}`),
    category: `${family}/${facets.era?.[0] === 'x' ? 'x' : 'sub'}`,
    names: { en: name, fr: name },
    pictures: [{ theme: 'still', name: `${id}--still.webp` }],
    facets: {
      era: [],
      regions: [],
      uses: [],
      complexity: 3,
      temperament: '22222222',
      ...facets,
    },
    design: {
      light: { ground: '#FFFFFF', text: '#000000', accent: '#FF0000' },
      dark: { ground: '#000000', text: '#FFFFFF', accent: '#00FF00' },
    },
  }) as unknown as Style

const row = (id: string, category: string, more: Partial<Record<number, unknown>> = {}): Row => {
  const r: Row = [id, id, category, '', '', '', 3, '22222222', '', 'a,b,c,d,e,f']
  for (const [i, v] of Object.entries(more)) (r as unknown[])[Number(i)] = v
  return r
}

describe('the browse index', () => {
  it('the browse index holds every style in the static order with its facets', () => {
    const styles = [
      style('b', 'painting', 'Beta', { era: ['1920s'], uses: ['business', 'personal'] }, 1),
      style('a', 'art-movements', 'Zeta', {}, 1),
      style('c', 'art-movements', 'Alpha', { complexity: 5, temperament: '01234012' }, 4),
    ]
    const order = orderStyles(styles, ['art-movements/sub', 'painting/sub'])
    expect(order.map((s) => s.id)).toEqual(['c', 'b', 'a'])
    const rows = order.map((s) => rowOf(s, 'en'))
    expect(rows[0]).toEqual([
      'c',
      'Alpha',
      'art-movements/sub',
      '',
      '',
      '',
      5,
      '01234012',
      '=',
      'FFFFFF,000000,FF0000,000000,FFFFFF,00FF00',
    ])
    expect(rows[1]![3]).toBe('1920s')
    expect(rows[1]![5]).toBe('business,personal')
    expect(rowPicture(rows[0]!)).toBe('c--still.webp')
    expect(temperamentOf(rows[0]!).luminance).toBe(-2)
    expect(temperamentOf(rows[0]!).sweetness).toBe(-1)
  })

  it('the default order lets the families and their sub-categories take turns, each by number of templates, ties by id A to Z', () => {
    const styles = [
      style('zebra', 'painting', 'A', {}, 2),
      style('alpha', 'photography', 'Z', {}, 2),
      style('mid', 'art-movements', 'M', {}, 7),
      style('none', 'art-movements', 'B'),
      style('also', 'art-movements', 'C', {}, 2),
    ]
    const categories = ['art-movements/sub', 'painting/sub', 'photography/sub']
    expect(orderStyles(styles, categories).map((s) => s.id)).toEqual([
      'mid',
      'zebra',
      'alpha',
      'also',
      'none',
    ])
    // a family not in the list comes after the listed ones
    expect(orderStyles(styles, ['painting/sub']).map((s) => s.id)).toEqual([
      'zebra',
      'mid',
      'alpha',
      'also',
      'none',
    ])
    // within a family its sub-categories take turns: the busiest style of `art-movements/x`
    // comes second although two `art-movements/sub` styles have more templates
    const subs = [
      style('a1', 'art-movements', 'A1', {}, 9),
      style('a2', 'art-movements', 'A2', {}, 8),
      style('x1', 'art-movements', 'X1', { era: ['x'] }, 1),
      style('p1', 'painting', 'P1', {}, 5),
    ]
    expect(
      orderStyles(subs, ['art-movements/sub', 'art-movements/x', 'painting/sub']).map((s) => s.id),
    ).toEqual(['a1', 'p1', 'x1', 'a2'])
    // the input is left as it was
    expect(styles[0]!.id).toBe('zebra')
  })

  const DATA = join(CACHE, 'site-data.json')
  it.skipIf(!existsSync(DATA))('the built data gives every style a row in every language', () => {
    const data = JSON.parse(readFileSync(DATA, 'utf8')) as SiteData
    for (const lang of SITE_LANGS) {
      const rows = orderStyles(data.styles).map((s) => rowOf(s, lang))
      expect(new Set(rows.map((r) => r[0])).size).toBe(data.styles.length)
      expect(rows.every((r) => /^[0-4]{8}$/.test(r[7]))).toBe(true)
      // every facet id is one of the browser's options
      const defs = data.browse[lang]
      const ids = (list: { id: string }[]) => new Set(list.map((c) => c.id))
      const [eras, regions, uses] = [ids(defs.era), ids(defs.regions), ids(defs.uses)]
      for (const r of rows) {
        for (const e of r[3] ? r[3].split(',') : []) expect(eras.has(e), e).toBe(true)
        for (const g of r[4] ? r[4].split(',') : []) expect(regions.has(g), g).toBe(true)
        for (const u of r[5] ? r[5].split(',') : []) expect(uses.has(u), u).toBe(true)
      }
    }
  })
})

describe('the filters', () => {
  const rows = [
    row('oil', 'painting/oil', { 3: '1920s,timeless', 5: 'business', 6: 2, 7: '43222222' }),
    row('ink', 'painting/ink', { 4: '030', 6: 4, 7: '02222222' }),
    row('bauhaus', 'art-movements/early-modernism', { 3: '1920s', 6: 1 }),
  ]
  const ids = (state: Omit<BrowseState, 'page'>) =>
    filterRows(rows, { ...state, page: 1 }).map((r) => r[0])

  it("filters narrow the rows as the picker's do", () => {
    expect(ids({})).toEqual(['oil', 'ink', 'bauhaus'])
    expect(ids({ family: 'painting' })).toEqual(['oil', 'ink'])
    expect(ids({ family: 'painting', sub: 'ink' })).toEqual(['ink'])
    expect(ids({ era: '1920s' })).toEqual(['oil', 'bauhaus'])
    expect(ids({ region: '030' })).toEqual(['ink'])
    expect(ids({ use: 'business' })).toEqual(['oil'])
    // at most this complexity
    expect(ids({ complexity: 2 })).toEqual(['oil', 'bauhaus'])
    // at least n towards a pole
    expect(ids({ mood: { luminance: 2 } })).toEqual(['oil'])
    expect(ids({ mood: { luminance: 1, nature: 1 } })).toEqual(['oil'])
    expect(ids({ mood: { luminance: -2 } })).toEqual(['ink'])
    expect(ids({ era: '1920s', family: 'art-movements' })).toEqual(['bauhaus'])
  })

  it('the browser lists the favourites newest first and counts them in the sidebar', () => {
    const favs = (favourites: string[], state: Omit<BrowseState, 'page'> = {}) =>
      favouriteRows(rows, favourites, { ...state, favourites: true, page: 1 }).map((r) => r[0])
    // newest first, the order of the stored list; ids the index does not know are skipped
    expect(favs(['bauhaus', 'gone', 'oil'])).toEqual(['bauhaus', 'oil'])
    expect(favs([])).toEqual([])
    // the filters narrow them
    expect(favs(['bauhaus', 'ink', 'oil'], { era: '1920s' })).toEqual(['bauhaus', 'oil'])
  })

  it('the static pages split the styles 48 to a page', () => {
    const many = Array.from({ length: 100 }, (_, i) => i)
    expect(PAGE_SIZE).toBe(48)
    expect(pageCount(100)).toBe(3)
    expect(pageCount(0)).toBe(1)
    expect(pageOf(many, 1).items).toEqual(many.slice(0, 48))
    expect(pageOf(many, 3).items).toEqual(many.slice(96))
    expect(pageOf(many, 9).items).toEqual(many.slice(96))
    expect(pageOf(many, 2).pages).toBe(3)
    expect(pagerNumbers(1, 3)).toEqual([1, 2, 3])
    expect(pagerNumbers(10, 24)).toEqual([1, 0, 8, 9, 10, 11, 12, 0, 24])
    expect(pagerNumbers(2, 24)).toEqual([1, 2, 3, 4, 0, 24])
  })

  it('a stale address keeps only the options the page knows', () => {
    const defs = {
      families: [{ id: 'painting', name: 'Painting', children: [{ id: 'oil', name: 'Oil' }] }],
      era: [{ id: '1920s', name: '1920s' }],
      regions: [],
      uses: [],
      axes: [],
    } satisfies BrowseDefs
    expect(
      known({ family: 'painting', sub: 'gone', era: '1920s', use: 'x', page: 1 }, defs),
    ).toEqual({ family: 'painting', era: '1920s', page: 1 })
    expect(known({ family: 'gone', sub: 'oil', page: 2 }, defs)).toEqual({ page: 2 })
  })

  it('the sub-categories come in taxonomy order, those with styles, with their counts', () => {
    const defs = {
      families: [
        {
          id: 'painting',
          name: 'Painting',
          children: [
            { id: 'ink', name: 'Ink' },
            { id: 'oil', name: 'Oil' },
            { id: 'empty', name: 'Empty' },
          ],
        },
        { id: 'drawing', name: 'Drawing', children: [{ id: 'line', name: 'Line' }] },
      ],
      era: [],
      regions: [],
      uses: [],
      axes: [],
    } satisfies BrowseDefs
    const list = subcategories(defs, [
      'drawing/line',
      'painting/oil',
      'painting/ink',
      'painting/oil',
      'painting/gone',
    ])
    expect(list).toEqual([
      { family: 'painting', id: 'ink', name: 'Ink', count: 1 },
      { family: 'painting', id: 'oil', name: 'Oil', count: 2 },
      { family: 'drawing', id: 'line', name: 'Line', count: 1 },
    ])
  })
})

describe('the address', () => {
  it('the address holds the filters by id and reads them back', () => {
    const state: BrowseState = {
      q: 'ink wash',
      family: 'painting',
      era: '1920s',
      region: '030',
      use: 'culture-arts',
      complexity: 3,
      mood: { boldness: 2, luminance: -1 },
      page: 2,
    }
    const url = browseUrl('zh', state)
    expect(url).toBe(
      '/zh/styles/c/painting?q=ink+wash&era=1920s&region=030&use=culture-arts&complexity=3&mood=luminance:-1,boldness:2&page=2',
    )
    const [path, search] = url.split('?')
    expect(readBrowse(path!, `?${search}`)).toEqual({
      ...state,
      mood: { luminance: -1, boldness: 2 },
    })
    // unfiltered: the static pages
    expect(browseUrl('en', { page: 1 })).toBe('/styles/')
    expect(browseUrl('en', { page: 3 })).toBe('/styles/page/3')
    expect(browseUrl('fr', { page: 3 })).toBe('/fr/styles/page/3')
    expect(readBrowse('/fr/styles/page/3', '')).toEqual({ page: 3 })
    // a filter in the query of a static page starts at its own page 1
    expect(readBrowse('/styles/page/3', '?family=painting')).toEqual({
      family: 'painting',
      page: 1,
    })
    // nonsense is dropped
    expect(readBrowse('/styles/', '?complexity=9&mood=boldness:7,nope:1&page=x&sub=oil')).toEqual({
      page: 1,
    })
  })

  it("the favourites page's address holds its filters and reads them back", () => {
    expect(favouritesPath('en')).toBe('/styles/favourites')
    expect(favouritesPath('zh-TW')).toBe('/zh-TW/styles/favourites')
    expect(browseUrl('en', { favourites: true, page: 1 })).toBe('/styles/favourites')
    const state: BrowseState = { favourites: true, era: '1920s', q: 'ink', page: 2 }
    const url = browseUrl('fr', state)
    expect(url).toBe('/fr/styles/favourites?q=ink&era=1920s&page=2')
    const [path, search] = url.split('?')
    expect(readBrowse(path!, `?${search}`)).toEqual(state)
    expect(readBrowse('/styles/favourites', '')).toEqual({ favourites: true, page: 1 })
    // a family in its query is not its own: the page stays the favourites
    expect(readBrowse('/styles/favourites', '?family=painting')).toEqual({
      favourites: true,
      page: 1,
    })
    expect(pageKey({ favourites: true, page: 1 })).toBe('favourites')
    // a family or All styles leaves it
    expect(pageKey({ family: 'painting', page: 1 })).toBe('painting')
  })

  it("a family's address is its page, its further pages under it, the other filters in the query", () => {
    expect(familyPath('en', 'painting')).toBe('/styles/c/painting')
    expect(familyPath('zh', 'painting', 3)).toBe('/zh/styles/c/painting/page/3')
    expect(browseUrl('en', { family: 'painting', page: 1 })).toBe('/styles/c/painting')
    expect(browseUrl('en', { family: 'painting', page: 2 })).toBe('/styles/c/painting/page/2')
    expect(readBrowse('/styles/c/painting', '')).toEqual({ family: 'painting', page: 1 })
    expect(readBrowse('/ja/styles/c/painting/page/2', '')).toEqual({ family: 'painting', page: 2 })
    // a page segment is never read as a sub-category
    expect(readBrowse('/styles/c/painting/page/2', '').sub).toBeUndefined()
    const state: BrowseState = { family: 'painting', era: '1920s', page: 2 }
    const url = browseUrl('fr', state)
    expect(url).toBe('/fr/styles/c/painting?era=1920s&page=2')
    const [path, search] = url.split('?')
    expect(readBrowse(path!, `?${search}`)).toEqual(state)
    // an older address with the family in the query reads the same (the browser opens its page)
    expect(readBrowse('/styles/', '?family=painting')).toEqual({ family: 'painting', page: 1 })
    expect(pageKey({ family: 'painting', page: 3 })).toBe('painting')
    expect(pageKey({ family: 'painting', sub: 'oil', page: 1 })).toBe('painting/oil')
    expect(pageKey({ era: '1920s', page: 1 })).toBe('')
  })

  it("a sub-category's address is its page, with the other filters in the query", () => {
    expect(subPath('en', 'painting', 'oil')).toBe('/styles/c/painting/oil')
    expect(subPath('zh-TW', 'painting', 'oil')).toBe('/zh-TW/styles/c/painting/oil')
    expect(browseUrl('en', { family: 'painting', sub: 'oil', page: 1 })).toBe(
      '/styles/c/painting/oil',
    )
    const state: BrowseState = { family: 'painting', sub: 'oil', era: '1920s', q: 'x', page: 2 }
    const url = browseUrl('zh', state)
    expect(url).toBe('/zh/styles/c/painting/oil?q=x&era=1920s&page=2')
    const [path, search] = url.split('?')
    expect(readBrowse(path!, `?${search}`)).toEqual(state)
    expect(readBrowse('/styles/c/painting/oil', '')).toEqual({
      family: 'painting',
      sub: 'oil',
      page: 1,
    })
    // the page's path wins over a family in the query
    expect(readBrowse('/styles/c/painting/oil', '?family=drawing')).toMatchObject({
      family: 'painting',
      sub: 'oil',
    })
    // an older address with the sub-category in the query reads the same
    expect(readBrowse('/styles/page/3', '?family=painting&sub=oil')).toEqual({
      family: 'painting',
      sub: 'oil',
      page: 1,
    })
  })

  it('site paths all come from one base', () => {
    expect(site('search-en.json')).toBe(`${SITE_BASE}search-en.json`)
    expect(langRoot('en')).toBe(SITE_BASE)
    expect(langRoot('zh-TW')).toBe(`/zh-TW${SITE_BASE}`)
    expect(pagePath('ja', 'woodcut')).toBe(`/ja${SITE_BASE}woodcut`)
    expect(listPath('en', 1)).toBe(SITE_BASE)
    expect(listPath('ko', 2)).toBe(`/ko${SITE_BASE}page/2`)
  })

  it('every page lives under /styles/, the language first (owner, 2026-12-01)', () => {
    expect(SITE_BASE).toBe('/styles/')
    // the shared files stay under the base
    expect(site('search-en.json')).toBe('/styles/search-en.json')
    expect(site('/f/x.css')).toBe('/styles/f/x.css')
    expect(langRoot('en')).toBe('/styles/')
    expect(pagePath('ja', 'woodcut')).toBe('/ja/styles/woodcut')
    expect(listPath('ko', 2)).toBe('/ko/styles/page/2')
    expect(familyLink('en', 'painting')).toBe('/styles/c/painting')
    expect(familyLink('zh', 'painting')).toBe('/zh/styles/c/painting')
    expect(subPath('ja', 'painting', 'oil')).toBe('/ja/styles/c/painting/oil')
    expect(facetLink('zh', 'use', 'culture-arts')).toBe('/zh/styles/?use=culture-arts')
    expect(facetLink('en', 'era', '1920s')).toBe('/styles/?era=1920s')
    expect(browseUrl('en', { era: '1920s', page: 2 })).toBe('/styles/?era=1920s&page=2')
    expect(readBrowse('/zh/styles/page/3', '').page).toBe(3)
  })

  it('a picture comes from the site its name says', () => {
    const sites = ['https://img0.example/', 'https://img1.example/']
    expect(pictureAt(sites, 'a--still.webp', true)).toBe('https://img0.example/thumb/a--still.webp')
    expect(pictureAt(sites, 'img1-b.webp')).toBe('https://img1.example/img1-b.webp')
  })
})

describe("the sidebar's open families", () => {
  it("a family is open when chosen or opened, and the visitor's choices hold in the tab", () => {
    // by default only the chosen family is open
    expect(isOpen({}, 'painting', 'painting')).toBe(true)
    expect(isOpen({}, 'drawing', 'painting')).toBe(false)
    expect(isOpen({}, 'drawing', undefined)).toBe(false)
    // a chevron opens another family without choosing it; several may be open
    let open = toggleOpen({}, 'drawing', 'painting')
    open = toggleOpen(open, 'crafts-folk', 'painting')
    expect(open).toEqual({ drawing: true, 'crafts-folk': true })
    expect(isOpen(open, 'drawing', 'painting')).toBe(true)
    expect(isOpen(open, 'painting', 'painting')).toBe(true)
    // closing it again is the default: nothing kept
    expect(toggleOpen(open, 'drawing', 'painting')).toEqual({ 'crafts-folk': true })
    // the chosen family can be closed; choosing it by its name opens it again
    open = toggleOpen(open, 'painting', 'painting')
    expect(isOpen(open, 'painting', 'painting')).toBe(false)
    expect(isOpen(chooseOpen(open, 'painting'), 'painting', 'painting')).toBe(true)
    // an opened family stays open when another is chosen
    expect(isOpen(chooseOpen(open, 'photography'), 'drawing', 'photography')).toBe(true)
    expect(chooseOpen(open, undefined)).toBe(open)

    // kept in the tab's session storage, as JSON under one key
    const store = new Map<string, string>()
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    } as Storage
    writeOpen(() => storage, { drawing: true, painting: false })
    expect(JSON.parse(store.get(OPEN_KEY)!)).toEqual({ drawing: true, painting: false })
    expect(readOpen(() => storage)).toEqual({ drawing: true, painting: false })
    // anything else stored there, or no storage at all, is no choice
    store.set(OPEN_KEY, '{"drawing":"yes","x":true}')
    expect(readOpen(() => storage)).toEqual({ x: true })
    store.set(OPEN_KEY, '[1]')
    expect(readOpen(() => storage)).toEqual({})
    store.set(OPEN_KEY, '{')
    expect(readOpen(() => storage)).toEqual({})
    const blocked = () => {
      throw new Error('SecurityError')
    }
    expect(readOpen(blocked)).toEqual({})
    expect(() => writeOpen(blocked, { drawing: true })).not.toThrow()
  })
})
