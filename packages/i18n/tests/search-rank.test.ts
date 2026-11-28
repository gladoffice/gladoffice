// SPDX-License-Identifier: Apache-2.0
// One ranking for every search over named things (docs/spec/command-search.md, Ranking).
import { describe, expect, it } from 'vitest'
import { normalize, queryWords, rank, rankScore, TIER } from '../src/search-rank'

interface Thing {
  name: string
  others?: string[]
  available?: boolean
}
const fields = (thing: Thing) => ({
  name: normalize(thing.name),
  others: (thing.others ?? []).map(normalize),
})
const names = (things: Thing[], query: string, lang = 'en') =>
  rank(things, query, fields, { lang, first: (thing) => thing.available !== false }).map(
    (thing) => thing.name,
  )
const score = (query: string, thing: Thing, lang = 'en') =>
  rankScore(normalize(query), queryWords(query, lang), fields(thing))

describe('search-rank', () => {
  it('normalizes case, diacritics, punctuation and full-width forms; Japanese voiced marks stay', () => {
    expect(normalize('Élément  Ü…')).toBe('element u')
    expect(normalize('ＡＢＣ')).toBe('abc')
    expect(normalize('が')).not.toBe(normalize('か'))
  })

  it('tier 1: the exact name, or an exact alias', () => {
    expect(score('rotate', { name: 'Rotate' })).toBe(TIER.EXACT)
    expect(score('tilt', { name: 'Rotate', others: ['turn', 'tilt'] })).toBe(TIER.EXACT_ALIAS)
    // an exact name before an exact alias, before any prefix
    expect(
      names(
        [{ name: 'Elements', others: ['insert table'] }, { name: 'Insert table' }],
        'insert table',
      ),
    ).toEqual(['Insert table', 'Elements'])
    expect(TIER.EXACT_ALIAS).toBeGreaterThan(TIER.PREFIX)
    expect(score('ROTATE', { name: 'rotate' })).toBe(TIER.EXACT)
  })

  it('tier 2: the name starts with the query', () => {
    expect(score('rot', { name: 'Rotate image' })).toBe(TIER.PREFIX)
    expect(score('rotate im', { name: 'Rotate image' })).toBe(TIER.PREFIX)
  })

  it('tier 3: every query word starts a word of the name, in any order', () => {
    expect(score('image rot', { name: 'Rotate image' })).toBe(TIER.WORD_STARTS)
    expect(score('ima', { name: 'Rotate image' })).toBe(TIER.WORD_STARTS)
  })

  it('tier 4: every query word appears, in the name before the other texts', () => {
    expect(score('tat', { name: 'Rotate' })).toBe(TIER.ALL_IN_NAME)
    expect(score('rotate bright', { name: 'Rotate', others: ['brightness'] })).toBe(TIER.ALL_WORDS)
    expect(score('levels', { name: 'Tonwerte', others: ['levels'] })).toBe(TIER.EXACT_ALIAS)
    expect(score('lev', { name: 'Tonwerte', others: ['levels'] })).toBe(TIER.ALL_WORDS)
    expect(TIER.ALL_IN_NAME).toBeGreaterThan(TIER.ALL_WORDS)
  })

  it('tier 5: only when nothing matched 1–4, the partial matches, more words first', () => {
    const things = [{ name: 'Insert table' }, { name: 'Insert chart table' }, { name: 'Crop' }]
    expect(names(things, 'insert chart gauge')).toEqual(['Insert chart table', 'Insert table'])
    // a whole match hides the partial ones
    expect(names(things, 'insert table')).toEqual(['Insert table', 'Insert chart table'])
    // no fuzzy letter skipping
    expect(names([{ name: 'Crop to selection' }], 'crsel')).toEqual([])
  })

  it('stop words are not required words', () => {
    expect(queryWords('the color of text')).toEqual(['color', 'text'])
    expect(score('color of text', { name: 'Text color' })).toBe(TIER.WORD_STARTS)
    expect(queryWords('couleur de la page', 'fr')).toEqual(['couleur', 'page'])
    // a query of stop words only still searches for them
    expect(queryWords('the')).toEqual(['the'])
  })

  it('ties: available first, then the shorter name, then the given order', () => {
    const things = [
      { name: 'Rotate left 90°', available: false },
      { name: 'Rotate right 90°' },
      { name: 'Rotate left 90° x' },
    ]
    expect(names(things, 'rotate')).toEqual([
      'Rotate right 90°',
      'Rotate left 90° x',
      'Rotate left 90°',
    ])
    expect(names([{ name: 'Ac' }, { name: 'Ab' }], 'a')).toEqual(['Ac', 'Ab'])
  })

  it('Chinese and Japanese match inside the name', () => {
    expect(names([{ name: '旋转图像' }, { name: '画像の回転' }], '图像')).toEqual(['旋转图像'])
    expect(names([{ name: '旋转图像' }, { name: '画像の回転' }], '回転')).toEqual(['画像の回転'])
  })
})
