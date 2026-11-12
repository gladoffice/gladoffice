// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  search,
  searchCatalogueForAgent,
  searchForAgent,
  type ModelCatalogue,
  type ModelEntry,
} from '../src/index'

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
})
