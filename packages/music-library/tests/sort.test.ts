// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { LibraryCatalog, LibraryPiece } from '../src/catalog'
import { LibraryFiles } from '../src/files'
import { queryLibrary } from '../src/query'
import { sortPieces } from '../src/sort'

const piece = (id: string, fields: Partial<LibraryPiece> = {}): LibraryPiece => ({
  id,
  name: id,
  style: 'piano',
  author: 0,
  moods: ['calm'],
  uses: ['study'],
  instruments: ['piano'],
  loop: false,
  bpm: 100,
  seconds: 60,
  key: 'C major',
  meter: '4/4',
  bytes: 100,
  ...fields,
})
const catalog: LibraryCatalog = {
  license: 'CC0',
  version: 1,
  authors: ['Zed', 'Anna'],
  nameLangs: ['sv'],
  styles: [{ id: 'piano', name: 'Piano', group: 'background', region: null, places: [] }],
  pieces: [
    piece('a', { name: 'Moon', popularity: 20, seconds: 80 }),
    piece('b', { name: 'Moon dance', author: 1, popularity: 90, bpm: 80 }),
    piece('c', { name: 'Quiet', author: 1, popularity: 90, bpm: 80, seconds: 30 }),
    piece('d', { name: 'Moon song', moods: ['bright'], seconds: 30 }),
  ],
}
const ids = (pieces: LibraryPiece[]) => pieces.map((p) => p.id)

describe('library sorting', () => {
  it('sort orders popularity, author, length and tempo with category-order ties', () => {
    const input = [...catalog.pieces].reverse()
    expect(ids(sortPieces(catalog, input, 'popularity', 'en'))).toEqual(['b', 'c', 'a', 'd'])
    expect(ids(sortPieces(catalog, input, 'author', 'en'))).toEqual(['b', 'c', 'a', 'd'])
    expect(ids(sortPieces(catalog, input, 'length', 'en'))).toEqual(['c', 'd', 'b', 'a'])
    expect(ids(sortPieces(catalog, input, 'tempo', 'en'))).toEqual(['b', 'c', 'a', 'd'])
    expect(ids(input)).toEqual(['d', 'c', 'b', 'a'])
    expect(ids(catalog.pieces)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('Name sorts displayed names with the interface language collation', () => {
    const names: Record<string, [string, string]> = {
      a: ['Örn', ''],
      b: ['Zebra', ''],
      c: ['Älg', ''],
    }
    const input = catalog.pieces.slice(0, 3)
    expect(ids(sortPieces(catalog, input, 'name', 'de', names))).toEqual(['c', 'a', 'b'])
    expect(ids(sortPieces(catalog, input, 'name', 'sv', names))).toEqual(['b', 'c', 'a'])
    expect(ids(sortPieces(catalog, input, 'name', 'en'))).toEqual(['a', 'b', 'c'])
  })

  it('Default preserves search relevance while explicit sorts use category-order ties', () => {
    const relevance = [catalog.pieces[2]!, catalog.pieces[1]!, catalog.pieces[0]!]
    expect(ids(sortPieces(catalog, relevance, 'default', 'en'))).toEqual(['c', 'b', 'a'])
    expect(ids(sortPieces(catalog, relevance, 'popularity', 'en'))).toEqual(['b', 'c', 'a'])
  })

  it('agent sorting follows search and filters before applying the limit', async () => {
    const files = new LibraryFiles(
      async (url) =>
        new Response(
          JSON.stringify(
            url.endsWith('catalog.json')
              ? catalog
              : url.endsWith('search.json')
                ? { license: 'CC0', descriptions: { c: 'Moon in the sky' } }
                : { license: 'CC0', pieces: { a: ['Örn', ''], b: ['Zebra', ''], c: ['Älg', ''] } },
          ),
        ),
    )
    const request = { query: 'moon', mood: ['calm'], limit: 2 }
    const relevance = await queryLibrary(files, 'en', { ...request, sort: 'default' })
    expect(relevance.total).toBe(3)
    expect(relevance.pieces.map((p) => p.id)).toEqual(['a', 'b'])
    const found = await queryLibrary(files, 'en', { ...request, sort: 'popularity' })
    expect(found.total).toBe(3)
    expect(found.pieces.map((p) => [p.id, p.popularity])).toEqual([
      ['b', 90],
      ['c', 90],
    ])
    expect((await queryLibrary(files, 'sv', { sort: 'name', limit: 1 })).pieces[0]!.id).toBe('d')
    const original = await queryLibrary(files, 'en', { mood: ['bright'], sort: 'popularity' })
    expect(original.pieces[0]!.popularity).toBe(0)
  })
})
