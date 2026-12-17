// SPDX-License-Identifier: Apache-2.0
// Tags and search words (docs/spec/music-library.md, Tags; Library view › Search).
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { LibraryCatalog, LibraryPiece, LibrarySearchData, LibraryTerms } from '../src/catalog'
import { withSearchTags } from '../src/catalog'
import { facetCounts, filterPieces } from '../src/facets'
import { LibraryFiles } from '../src/files'
import { queryLibrary } from '../src/query'
import { buildSearchIndex, queryTerms, searchPieces, splitWord } from '../src/search'
import { en } from '../src/strings'
import { STYLE_TAGS, TAGS, isGameTag, pieceTags } from '../src/tags'
import { decodeLibraryView, encodeLibraryView, DEFAULT_VIEW } from '../src/url'
import { readIndex } from '../scripts/library-files'
import { labelProblems, labelled } from '../scripts/tags'
import { termsProblems } from '../scripts/terms'

const at = (path: string) => new URL(`../library/${path}`, import.meta.url)
const read = <T>(path: string) => JSON.parse(readFileSync(at(path), 'utf8')) as T
const search = read<LibrarySearchData>('search.json')
const { descriptions } = search
// the pieces with their tags, as the view and the agent search see them (Served files)
const catalog = withSearchTags(read<LibraryCatalog>('catalog.json'), search)
// the main library and the video scores' shard, which `catalog.json` alone leaves out
const library = readIndex(fileURLToPath(at(''))).catalog
const termsOf = (lang: string) => read<LibraryTerms>(`terms/${lang}.json`)
const english = (key: string) => (key in en ? [en[key as keyof typeof en]] : [])
const index = buildSearchIndex(catalog, { labels: english, descriptions, terms: [termsOf('en')] })
const byId = new Map(catalog.pieces.map((piece) => [piece.id, piece]))
const styleOf = (id: string) => byId.get(id)!.style

const piece = (id: string, style: string, tags?: string[]): LibraryPiece => ({
  id,
  name: id,
  style,
  author: 0,
  moods: ['calm'],
  uses: ['game'],
  ...(tags ? { tags } : {}),
  instruments: ['piano'],
  loop: false,
  bpm: 100,
  seconds: 60,
  key: 'C major',
  meter: '4/4',
  bytes: 1,
})
const small: LibraryCatalog = {
  license: 'CC0',
  version: 1,
  authors: ['GPT 6 Astra high'],
  nameLangs: [],
  styles: [
    {
      id: 'game-adventure',
      name: 'Fantasy adventure (game)',
      group: 'game',
      region: null,
      places: [],
    },
    { id: 'lofi', name: 'Lo-fi', group: 'background', region: null, places: [] },
  ],
  pieces: [
    piece('field-1', 'game-adventure'),
    piece('field-2', 'game-adventure'),
    piece('lost', 'lofi', ['game-over', 'sad']),
    piece('wedding', 'lofi', ['wedding', 'romantic']),
  ],
}

describe('tags', () => {
  it("a style's tags come with every piece of the style", () => {
    expect(pieceTags('game-adventure')).toEqual(['game-overworld', 'fantasy'])
    expect(pieceTags('game-adventure', ['rpg', 'fantasy', 'nonsense'])).toEqual([
      'rpg',
      'fantasy',
      'game-overworld',
    ])
    for (const [style, tags] of Object.entries(STYLE_TAGS))
      for (const tag of tags) expect(TAGS.has(tag), `${style}: ${tag}`).toBe(true)
    for (const entry of library.pieces)
      for (const tag of STYLE_TAGS[entry.style] ?? []) expect(entry.tags, entry.id).toContain(tag)
  })

  it('every catalogue tag is in the vocabulary', () => {
    for (const entry of library.pieces)
      for (const tag of entry.tags ?? []) expect(TAGS.has(tag), `${entry.id}: ${tag}`).toBe(true)
  })

  it('every terms key names a tag or a dictionary value, and every tag has an English label', () => {
    for (const name of readdirSync(at('terms'))) {
      const lang = name.replace(/\.json$/, '')
      const terms = termsOf(lang)
      expect(termsProblems(terms, lang)).toEqual([])
      for (const key of Object.keys(terms))
        if (!key.startsWith('tag_')) expect(key in en, `${lang}: ${key}`).toBe(true)
    }
    for (const tag of TAGS.keys()) expect(termsOf('en')[`tag_${tag}`]?.[0]).toBeTruthy()
    // zh-TW is generated from zh
    expect(Object.keys(termsOf('zh-TW'))).toEqual(Object.keys(termsOf('zh')))
  })

  it('a labelled batch is checked before it is applied, and adds uses without removing any', () => {
    const ids = new Set(['a'])
    expect(labelProblems({ id: 'a', tags: ['game-boss', 'rpg'], addUses: ['video'] }, ids)).toEqual(
      [],
    )
    expect(labelProblems({ id: 'b', tags: ['boss'], addUses: ['cinema'] }, ids)).toEqual([
      'b: no such piece',
      'b: unknown tag boss',
      'b: unknown use cinema',
    ])
    const entry = labelled(piece('a', 'lofi', ['sad']), {
      id: 'a',
      tags: ['wedding'],
      addUses: ['video', 'game'],
    })
    expect(entry.tags).toEqual(['wedding'])
    expect(entry.uses).toEqual(['game', 'video'])
  })

  it('the Games filter is a tag facet that combines with the others and has its own address', () => {
    expect(isGameTag('game-boss')).toBe(true)
    expect(isGameTag('rpg')).toBe(true)
    expect(isGameTag('wedding')).toBe(false)
    const counts = facetCounts(small, {}, 'tag')
    expect(counts.get('game-overworld')).toBe(2)
    expect(counts.get('wedding')).toBe(1)
    expect(filterPieces(small, { tag: ['game-over', 'wedding'] }).map((p) => p.id)).toEqual([
      'lost',
      'wedding',
    ])
    expect(filterPieces(small, { tag: ['fantasy'], style: ['lofi'] })).toEqual([])
    const view = { ...DEFAULT_VIEW, tag: ['game-boss', 'cute'] }
    expect(encodeLibraryView(view)).toBe('tag=cute,game-boss')
    expect(decodeLibraryView('tag=game-boss,cute').tag).toEqual(['cute', 'game-boss'])
  })
})

describe('search words', () => {
  it("a style's search words and id find its pieces", () => {
    for (const [query, style] of [
      ['corporate', 'corporate'],
      ['tech', 'light-electronic'],
      ['8-bit', 'chiptune'],
      ['chinese new year', 'chinese-festive'],
      ['xmas', 'holiday'],
    ] as const) {
      const found = searchPieces(index, query)
      expect(found.length, query).toBeGreaterThan(0)
      expect(styleOf(found[0]!), query).toBe(style)
    }
  })

  it("a tag's words find the pieces with the tag, in English and in the interface language", () => {
    const zh = termsOf('zh')
    const chinese = buildSearchIndex(small, { labels: english, terms: [termsOf('en'), zh] })
    const english_ = buildSearchIndex(small, { labels: english, terms: [termsOf('en')] })
    expect(searchPieces(english_, 'bridal')).toEqual(['wedding'])
    expect(searchPieces(english_, 'love')).toEqual(['wedding'])
    expect(searchPieces(english_, 'melancholy')).toEqual(['lost'])
    expect(searchPieces(chinese, zh['tag_wedding']![0]!)).toEqual(['wedding'])
    expect(searchPieces(chinese, 'bridal')).toEqual(['wedding'])
  })

  it('a query said together in a field ranks first', () => {
    const tagged = buildSearchIndex(small, { labels: english, terms: [termsOf('en')] })
    // "over" starts "overworld" too; the piece tagged game over comes first
    expect(searchPieces(tagged, 'game over')[0]).toBe('lost')
  })

  it('filler words are dropped while another word is left', () => {
    expect(queryTerms(index, 'study music for a video')).toEqual(['study', 'video'])
    expect(queryTerms(index, 'music')).toEqual(['music'])
    expect(searchPieces(index, 'study music')).toEqual(searchPieces(index, 'study'))
  })

  it('a run of Chinese is split into the words the library knows', () => {
    const known = new Set(['游戏', '战斗', '钢琴'])
    expect(splitWord('游戏战斗', known)).toEqual(['游戏', '战斗'])
    expect(splitWord('伤感钢琴', known)).toEqual(['伤感', '钢琴'])
    expect(splitWord('boss战', known)).toEqual(['boss', '战'])
    expect(splitWord('战斗', known)).toEqual(['战斗'])
    expect(splitWord('dungeon', known)).toEqual(['dungeon'])
  })

  it('the agent search filters by tag and answers with the tags', async () => {
    const files = new LibraryFiles(
      async (url) => new Response(readFileSync(at(url.split('/library/')[1]!))),
    )
    const found = await queryLibrary(files, 'en', { tag: ['pixel'], limit: 500 })
    expect(found.total).toBeGreaterThan(0)
    for (const entry of found.pieces) expect(entry.tags).toContain('pixel')
    const words = await queryLibrary(files, 'zh', { query: '春节', limit: 500 })
    expect(words.pieces.map((p) => p.style)).toContain('chinese-festive')
  })
})
