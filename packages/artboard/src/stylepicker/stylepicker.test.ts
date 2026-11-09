// SPDX-License-Identifier: Apache-2.0
// The picker's pure parts (docs/spec/editors.md, Style picker): search,
// the viewer's lists, facet filters, the virtual grid and the preview protocol.
import { describe, expect, it } from 'vitest'
import { createDocument } from '../utils/factory'
import { createText } from '../utils/factory'
import type { PreviewEngine } from './previews'
import type { ArtboardDocument } from '../types'
import { categoryId, filterCards, isFiltering } from './filter'
import {
  createStylePreviews,
  moduleWith,
  serveStylePreviews,
  PREVIEW_DOCS,
  type PreviewPort,
  type PreviewRequest,
} from './previews'
import { buildStyleSearch } from './search'
import { queryExpansion } from '../search/expand'
import { STYLE_FAVOURITES_KEY as FAVOURITES_KEY } from '@gladoffice/ui/style-favourites'
import { RECENT_KEY, RECENT_LIMIT, StyleLists } from './storage.svelte'
import { testBrowse, testCards, testSearchDocs } from './test-picker'
import { gridLayout, visibleRows } from './virtual'

describe('style search', () => {
  it('style search finds styles by name and keyword in any language', () => {
    const search = buildStyleSearch(testSearchDocs('fr'))
    expect(search('woodcut')).toEqual(['woodcut'])
    expect(search('Wood')).toEqual(['woodcut'])
    // a keyword, and every word must match
    expect(search('print')).toEqual(expect.arrayContaining(['woodcut', 'risograph']))
    expect(search('print zine')).toEqual(['risograph'])
    // one typo in a longer word
    expect(search('vaporwav')).toEqual(['vaporwave'])
    expect(search('vapourwave')).toEqual(['vaporwave'])
    // a phrase keyword
    expect(search('lunar new year')).toEqual(['paper-cut'])
    // diacritics folded
    expect(search('mémphis')).toEqual(['memphis'])
    expect(search('')).toEqual([])
  })

  it('a style name matches as it is typed, before the index', () => {
    const search = buildStyleSearch(testSearchDocs('en'))
    // one letter: names that start with it, shortest first, then names with a word so
    expect(search('p').slice(0, 2)).toEqual(['paper-cut', 'oil-painting'])
    expect(search('I')[0]).toBe('ink-wash')
    // short words in order, diacritics and case folded
    expect(search('o p')[0]).toBe('oil-painting')
    expect(search('ÎNK w')).toEqual(['ink-wash'])
    // the index still answers keywords
    expect(search('sumi')).toEqual(['ink-wash'])
    const zh = buildStyleSearch(testSearchDocs('zh'))
    expect(zh('水')[0]).toBe('ink-wash')
  })

  it('style search matches CJK names by part of a word', () => {
    const search = buildStyleSearch(testSearchDocs('zh'))
    expect(search('水墨画')).toEqual(['ink-wash'])
    expect(search('水墨')).toEqual(['ink-wash'])
    expect(search('版画')).toEqual(['woodcut'])
    expect(search('剪纸')).toEqual(['paper-cut'])
    // the English names are terms too
    expect(search('oil')).toEqual(['oil-painting'])
    // no character matches anything else by itself
    expect(search('网格')).toEqual(['swiss-grid'])
  })

  // owner decision, 2026-11-09: one search across the gallery, the picker and the style site
  const docs = [
    // names, keywords, tag words and category names in Chinese, then the same in English
    { id: 'rage-comic', terms: ['暴走漫画', '搞笑脸漫画', '夸张', '数字与网络', 'Rage comic', 'funny face comic', 'exaggerated', 'Digital & internet'] },
    { id: 'pop-art', terms: ['波普艺术', '幽默', 'Pop art', 'humor'] },
    { id: 'ink-wash', terms: ['水墨画', '写意', '艺术流派', 'Ink wash painting', 'Art movements'] },
  ]
  it('the picker finds a style by any of its keywords, tag words and category names', () => {
    const search = buildStyleSearch(docs)
    expect(search('搞笑')).toEqual(['rage-comic'])
    expect(search('夸张')).toEqual(['rage-comic'])
    expect(search('艺术流派')).toEqual(['ink-wash'])
    expect(search('exaggerated')).toEqual(['rage-comic'])
  })
  it('a synonym from the lexicon finds a style whose data has only another word for it', () => {
    const expansion = queryExpansion()
    const search = buildStyleSearch(docs, expansion)
    expect(search('滑稽')).toEqual([])
    // the lexicon arrives later (the gallery loads its shards for the query)
    expansion.extend({ funny: ['搞笑', '滑稽', 'lustig'] })
    expect(search('滑稽')).toEqual(['rage-comic'])
    expect(search('lustig')).toEqual(['rage-comic'])
  })
  it('exact hits rank above synonym hits', () => {
    const expansion = queryExpansion({ humor: ['幽默', '搞笑'] })
    const search = buildStyleSearch(docs, expansion)
    // pop-art says the word for humor itself; rage-comic only says another word of the concept
    expect(search('幽默')).toEqual(['pop-art', 'rage-comic'])
    expect(search('搞笑')).toEqual(['rage-comic', 'pop-art'])
  })
})

/** a localStorage stand-in; `fail` makes every access throw */
function memoryStorage(fail = false) {
  const data = new Map<string, string>()
  return {
    data,
    getItem(key: string) {
      if (fail) throw new Error('blocked')
      return data.get(key) ?? null
    },
    setItem(key: string, value: string) {
      if (fail) throw new Error('blocked')
      data.set(key, value)
    },
  }
}

describe('viewer lists', () => {
  it('favourites and recent lists survive a storage that throws', () => {
    const lists = new StyleLists(memoryStorage(true))
    expect(lists.favourites).toEqual([])
    expect(lists.toggleFavourite('woodcut')).toBe(true)
    expect(lists.isFavourite('woodcut')).toBe(true)
    lists.used('memphis')
    expect(lists.recent).toEqual(['memphis'])
    expect(lists.toggleFavourite('memphis')).toBe(true)
    expect(lists.favourites).toEqual(['memphis', 'woodcut'])
    // and one that holds garbage
    const store = memoryStorage()
    store.data.set(FAVOURITES_KEY, '{not json')
    store.data.set(RECENT_KEY, JSON.stringify(['a', 3, null, 'b', 'a']))
    const read = new StyleLists(store)
    expect(read.favourites).toEqual([])
    expect(read.recent).toEqual(['a', 'b'])
    store.data.set(FAVOURITES_KEY, JSON.stringify(['a', 3, { id: 'b' }, 'c']))
    expect(new StyleLists(store).favourites).toEqual(['a', 'c'])
  })

  it('favourites are style ids, newest first, and a second star removes one', () => {
    const store = memoryStorage()
    const lists = new StyleLists(store)
    expect(lists.toggleFavourite('woodcut')).toBe(true)
    expect(lists.toggleFavourite('memphis')).toBe(true)
    expect(lists.favourites).toEqual(['memphis', 'woodcut'])
    expect(lists.toggleFavourite('woodcut')).toBe(false)
    expect(new StyleLists(store).favourites).toEqual(['memphis'])
    expect(JSON.parse(store.data.get(FAVOURITES_KEY)!)).toEqual(['memphis'])
  })

  it('recently used keeps the last 24, newest first, without repeats', () => {
    const store = memoryStorage()
    const lists = new StyleLists(store)
    for (let i = 0; i < 30; i++) lists.used(`s${i}`)
    lists.used('s10')
    expect(lists.recent).toHaveLength(RECENT_LIMIT)
    expect(lists.recent[0]).toBe('s10')
    expect(lists.recent[1]).toBe('s29')
    expect(lists.recent.filter((id) => id === 's10')).toHaveLength(1)
    expect(new StyleLists(store).recent).toEqual(lists.recent)
  })
})

describe('facet filters', () => {
  it('facet filters keep styles of the category, era, region, use, complexity and temperament', () => {
    const cards = testCards()
    const ids = (filter: Parameters<typeof filterCards>[1]) =>
      filterCards(cards, filter).map((c) => c.id)
    const regions = testBrowse().facetDefs().regions
    expect(isFiltering({})).toBe(false)
    expect(isFiltering({ temperament: { luminance: 0 } })).toBe(false)
    expect(ids({})).toHaveLength(cards.length)
    expect(ids({ category: 'printmaking' })).toEqual(['woodcut', 'risograph'])
    expect(ids({ category: 'printmaking/screen' })).toEqual(['risograph'])
    // a level-1 id is not a prefix of another level-1 id
    expect(ids({ category: 'paint' })).toEqual([])
    expect(ids({ era: '2010s' })).toEqual(['risograph', 'vaporwave'])
    expect(ids({ region: regions.find((r) => r.id === 'east-asia') })).toEqual([
      'ink-wash',
      'risograph',
      'paper-cut',
    ])
    expect(ids({ use: 'children' })).toEqual(['memphis', 'paper-cut'])
    expect(ids({ complexity: 2 })).toEqual(['ink-wash', 'risograph', 'swiss-grid'])
    // +n: at least n towards the high pole; −n: towards the low one
    expect(ids({ temperament: { boldness: 2 } })).toEqual(['woodcut', 'memphis'])
    expect(ids({ temperament: { luminance: -1 } })).toEqual(['oil-painting', 'woodcut'])
    // filters combine
    expect(ids({ use: 'festival-holiday', temperament: { era: -1 } })).toEqual(['paper-cut'])
  })
})

describe('category tree', () => {
  it('a sub-category of the tree filters by its full path', () => {
    const cards = testCards()
    const tree = testBrowse().categoryTree()
    const shown = tree.flatMap((group) =>
      (group.children ?? []).map((child) => [
        categoryId(group.id, child.id),
        filterCards(cards, { category: categoryId(group.id, child.id) }).map((c) => c.id),
      ]),
    )
    expect(Object.fromEntries(shown)).toMatchObject({
      'painting/east-asian': ['ink-wash'],
      'printmaking/screen': ['risograph'],
      'crafts/paper': ['paper-cut'],
    })
    // every style is in one leaf of the tree
    expect(shown.flatMap(([, ids]) => ids as string[]).sort()).toEqual(
      cards.map((c) => c.id).sort(),
    )
  })
})

describe('virtual grid', () => {
  it('only the rows near the viewport render', () => {
    const layout = gridLayout(1000, 1085, { minCard: 200, gap: 16, cardHeight: (w) => w * 0.75 })
    expect(layout.columns).toBe(4)
    expect(layout.cardWidth).toBe((1000 - 3 * 16) / 4)
    expect(layout.rows).toBe(Math.ceil(1085 / 4))
    const { rowHeight, rows } = layout
    // at the top: the rows in view and two below
    const top = visibleRows(0, 600, rowHeight, rows)
    expect(top.start).toBe(0)
    expect(top.end).toBe(Math.ceil(600 / rowHeight) + 2)
    // far down: a small window around the viewport, never the whole list
    const middle = visibleRows(rowHeight * 100 + 5, 600, rowHeight, rows)
    expect(middle.start).toBe(98)
    expect(middle.end - middle.start).toBeLessThan(12)
    // past the end: clamped
    expect(visibleRows(rowHeight * 1000, 600, rowHeight, rows)).toEqual({ start: rows, end: rows })
    expect(visibleRows(0, 600, rowHeight, 0)).toEqual({ start: 0, end: 0 })
    // narrow: one column
    expect(gridLayout(150, 10, { minCard: 200, gap: 16, cardHeight: () => 100 }).columns).toBe(1)
  })
})

/** two ports wired to each other, delivering asynchronously like a worker */
function channel(): { page: PreviewPort; worker: PreviewPort; sent: PreviewRequest[] } {
  type Listener = (event: MessageEvent) => void
  const listeners = { page: new Set<Listener>(), worker: new Set<Listener>() }
  const sent: PreviewRequest[] = []
  const port = (self: 'page' | 'worker', other: 'page' | 'worker'): PreviewPort => ({
    postMessage(message) {
      if (self === 'page') sent.push(message as PreviewRequest)
      const data = structuredClone(message)
      queueMicrotask(() => {
        for (const l of listeners[other]) l({ data } as MessageEvent)
      })
    },
    addEventListener: (_type, l) => void listeners[self].add(l),
    removeEventListener: (_type, l) => void listeners[self].delete(l),
  })
  return { page: port('page', 'worker'), worker: port('worker', 'page'), sent }
}

/** an engine that writes the chosen options into every text, and counts its calls */
function countingEngine(calls: { apply: number; load: number; items?: unknown[] }) {
  return async (): Promise<PreviewEngine> => {
    calls.load++
    return {
      applyItems(doc, items, options) {
        calls.apply++
        calls.items?.push({ items, options })
        const chosen = Object.values(items)
        if (chosen.includes('broken')) throw new Error('Unknown option "broken"')
        const out = structuredClone(doc)
        for (const i of options?.pages ?? [])
          for (const el of out.pages[i]?.elements ?? [])
            if (el.type === 'text') el.text = chosen.join('+')
        return { doc: out, refit: [], reicon: [] }
      },
    }
  }
}

function threePages(): ArtboardDocument {
  const doc = createDocument({ width: 100, height: 100 })
  doc.pages = [0, 1, 2].map((i) => ({
    id: `p${i}`,
    elements: [createText({ id: `t${i}`, text: `page ${i}` })],
  })) as ArtboardDocument['pages']
  return doc
}

describe('preview worker', () => {
  const look = (fonts: string, colour?: string) => ({
    design: { ...(colour ? { colour } : {}), fonts },
  })

  it('the preview worker answers each request with the asked pages in order', async () => {
    const { page, worker } = channel()
    const calls = { apply: 0, load: 0 }
    serveStylePreviews(worker, countingEngine(calls))
    const previews = createStylePreviews(page)
    const doc = threePages()
    const [a, b, c] = await Promise.all([
      previews.apply(doc, look('memphis'), [1]),
      previews.apply(doc, look('serif', 'woodcut'), [0, 2]),
      previews.apply(doc, look('memphis'), [1]),
    ])
    expect(a.map((p) => p.id)).toEqual(['p1'])
    expect(a[0]!.elements[0]).toMatchObject({ text: 'memphis' })
    expect(b.map((p) => p.id)).toEqual(['p0', 'p2'])
    expect(b[1]!.elements[0]).toMatchObject({ text: 'woodcut+serif' })
    // the same request is asked once and answered from the cache
    expect(c).toBe(a)
    expect(calls).toEqual({ load: 1, apply: 2 })
    // the input is never changed
    expect(doc.pages[1]!.elements[0]).toMatchObject({ text: 'page 1' })
    // an unknown option fails its own request only
    await expect(previews.apply(doc, look('broken'), [0])).rejects.toThrow('broken')
    await expect(previews.apply(doc, look('memphis'), [0])).resolves.toHaveLength(1)
  })

  it('the worker finds the engine module in its chunk, named or as a shared namespace', () => {
    const createEngine = () => undefined
    // the chunk is the module: its own export names
    const own = { createEngine, engineUrl: 'u' }
    expect(moduleWith(own, 'createEngine')).toBe(own)
    // the bundler shares the chunk with other modules: short names, the module a namespace
    const namespace = Object.freeze({ createEngine, engineUrl: 'u' })
    expect(moduleWith({ a: () => 1, b: namespace, s: 'x', v: null }, 'createEngine')).toBe(
      namespace,
    )
    expect(() => moduleWith({ a: () => 1 }, 'createEngine')).toThrow('createEngine')
  })

  it('a design look previews one item through applyItems', async () => {
    const { page, worker } = channel()
    const calls = { apply: 0, load: 0, items: [] as unknown[] }
    serveStylePreviews(worker, countingEngine(calls))
    const previews = createStylePreviews(page)
    const doc = threePages()
    const [fonts, photos] = await Promise.all([
      previews.apply(doc, { design: { fonts: 'sora-figtree' } }, [1]),
      previews.apply(doc, { design: { photos: 'warm' } }, [0]),
    ])
    expect(fonts[0]!.elements[0]).toMatchObject({ text: 'sora-figtree' })
    expect(photos[0]!.elements[0]).toMatchObject({ text: 'warm' })
    // a photo treatment is previewed with photo colour
    expect(calls.items).toEqual([
      { items: { fonts: 'sora-figtree' }, options: { pages: [1] } },
      { items: { photos: 'warm' }, options: { pages: [0], photoColour: true } },
    ])
    // the same items for the same pages come from the cache
    expect(await previews.apply(doc, { design: { fonts: 'sora-figtree' } }, [1])).toBe(fonts)
  })

  it('a cancelled preview request is never applied', async () => {
    const { page, worker, sent } = channel()
    const calls = { apply: 0, load: 0 }
    serveStylePreviews(worker, countingEngine(calls))
    const previews = createStylePreviews(page)
    const doc = threePages()
    const gone = new AbortController()
    const first = previews.apply(doc, look('woodcut'), [0], gone.signal)
    // a second card waits for the same answer and stays
    const kept = previews.apply(doc, look('memphis'), [0])
    const shared = new AbortController()
    const sharedA = previews.apply(doc, look('risograph'), [0], shared.signal)
    const sharedB = previews.apply(doc, look('risograph'), [0])
    gone.abort()
    shared.abort()
    await expect(first).rejects.toThrow(/cancelled/)
    await expect(sharedA).rejects.toThrow(/cancelled/)
    await expect(kept).resolves.toHaveLength(1)
    await expect(sharedB).resolves.toHaveLength(1)
    expect(sent.filter((m) => m.type === 'cancel')).toHaveLength(1)
    // woodcut was never applied; memphis and risograph were
    expect(calls.apply).toBe(2)
    // an aborted signal never asks
    const done = new AbortController()
    done.abort()
    await expect(previews.apply(doc, look('swiss'), [0], done.signal)).rejects.toThrow()
  })

  it('a document is sent to the worker once', async () => {
    const { page, worker, sent } = channel()
    serveStylePreviews(worker, countingEngine({ apply: 0, load: 0 }))
    const previews = createStylePreviews(page)
    const doc = threePages()
    await previews.apply(doc, look('a'), [0])
    await previews.apply(doc, look('b'), [1])
    await previews.apply(doc, look('c'), [2])
    expect(sent.filter((m) => m.type === 'doc')).toHaveLength(1)
    // the worker keeps the last PREVIEW_DOCS documents; older ones are dropped and sent again
    const others = Array.from({ length: PREVIEW_DOCS }, threePages)
    for (const other of others) await previews.apply(other, look('a'), [0])
    expect(sent.filter((m) => m.type === 'drop')).toHaveLength(1)
    await previews.apply(doc, look('d'), [0])
    expect(sent.filter((m) => m.type === 'doc')).toHaveLength(PREVIEW_DOCS + 2)
    previews.dispose()
  })
})
