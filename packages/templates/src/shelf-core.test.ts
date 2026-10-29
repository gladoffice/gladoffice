// SPDX-License-Identifier: MIT
import { expect, it } from 'vitest'
import { pickShelf } from '../../artboard/src/gallery/shelves'
import { SHELF_LANGS, SHELF_POOL, shelfPool } from '../scripts/shelf-core.mjs'

// docs/spec/shell.md, Home › Templates › Home strip
const langs = ['en', 'zh', 'fr', 'ja', 'und', undefined]
const authors = ['Opus 5.5 xhigh', 'Opus 4.8 max O', undefined]
/** 120 presentations covering every mix of language, artwork, empty frames and age */
const index = Array.from({ length: 120 }, (_, i) => ({
  id: `deck-${i.toString(36)}`,
  name: `Deck ${i}`,
  category: 'presentation',
  tags: [],
  width: 1920,
  height: 1080,
  palette: ['#000', '#fff'],
  lang: langs[i % langs.length],
  images: i % 4 === 0 ? 2 : 0,
  photos: i % 3 === 0 ? 1 : 0,
  author: authors[i % authors.length],
}))
const curated = ['deck-7', 'deck-1a', 'deck-zz', 'deck-2c']

it('a pool holds 15 templates', () => {
  expect(SHELF_POOL).toBe(15)
  for (const lang of SHELF_LANGS)
    expect(shelfPool(index, lang, SHELF_POOL, curated)).toHaveLength(15)
})

it('the catalogue build and the shell pick the same pools', () => {
  for (const lang of SHELF_LANGS)
    for (const list of [index, [...index].reverse()])
      expect(
        shelfPool(list, lang, SHELF_POOL, curated).map((meta) => meta.id),
        lang,
      ).toEqual(
        pickShelf(list as never, {
          category: 'presentation',
          count: SHELF_POOL,
          locale: lang,
          curated,
        }).map((meta) => meta.id),
      )
})
