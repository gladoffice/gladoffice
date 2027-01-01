// SPDX-License-Identifier: MIT
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { pickOnePerCategory, pickShelf } from '../../artboard/src/gallery/shelves'
import { SHELF_CANDIDATES } from './shelf'
import { readNames, shelfCard } from '../scripts/catalog-files.mjs'
import { decodeShelf, decodeSummary } from '../scripts/summary-core.mjs'
import {
  MEASURED_DAY,
  SHELF_CATEGORIES,
  SHELF_LANGS,
  SHELF_POOL,
  SHELF_VIDEO,
  shelfPool,
  withShelfVideo,
} from '../scripts/shelf-core.mjs'

// docs/spec/quality.md, Release checks: the catalogue can move another template to that day
it('on the day Lighthouse measures, the first card of the Home strip has a picture over its whole page', () => {
  const [first] = pickOnePerCategory(SHELF_CANDIDATES, {
    categories: SHELF_CATEGORIES,
    locale: 'en',
    pool: SHELF_POOL,
    date: new Date(MEASURED_DAY),
  })
  const { width, height, pages } = JSON.parse(
    readFileSync(new URL(`../templates/${first!.id}.json`, import.meta.url), 'utf8'),
  )
  expect(pages[0].elements).toContainEqual(
    expect.objectContaining({ type: 'image', x: 0, y: 0, width, height }),
  )
})

// docs/spec/architecture.md, Templates: Slides and Design wait for the library when they open
it('the library that an editor opens with holds none of the Home strip', () => {
  const library = readFileSync(new URL('./index.ts', import.meta.url), 'utf8')
  expect(library).toContain("from './index.json'")
  expect(library).not.toMatch(/from '[^']*(?:shelf|featured)[^']*'/)
})

// docs/spec/shell.md, Home › Templates › Home strip
const langs = ['en', 'zh', 'fr', 'ja', 'und', undefined]
const authors = ['Opus 5.5 xhigh', 'Opus 4.8 max', undefined]
/** 120 presentations covering every mix of language, artwork, empty frames and author */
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

it('the Home strip shows the fixed video example right after the mobile app card', () => {
  const card = (id: string, category: string) => ({ id, category })
  const video = card(SHELF_VIDEO, 'mobile-video')
  const items = [card('d', 'presentation'), card('w', 'website'), card('a', 'mobile-app')]
  const candidates = [...items, video, card('f', 'flyer')]
  const withFlyer = [...items, card('f', 'flyer')]
  expect(withShelfVideo(withFlyer, candidates).map((meta) => meta.id)).toEqual([
    'd',
    'w',
    'a',
    SHELF_VIDEO,
    'f',
  ])
  // without a mobile app card it comes last; without its entry the strip is unchanged
  expect(withShelfVideo(items.slice(0, 2), candidates).at(-1)).toBe(video)
  expect(withShelfVideo(withFlyer, withFlyer)).toBe(withFlyer)
  // a 9:16 video template, one constant
  expect(SHELF_VIDEO).toMatch(/^mobile-video-/)
})

it('the video example is a Home shelf candidate in every language', () => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const json = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))
  const shelf = decodeShelf(json('./shelf.json'), decodeSummary(json('./index.json')))
  const meta = (json('./catalog/mobile-video.json') as { id: string }[]).find(
    (entry) => entry.id === SHELF_VIDEO,
  )
  expect(meta).toBeTruthy()
  // what the catalogue build writes for it: a card with every language's name
  expect(shelf.find((entry) => entry.id === SHELF_VIDEO)).toEqual(
    shelfCard(meta, new Set(SHELF_LANGS), readNames(root)),
  )
})
