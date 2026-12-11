// SPDX-License-Identifier: Apache-2.0
// Moods (docs/spec/music-library.md, Moods).
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { LibraryCatalog, LibrarySearchData, LibraryTerms } from '../src/catalog'
import { withSearchTags } from '../src/catalog'
import { LibraryFiles } from '../src/files'
import { MOODS, MOOD_ALIASES, MOOD_TAGS, canonicalMood, moodTags, pieceMoods } from '../src/moods'
import { queryLibrary } from '../src/query'
import { buildSearchIndex, searchPieces } from '../src/search'
import { en } from '../src/strings'
import { TAGS } from '../src/tags'
import { decodeLibraryView } from '../src/url'
import { readIndex, withTags } from '../scripts/library-files'

const at = (path: string) => new URL(`../library/${path}`, import.meta.url)
const read = <T>(path: string) => JSON.parse(readFileSync(at(path), 'utf8')) as T
const catalog = read<LibraryCatalog>('catalog.json')
/** the main library and its shards (Served files, `video/`), as the agent search reads them */
const library = readIndex(fileURLToPath(at(''))).catalog

/** the 98 words of the first catalogue (2026-11-19) */
const OLD_WORDS =
  'adventurous airy alert assertive bittersweet bold bouncy breezy bright brooding buoyant calm charming cheeky cheerful clear confident content contented cool cozy curious dark delicate determined dramatic dreamy driving easygoing elegant enchanted energetic epic exciting festive floating flowing focused friendly fun gentle graceful groovy grounded happy heroic hopeful intimate intriguing jaunty joyful light lively luminous lyrical mellow mysterious nimble nocturnal nostalgic open ordered patient peaceful playful poised polished quiet quirky radiant reflective relaxed resolute restless retro serene settled sleek smooth soaring sociable soft soulful spacious spirited steady sunny tender tense thoughtful triumphant unhurried uplifting warm welcoming wintry wistful wonder'.split(
    ' ',
  )

describe('moods', () => {
  it('every old mood word has a place and the catalogue uses only the vocabulary', () => {
    expect(OLD_WORDS).toHaveLength(98)
    for (const word of OLD_WORDS) expect(canonicalMood(word) ?? MOOD_TAGS[word]).toBeTruthy()
    for (const mood of Object.values(MOOD_ALIASES)) expect(MOODS).toContain(mood)
    for (const tag of Object.values(MOOD_TAGS)) expect(TAGS.has(tag)).toBe(true)
    for (const word of Object.keys(MOOD_ALIASES)) expect(MOODS).not.toContain(word)
    expect(MOODS.length).toBeGreaterThanOrEqual(30)
    expect(MOODS.length).toBeLessThanOrEqual(45)
    const used = new Set(library.pieces.flatMap((piece) => piece.moods))
    expect([...used].sort()).toEqual([...MOODS].sort())
    for (const piece of library.pieces) expect(piece.moods.length).toBeGreaterThan(0)
    const classical = new URL('../classical/', import.meta.url)
    for (const name of readdirSync(classical)) {
      if (!name.endsWith('.json') || name.endsWith('.repairs.json') || name === 'scores.json')
        continue
      const meta = JSON.parse(readFileSync(new URL(name, classical), 'utf8')) as {
        moods: string[]
      }
      for (const mood of meta.moods) expect(MOODS, name).toContain(mood)
    }
  })

  it("a piece's moods map to the vocabulary in order, each once, and old words of a tag become the tag", () => {
    expect(pieceMoods(['Peaceful', 'calm', 'serene', 'warm'])).toEqual(['calm', 'warm'])
    expect(pieceMoods(['tense', 'mysterious', 'wintry'])).toEqual(['tense', 'mysterious'])
    expect(moodTags(['tense', 'wintry', 'nocturnal'])).toEqual(['winter', 'night'])
    const entry = withTags({
      ...catalog.pieces.find((piece) => !piece.collection)!,
      moods: ['joyful', 'nocturnal'],
      tags: ['party'],
    })
    expect(entry.moods).toEqual(['happy'])
    expect(entry.tags).toEqual(expect.arrayContaining(['party', 'night']))
  })

  it('every mood has a dictionary label and no other mood key is left', () => {
    const keys = Object.keys(en).filter((key) => key.startsWith('mood_'))
    expect(keys.sort()).toEqual(MOODS.map((mood) => `mood_${mood}`).sort())
    const terms = read<LibraryTerms>('terms/en.json')
    for (const key of Object.keys(terms))
      if (key.startsWith('mood_')) expect(MOODS).toContain(key.slice(5))
  })

  it('an old mood word finds the pieces of its mood', () => {
    const search = read<LibrarySearchData>('search.json')
    const { descriptions } = search
    // a search reads the tags from search.json (Served files)
    const catalog = withSearchTags(read<LibraryCatalog>('catalog.json'), search)
    const labels = (key: string) => (key in en ? [en[key as keyof typeof en]] : [])
    const index = buildSearchIndex(catalog, {
      labels,
      descriptions,
      terms: [read<LibraryTerms>('terms/en.json')],
    })
    const ids = new Set(searchPieces(index, 'peaceful'))
    for (const piece of catalog.pieces)
      if (piece.moods.includes('calm')) expect(ids.has(piece.id)).toBe(true)
    const wintry = new Set(searchPieces(index, 'wintry'))
    for (const piece of catalog.pieces)
      if (piece.tags?.includes('winter')) expect(wintry.has(piece.id)).toBe(true)
  })

  it('an old mood in the address or the agent filter names its mood or tag', async () => {
    const view = decodeLibraryView('mood=peaceful,warm,wintry')
    expect(view.mood).toEqual(['calm', 'warm'])
    expect(view.tag).toEqual(['winter'])
    const files = new LibraryFiles(
      async (url) => new Response(readFileSync(at(url.split('/library/')[1]!))),
    )
    const found = await queryLibrary(files, 'en', { mood: ['Serene'], limit: 2000 })
    expect(found.total).toBe(library.pieces.filter((p) => p.moods.includes('calm')).length)
    const tagged = await queryLibrary(files, 'en', { mood: ['wintry'], limit: 2000 })
    expect(tagged.total).toBeGreaterThan(0)
    for (const entry of tagged.pieces) expect(entry.tags).toContain('winter')
  })
})
