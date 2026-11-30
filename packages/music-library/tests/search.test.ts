// SPDX-License-Identifier: Apache-2.0
// Search (docs/spec/music-library.md, Library view › Search) over the real catalogue.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { provideSearchLexicon, queryPositions } from '@gladoffice/platform/search-lexicon'
import type { LibraryCatalog, LibrarySearchData } from '../src/catalog'
import { buildSearchIndex, normalize, searchPieces, type SearchTexts } from '../src/search'
import { en } from '../src/strings'

const read = <T>(path: string) =>
  JSON.parse(readFileSync(new URL(`../library/${path}`, import.meta.url), 'utf8')) as T
const catalog = read<LibraryCatalog>('catalog.json')
const { descriptions } = read<LibrarySearchData>('search.json')
const english = (key: string) => (key in en ? [en[key as keyof typeof en]] : [])
const texts: SearchTexts = { labels: english, descriptions }
const index = buildSearchIndex(catalog, texts)
const byId = new Map(catalog.pieces.map((piece) => [piece.id, piece]))
// the template lexicon's concepts for these words, as `@gladoffice/templates/lexicon` gives them
// (its own test, src/lexicon.test.ts); this package does not reach templates
const LEXICON: Record<string, string[]> = { 钢琴: ['piano'], musique: ['music'] }
const lexicon = async () => ({
  expandQuery: async (query: string) =>
    query.split(/\s+/).map((word) => ({ concepts: [word, ...(LEXICON[word] ?? [])] })),
})
const styleOf = (id: string) => catalog.styles.find((s) => s.id === byId.get(id)!.style)!

describe('search', () => {
  it('search matches names, descriptions, tags and places', () => {
    const first = catalog.pieces[0]!
    expect(searchPieces(index, first.name)[0]).toBe(first.id)
    // a word only the description has
    const description = descriptions[first.id]!
    const word = description.split(/\W+/).find((w) => w.length > 6)!
    expect(searchPieces(index, word)).toContain(first.id)
    // a mood, a use and an instrument label
    for (const id of searchPieces(index, 'nostalgic'))
      expect(byId.get(id)!.moods.includes('nostalgic') || /nostalgi/i.test(descriptions[id]!)).toBe(
        true,
      )
    expect(searchPieces(index, 'podcast').length).toBeGreaterThan(50)
    expect(searchPieces(index, 'electric piano').length).toBeGreaterThan(50)
    // no match at all
    expect(searchPieces(index, 'zzqx')).toEqual([])
    // an empty query keeps the catalogue order
    expect(searchPieces(index, '  ')).toEqual(catalog.pieces.map((p) => p.id))
  })

  it('search finds Chinese, Japanese, Korean, Irish and Brazilian music', () => {
    const cases: [string, string][] = [
      ['Chinese', 'china'],
      ['Japanese', 'japan'],
      ['Korean', 'korea'],
      ['Irish', 'ireland'],
      ['Brazilian', 'brazil'],
      ['Mexican', 'mexico'],
      ['Spanish', 'spain'],
      ['Scottish', 'scotland'],
    ]
    for (const [query, place] of cases) {
      const found = searchPieces(index, query)
      const expected = catalog.pieces.filter((p) =>
        catalog.styles.find((s) => s.id === p.style)!.places.includes(place),
      )
      expect(found.length, query).toBeGreaterThanOrEqual(expected.length)
      // the place's own pieces rank before pieces that only mention the word
      expect(new Set(found.slice(0, expected.length)), query).toEqual(
        new Set(expected.map((p) => p.id)),
      )
    }
    expect(searchPieces(index, 'brazil').map((id) => styleOf(id).id)).toContain('samba')
    expect(searchPieces(index, 'brazil').map((id) => styleOf(id).id)).toContain('bossa-nova')
  })

  it('search needs every word and ranks names first', () => {
    const celtic = searchPieces(index, 'irish')
    const celticCalm = searchPieces(index, 'irish calm')
    expect(celticCalm.length).toBeLessThan(celtic.length)
    for (const id of celticCalm) expect(celtic).toContain(id)
    // the start of a word matches; the middle of one does not
    expect(searchPieces(index, 'brazi').length).toBeGreaterThan(0)
    expect(searchPieces(index, 'razil')).toEqual([])
    // accents and case are ignored
    expect(normalize('Café  Crème!')).toBe('cafe creme')
    // a word of a piece's name ranks it above pieces with the word in their descriptions
    const word = ['rain', 'window', 'lantern', 'river', 'garden', 'moon'].find((w) =>
      searchPieces(index, w).some((id) => !new RegExp(`\\b${w}`, 'i').test(byId.get(id)!.name)),
    )!
    const results = searchPieces(index, word)
    const inName = (id: string) => new RegExp(`\\b${word}`, 'i').test(byId.get(id)!.name)
    const lastNamed = results.length - 1 - [...results].reverse().findIndex(inName)
    const firstOther = results.findIndex((id) => !inName(id))
    expect(lastNamed).toBeGreaterThanOrEqual(0)
    expect(lastNamed).toBeLessThan(firstOther)
  })

  it('search in the interface language matches its labels and names', () => {
    const zh: Record<string, string> = {
      place_china: '中国',
      people_china: '中国',
      mood_warm: '温暖',
    }
    const first = catalog.pieces[0]!
    const localized = buildSearchIndex(catalog, {
      labels: (key) => [...english(key), ...(zh[key] ? [zh[key]] : [])],
      descriptions,
      names: { [first.id]: ['晨光小曲', '一段安静的曲子'] },
    })
    const chinese = searchPieces(localized, '中国')
    expect(chinese).toEqual(searchPieces(index, 'china'))
    // a word in a script without spaces matches anywhere
    expect(searchPieces(localized, '小曲')).toEqual([first.id])
    expect(searchPieces(localized, '安静')).toEqual([first.id])
    expect(searchPieces(localized, '温暖').length).toBe(
      catalog.pieces.filter((p) => p.moods.includes('warm')).length,
    )
    // English keeps working under another interface language
    expect(searchPieces(localized, 'Chinese')).toEqual(searchPieces(index, 'Chinese'))
  })

  it('with a French interface the music library finds pieces for a Chinese word', async () => {
    provideSearchLexicon(lexicon)
    const piano = searchPieces(index, 'piano')
    expect(piano.length).toBeGreaterThan(10)
    expect(searchPieces(index, '钢琴')).toEqual([])
    expect(searchPieces(index, '钢琴', await queryPositions('钢琴', 'fr'))).toEqual(piano)
    // filler words stay out, in any language ("musique" is "music")
    expect(searchPieces(index, 'musique 钢琴', await queryPositions('musique 钢琴', 'fr'))).toEqual(
      piano,
    )
  })

  it("a cross-language hit comes after the hits of the query's own words", () => {
    const own = searchPieces(index, 'nostalgic')
    const piano = searchPieces(index, 'piano')
    const extra = piano.filter((id) => !own.includes(id))
    expect(own.length).toBeGreaterThan(0)
    expect(extra.length).toBeGreaterThan(0)
    expect(searchPieces(index, 'nostalgic', [['nostalgic', 'piano']])).toEqual([...own, ...extra])
    // no positions: as before
    expect(searchPieces(index, 'nostalgic', [])).toEqual(own)
  })
})
