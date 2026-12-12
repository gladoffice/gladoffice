// SPDX-License-Identifier: Apache-2.0
// The library's view parameters (docs/spec/music-library.md, Links).
import { describe, expect, it } from 'vitest'
import { servedCatalog } from './served'
import { OTHER_CLASSICAL, authorGroups } from '../src/facets'
import { DEFAULT_VIEW, decodeLibraryView, encodeLibraryView, libraryValues } from '../src/url'

const catalog = servedCatalog()

describe('library view parameters', () => {
  it('the view parameters round-trip through the address', () => {
    const view = {
      ...DEFAULT_VIEW,
      q: 'rain & thunder, 100%',
      style: 'world',
      mood: ['dark', 'calm'],
      author: ['bach'],
      tempo: ['slow'],
      length: ['short', 'long'],
      loop: true,
      sort: 'name' as const,
    }
    const params = encodeLibraryView(view)
    expect(params).toBe(
      'q=rain+%26+thunder%2C+100%25&style=world&mood=calm,dark&author=bach&tempo=slow&length=long,short&loop=1&sort=name',
    )
    expect(decodeLibraryView(params)).toEqual({
      ...view,
      mood: ['calm', 'dark'],
      length: ['long', 'short'],
    })
    expect(encodeLibraryView({ ...DEFAULT_VIEW, style: 'classical:baroque' })).toBe(
      'style=classical:baroque',
    )
    // a value holding a comma keeps it
    const odd = { ...DEFAULT_VIEW, author: ['model, v2'] }
    expect(decodeLibraryView(encodeLibraryView(odd))).toEqual(odd)
    expect(decodeLibraryView(encodeLibraryView({ ...DEFAULT_VIEW, sort: 'default' })).sort).toBe(
      'default',
    )
  })

  it('the default view encodes to no parameters', () => {
    expect(encodeLibraryView(DEFAULT_VIEW)).toBe('')
    expect(encodeLibraryView({ ...DEFAULT_VIEW, q: '   ', sort: 'popularity' })).toBe('')
    expect(decodeLibraryView('')).toEqual(DEFAULT_VIEW)
  })

  it('unknown parameters and values are ignored', () => {
    expect(
      decodeLibraryView('foo=1&sort=loudest&tempo=slow,warp&length=forever&loop=0&q=%E0%A4'),
    ).toEqual({ ...DEFAULT_VIEW, tempo: ['slow'] })
    const known = libraryValues(catalog)
    const mood = catalog.pieces[0]!.moods[0]!
    const style = catalog.styles[0]!.id
    expect(
      decodeLibraryView(
        `style=nowhere&mood=${mood},glum-ish&author=bach,not-ai,nobody&instrument=theremin-x`,
        known,
      ),
    ).toEqual({ ...DEFAULT_VIEW, mood: [mood], author: ['bach'] })
    expect(decodeLibraryView(`style=${style}`, known).style).toBe(style)
    expect(decodeLibraryView('style=world', known).style).toBe('world')
    expect(decodeLibraryView('style=europe', known).style).toBe('europe')
  })

  it('author=human and author=ai choose every classical value and every model', () => {
    const known = libraryValues(catalog)
    const groups = authorGroups(catalog)
    const human = decodeLibraryView('author=human', known).author
    expect(human).toEqual([...groups.listed, OTHER_CLASSICAL].sort())
    expect(human).toContain('bach')
    const ai = decodeLibraryView('author=ai', known).author
    expect(ai).toEqual([...groups.models].sort())
    expect(ai).toContain('Claude Opus 5.5')
    // a composer outside the list keeps its own link value
    expect(decodeLibraryView('author=pachelbel', known).author).toEqual(['pachelbel'])
    // before the catalogue is in, the group waits as it is
    expect(decodeLibraryView('author=human').author).toEqual(['human'])
  })

  it('a whole author group is written as human or ai and a partial one as its values', () => {
    const known = libraryValues(catalog)
    const groups = authorGroups(catalog)
    const human = [...groups.listed, OTHER_CLASSICAL]
    const encode = (author: string[]) => encodeLibraryView({ ...DEFAULT_VIEW, author }, known)
    expect(encode(human)).toBe('author=human')
    expect(encode([...groups.models])).toBe('author=ai')
    expect(encode([...human, ...groups.models])).toBe('author=ai,human')
    expect(encode([...human, 'pachelbel'])).toBe('author=human,pachelbel')
    expect(encode(human.slice(1))).toBe(`author=${human.slice(1).sort().join(',')}`)
    // without the catalogue the values are written as they are
    expect(encodeLibraryView({ ...DEFAULT_VIEW, author: human })).toBe(
      `author=${[...human].sort().join(',')}`,
    )
    for (const params of ['author=human', 'author=ai', 'author=human,pachelbel', 'author=bach'])
      expect(encodeLibraryView(decodeLibraryView(params, known), known)).toBe(params)
  })

  it("an address naming an author with its effort keeps the model's filter", () => {
    const known = libraryValues(catalog)
    expect(known.author.has('Claude Opus 5.5')).toBe(true)
    expect(known.author.has('Claude Opus 5.5 xhigh')).toBe(false)
    expect(
      decodeLibraryView('author=Claude+Opus+5.5+xhigh,Claude+Opus+5.5+medium', known).author,
    ).toEqual(['Claude Opus 5.5'])
    expect(decodeLibraryView('author=Claude+Opus+5.5', known).author).toEqual(['Claude Opus 5.5'])
  })
})
