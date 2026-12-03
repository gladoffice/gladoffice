// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { provideSearchLexicon, queryPositions } from '@gladoffice/platform/search-lexicon'
import {
  loadCatalogue,
  search,
  searchCatalogueForAgent,
  searchForAgent,
  type ModelCatalogue,
  type ModelEntry,
} from '../src/index'

// the template lexicon's concepts for these words, as `@gladoffice/templates/lexicon` gives them
// (its own test, src/lexicon.test.ts); this package does not reach templates
const LEXICON: Record<string, string[]> = { 椅子: ['chair', 'chairs'] }
const lexicon = async () => ({
  expandQuery: async (query: string) =>
    query.split(/\s+/).map((word) => ({ concepts: [word, ...(LEXICON[word] ?? [])] })),
})
function model(id: string, fields: Partial<ModelEntry>): ModelEntry {
  return {
    id,
    name: id,
    tags: [],
    category: 'props',
    source: 'kenney',
    pack: 'kenney-furniture-kit',
    sourceId: id,
    sourceUrl: 'https://kenney.nl/assets/furniture-kit',
    author: 'Kenney',
    licence: 'CC0-1.0',
    file: `models/${id}.glb`,
    bytes: 1,
    triangles: 1,
    size: [1, 1, 1],
    thumb: `thumbs/${id}.webp`,
    ...fields,
  }
}

const catalogue: ModelCatalogue = {
  version: 1,
  categories: ['furniture', 'food', 'props'],
  packs: [
    {
      id: 'kenney-furniture-kit',
      name: 'Furniture Kit',
      source: 'kenney',
      url: 'https://kenney.nl/assets/furniture-kit',
      licence: 'CC0-1.0',
      licenceFile: 'licences/kenney-furniture-kit.txt',
      downloaded: '2026-11-12',
    },
    {
      id: 'polyhaven',
      name: 'Poly Haven',
      source: 'polyhaven',
      url: 'https://polyhaven.com/models',
      licence: 'CC0-1.0',
      licenceFile: 'licences/polyhaven.txt',
      downloaded: '2026-11-12',
    },
  ],
  models: [
    model('kenney-furniture-armchair', {
      name: 'Armchair',
      tags: ['seat', 'living room'],
      category: 'furniture',
    }),
    model('kenney-furniture-desk-chair', {
      name: 'Desk chair',
      tags: ['office', 'seat'],
      category: 'furniture',
    }),
    model('kenney-food-apple', { name: 'Apple', tags: ['fruit'], category: 'food' }),
    model('polyhaven-arm-chair-01', {
      name: 'Arm Chair 01',
      tags: ['chair', 'victorian'],
      category: 'furniture',
      source: 'polyhaven',
      pack: 'polyhaven',
    }),
    model('polyhaven-seat-cushion', {
      name: 'Café cushion',
      tags: ['textile', 'chair'],
      category: 'props',
      source: 'polyhaven',
      pack: 'polyhaven',
    }),
  ],
}
const ids = (list: ModelEntry[]) => list.map((entry) => entry.id)

describe('search', () => {
  it('search finds models by name, tag and category', () => {
    // name: the start of a word, any case and accents
    expect(ids(search(catalogue, { query: 'APP' }))).toEqual(['kenney-food-apple'])
    expect(ids(search(catalogue, { query: 'cafe' }))).toEqual(['polyhaven-seat-cushion'])
    // not the middle of a word
    expect(ids(search(catalogue, { query: 'hair' }))).toEqual([])
    // tag
    expect(ids(search(catalogue, { query: 'fruit' }))).toEqual(['kenney-food-apple'])
    expect(ids(search(catalogue, { query: 'living room' }))).toEqual(['kenney-furniture-armchair'])
    // category, as a word and as a filter
    expect(ids(search(catalogue, { query: 'food' }))).toEqual(['kenney-food-apple'])
    expect(ids(search(catalogue, { category: 'furniture' }))).toEqual([
      'kenney-furniture-armchair',
      'kenney-furniture-desk-chair',
      'polyhaven-arm-chair-01',
    ])
    // source filter and pack name
    expect(ids(search(catalogue, { query: 'chair', source: 'polyhaven' }))).toEqual([
      'polyhaven-arm-chair-01',
      'polyhaven-seat-cushion',
    ])
    expect(ids(search(catalogue, { query: 'poly haven cushion' }))).toEqual([
      'polyhaven-seat-cushion',
    ])
    // every word must match; a name match ranks above a tag match
    expect(ids(search(catalogue, { query: 'chair' }))).toEqual([
      'kenney-furniture-desk-chair',
      'polyhaven-arm-chair-01',
      'polyhaven-seat-cushion',
    ])
    expect(ids(search(catalogue, { query: 'chair office' }))).toEqual([
      'kenney-furniture-desk-chair',
    ])
    // an empty query lists everything in catalogue order
    expect(ids(search(catalogue, { query: '  ' }))).toEqual(ids(catalogue.models))
  })

  it('corrected English tags find the corresponding Poly Haven models', async () => {
    const models = await loadCatalogue('en')
    const expected: [query: string, matches: string[]][] = [
      ['cellar', ['polyhaven-wine-barrel-01']],
      ['old-fashioned', ['polyhaven-lantern-01']],
      ['pot plant', ['polyhaven-shrub-sorrel-01']],
      ['fruit bowl', ['polyhaven-food-apple-01', 'polyhaven-food-lime-01']],
    ]
    for (const [query, matches] of expected) {
      expect(ids(search(models, { query, source: 'polyhaven' })), query).toEqual(
        expect.arrayContaining(matches),
      )
    }
  })
})

// docs/spec/scene3d.md, Model library › Names first; libraries.md, 10, Search order
describe('names first', () => {
  const named: ModelCatalogue = {
    ...catalogue,
    models: [
      model('desk-chair', { name: 'Desk chair', tags: ['office'] }),
      model('chair-cushion', { name: 'Cushion for a chair', tags: [] }),
      model('chair', { name: 'Chair', tags: ['seat'] }),
      model('high-chair', { name: 'High chair', tags: ['baby'] }),
      // in French, with its English name kept for matching
      model('stool', {
        name: 'Tabouret de bar',
        tags: ['chaise'],
        en: { name: 'Bar stool', tags: ['chair'] },
      }),
    ],
  }

  it('the model the query names comes first', () => {
    expect(ids(search(named, { query: 'chair' }))).toEqual([
      'chair',
      'desk-chair',
      'chair-cushion',
      'high-chair',
      'stool',
    ])
    // the English name counts as much as the localised one
    expect(ids(search(named, { query: 'bar stool' }))).toEqual(['stool'])
    expect(ids(search(named, { query: 'tabouret' }))[0]).toBe('stool')
    // and the agents' search lists them so too, before its limit
    expect(searchCatalogueForAgent(named, 'chair', 1).map((hit) => hit.id)).toEqual(['chair'])
  })

  it('names first changes only the order of the models', () => {
    const expected: [query: string, found: string[]][] = [
      ['chair', ['desk-chair', 'chair-cushion', 'chair', 'high-chair', 'stool']],
      ['seat', ['chair']],
      ['desk chair', ['desk-chair']],
      ['a chair', ['chair-cushion']],
      ['zzz', []],
    ]
    for (const [query, found] of expected)
      expect(new Set(ids(search(named, { query }))), query).toEqual(new Set(found))
  })
})

describe('search in any language', () => {
  it('with a French interface the model library finds models for a Chinese word', async () => {
    provideSearchLexicon(lexicon)
    // a French catalogue keeps its English names and tags for matching
    const french: ModelCatalogue = {
      ...catalogue,
      models: catalogue.models.map((entry) => ({
        ...entry,
        name: `fr ${entry.id}`,
        tags: [],
        en: { name: entry.name, tags: entry.tags },
      })),
    }
    expect(search(french, { query: '椅子' })).toEqual([])
    const positions = await queryPositions('椅子', 'fr')
    expect(ids(search(french, { query: '椅子', positions }))).toEqual(
      ids(search(catalogue, { query: 'chair' })),
    )
  })

  it("a cross-language hit comes after the hits of the query's own words", () => {
    expect(ids(search(catalogue, { query: 'apple', positions: [['apple', 'seat']] }))).toEqual([
      'kenney-food-apple',
      'kenney-furniture-armchair',
      'kenney-furniture-desk-chair',
    ])
    // the filters still apply
    expect(
      ids(search(catalogue, { query: 'apple', category: 'food', positions: [['apple', 'seat']] })),
    ).toEqual(['kenney-food-apple'])
  })
})

describe('search for agents', () => {
  it('an agent search answers id, name, category, size and triangles, best first, within the limit', async () => {
    expect(searchCatalogueForAgent(catalogue, 'chair', 2)).toEqual([
      {
        id: 'kenney-furniture-desk-chair',
        name: 'Desk chair',
        category: 'furniture',
        size: [1, 1, 1],
        triangles: 1,
      },
      {
        id: 'polyhaven-arm-chair-01',
        name: 'Arm Chair 01',
        category: 'furniture',
        size: [1, 1, 1],
        triangles: 1,
      },
    ])
    expect(
      searchCatalogueForAgent(catalogue, { query: 'chair', source: 'polyhaven' }).map((h) => h.id),
    ).toEqual(['polyhaven-arm-chair-01', 'polyhaven-seat-cushion'])
    expect(searchCatalogueForAgent(catalogue, 'nothing like this')).toEqual([])
    expect(searchCatalogueForAgent(catalogue, '', 1000)).toHaveLength(catalogue.models.length)
    // the real catalogue, loaded on use
    const hits = await searchForAgent('chair', 5)
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.length).toBeLessThanOrEqual(5)
    expect(Object.keys(hits[0]!).sort()).toEqual(['category', 'id', 'name', 'size', 'triangles'])
  })

  // second review of names first: a query's own language loads that catalogue
  it("an agent's query in a language searches that language's names", async () => {
    const [hit] = await searchForAgent({ query: 'Bol en grès', lang: 'fr' }, 1)
    expect(hit).toMatchObject({ id: 'gladoffice-originals-stoneware-bowl', name: 'Bol en grès' })
  })
})
