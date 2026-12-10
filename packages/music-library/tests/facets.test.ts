// SPDX-License-Identifier: Apache-2.0
// Facets and filters (docs/spec/music-library.md, Facets and Library view).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { styleLabelKey, type LibraryCatalog, type LibraryPiece } from '../src/catalog'
import {
  facetCounts,
  filterPieces,
  formatLength,
  lengthBand,
  modeOf,
  resolveStyles,
  tempoBand,
  valuesOf,
  styleMap,
} from '../src/facets'
import { STYLE_PLACES } from '../src/places'
import { en } from '../src/strings'

const real = JSON.parse(
  readFileSync(new URL('../library/catalog.json', import.meta.url), 'utf8'),
) as LibraryCatalog

const piece = (id: string, values: Partial<LibraryPiece>): LibraryPiece => ({
  id,
  name: id,
  style: 'lofi',
  author: 0,
  moods: [],
  uses: [],
  instruments: [],
  loop: false,
  bpm: 100,
  seconds: 60,
  key: 'C major',
  meter: '4/4',
  bytes: 1,
  ...values,
})
const catalog: LibraryCatalog = {
  license: 'Apache-2.0',
  version: 1,
  authors: ['GPT 6 Astra high'],
  nameLangs: [],
  styles: [
    { id: 'lofi', name: 'Lo-fi', group: 'background', region: null, places: [] },
    {
      id: 'celtic',
      name: 'Celtic',
      group: 'world',
      region: 'europe',
      places: ['ireland', 'scotland'],
    },
    { id: 'samba', name: 'Samba', group: 'world', region: 'latin-america', places: ['brazil'] },
  ],
  pieces: [
    piece('a', { moods: ['warm', 'calm'], uses: ['study'], bpm: 70, seconds: 20, loop: true }),
    piece('b', { moods: ['warm'], uses: ['video'], bpm: 100, seconds: 90, style: 'celtic' }),
    piece('c', {
      moods: ['bright'],
      uses: ['video', 'ad'],
      bpm: 128,
      seconds: 200,
      style: 'samba',
    }),
    piece('d', { moods: ['calm'], uses: ['study'], bpm: 119, seconds: 45, style: 'celtic' }),
  ],
}
const ids = (pieces: LibraryPiece[]) => pieces.map((p) => p.id)

describe('facets', () => {
  it('tempo bands: slow below 80, medium 80 to 119, fast from 120 BPM', () => {
    expect([40, 79, 79.9, 80, 119, 119.5, 120, 200].map(tempoBand)).toEqual([
      'slow',
      'slow',
      'slow',
      'medium',
      'medium',
      'medium',
      'fast',
      'fast',
    ])
  })

  it('length bands: below 30 s, 30 to 60 s, up to 3 min, longer', () => {
    expect([5, 29.9, 30, 60, 60.1, 180, 180.1, 600].map(lengthBand)).toEqual([
      'short',
      'short',
      'medium',
      'medium',
      'long',
      'long',
      'extended',
      'extended',
    ])
    expect(formatLength(67.2)).toBe('1:07')
    expect(modeOf('F# minor')).toBe('minor')
    expect(modeOf('Bb major')).toBe('major')
  })

  it('filters combine with AND across facets and OR within one', () => {
    expect(ids(filterPieces(catalog, {}))).toEqual(['a', 'b', 'c', 'd'])
    expect(ids(filterPieces(catalog, { mood: ['warm', 'bright'] }))).toEqual(['a', 'b', 'c'])
    expect(ids(filterPieces(catalog, { mood: ['warm', 'bright'], use: ['video'] }))).toEqual([
      'b',
      'c',
    ])
    expect(ids(filterPieces(catalog, { tempo: ['slow', 'fast'] }))).toEqual(['a', 'c'])
    expect(ids(filterPieces(catalog, { length: ['medium'], use: ['study'] }))).toEqual(['d'])
    expect(ids(filterPieces(catalog, { loop: ['loop'] }))).toEqual(['a'])
    expect(ids(filterPieces(catalog, { place: ['ireland'] }))).toEqual(['b', 'd'])
    // the left column: a group, a region or a style
    expect(resolveStyles(catalog, ['world'])).toEqual(['celtic', 'samba'])
    expect(resolveStyles(catalog, ['europe'])).toEqual(['celtic'])
    expect(
      ids(filterPieces(catalog, { style: resolveStyles(catalog, ['latin-america']) })),
    ).toEqual(['c'])
  })

  it("a value's count follows the other facets", () => {
    const selection = { mood: ['warm'], use: ['video'] }
    // moods counted with the use filter only: b (warm), c (bright)
    expect(Object.fromEntries(facetCounts(catalog, selection, 'mood'))).toEqual({
      warm: 1,
      bright: 1,
    })
    // uses counted with the mood filter only: a (study), b (video)
    expect(Object.fromEntries(facetCounts(catalog, selection, 'use'))).toEqual({
      study: 1,
      video: 1,
    })
    expect(Object.fromEntries(facetCounts(catalog, {}, 'place'))).toEqual({
      ireland: 2,
      scotland: 2,
      brazil: 1,
    })
  })

  it('Author discovers model names and groups human composers with counts following other filters', () => {
    const data: LibraryCatalog = {
      ...catalog,
      authors: ['New Model xhigh', 'A Human', 'Another Model', 'Another Human'],
      pieces: [
        piece('a', { author: 0, moods: ['calm'] }),
        piece('b', { author: 1, collection: 'classical', moods: ['calm'] }),
        piece('c', { author: 2, moods: ['bright'] }),
        piece('d', { author: 3, collection: 'classical', moods: ['bright'] }),
      ],
    }
    expect(Object.fromEntries(facetCounts(data, {}, 'author'))).toEqual({
      'New Model': 1,
      'not-ai': 2,
      'Another Model': 1,
    })
    const selected = { author: ['not-ai', 'New Model'], mood: ['calm'] }
    expect(ids(filterPieces(data, selected))).toEqual(['a', 'b'])
    expect(Object.fromEntries(facetCounts(data, selected, 'author'))).toEqual({
      'New Model': 1,
      'not-ai': 1,
    })
    expect(ids(filterPieces(data, selected, data.pieces.slice(1)))).toEqual(['b'])
    expect(Object.fromEntries(facetCounts(data, {}, 'author', data.pieces.slice(2)))).toEqual({
      'Another Model': 1,
      'not-ai': 1,
    })
  })

  it("the author facet groups a model's efforts into one value", () => {
    const data: LibraryCatalog = {
      ...catalog,
      authors: ['Claude Fable 5.2 medium', 'Claude Fable 5.2 high', 'Antigravity Neon xhigh'],
      pieces: [piece('a', { author: 0 }), piece('b', { author: 1 }), piece('c', { author: 2 })],
    }
    expect(Object.fromEntries(facetCounts(data, {}, 'author'))).toEqual({
      'Claude Fable 5.2': 2,
      'Antigravity Neon': 1,
    })
    expect(ids(filterPieces(data, { author: ['Claude Fable 5.2'] }))).toEqual(['a', 'b'])
    expect(ids(filterPieces(data, { author: ['Antigravity Neon'] }))).toEqual(['c'])
  })

  it('every world style names its places', () => {
    for (const style of real.styles.filter((s) => s.group === 'world' && s.id !== 'tropical-house'))
      expect(style.places.length, style.id).toBeGreaterThan(0)
    for (const style of real.styles) expect(style.places).toEqual(STYLE_PLACES[style.id] ?? [])
    expect(new Set(real.styles.map((s) => s.region)).size).toBeGreaterThan(8)
  })

  it('Classical masterpieces have exclusive styles and never appear in original-music categories', () => {
    const classical = filterPieces(real, { collection: ['classical'] })
    expect(classical.map((p) => p.id)).toContain('classical-pachelbel-canon')
    // Every classical import belongs to a style in its own category.
    expect(classical.every((p) => p.id.startsWith('classical-'))).toBe(true)
    expect(classical.find((p) => p.id === 'classical-pachelbel-canon')!.style).toBe(
      'classical:baroque',
    )
    expect(filterPieces(real, { style: resolveStyles(real, ['classical']) })).toEqual(classical)
    for (const group of ['background', 'other', 'game', 'world']) {
      const found = filterPieces(real, { style: resolveStyles(real, [group]) })
      expect(
        found.some((p) => p.collection === 'classical'),
        group,
      ).toBe(false)
    }
    const original = real.styles.find((s) => s.id === 'baroque')!
    const period = real.styles.find((s) => s.id === 'classical:baroque')!
    expect(period).toMatchObject({ name: 'Baroque (c. 1600–1750)', group: 'classical' })
    expect(original.name).toBe('Baroque and classical')
    // A baroque-style piece composed for the library is not in it.
    const composed = real.pieces.filter(
      (p) => p.style === 'baroque' && !p.id.startsWith('classical-'),
    )
    expect(composed.length).toBeGreaterThan(0)
    for (const p of composed) expect(p.collection).toBeUndefined()
    expect(facetCounts(real, {}, 'collection').get('classical')).toBe(classical.length)
  })

  it('every facet value in the catalogue has an English label', () => {
    const styles = styleMap(real)
    const missing: string[] = []
    const need = (key: string) => {
      if (!(key in en)) missing.push(key)
    }
    for (const style of real.styles) {
      need(styleLabelKey(style))
      need(style.group === 'classical' ? 'collection_classical' : `group_${style.group}`)
      if (style.region) {
        need(`region_${style.region}`)
        need(`regionPeople_${style.region}`)
      }
      for (const place of style.places) {
        need(`place_${place}`)
        need(`people_${place}`)
      }
    }
    for (const p of real.pieces) {
      for (const mood of p.moods) need(`mood_${mood}`)
      for (const use of p.uses) need(`use_${use}`)
      for (const instrument of p.instruments) need(`instrument_${instrument}`)
      need(`tempo_${valuesOf(p, 'tempo', styles)[0]}`)
      need(`length_${valuesOf(p, 'length', styles)[0]}`)
      need(`mode_${modeOf(p.key)}`)
      for (const collection of valuesOf(p, 'collection', styles)) need(`collection_${collection}`)
    }
    expect([...new Set(missing)]).toEqual([])
    // and every place the table names has its labels
    for (const place of new Set(Object.values(STYLE_PLACES).flat())) {
      expect(en, place).toHaveProperty(`place_${place}`)
      expect(en, place).toHaveProperty(`people_${place}`)
    }
  })
})
