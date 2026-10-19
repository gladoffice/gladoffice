// SPDX-License-Identifier: Apache-2.0
// From artboard (MIT, same author as GladOffice); see NOTICE.
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import type { TemplateMeta } from '../types'
import { dayNumber, pickOnePerCategory, pickShelf } from './shelves'

const m = (id: string, over: Partial<TemplateMeta> = {}): TemplateMeta => ({
  id,
  name: id,
  category: 'presentation',
  tags: [],
  width: 1,
  height: 1,
  palette: ['#000', '#fff'],
  lang: 'en',
  photos: 0,
  images: 0,
  ...over,
})

describe('pickShelf', () => {
  const index = [
    m('a', { lang: 'en', photos: 2 }),
    m('b', { lang: 'zh', images: 2 }),
    m('c', { lang: 'zh', photos: 1 }),
    m('d', { lang: 'en', images: 3 }),
    m('e', { category: 'poster', lang: 'zh', images: 1 }),
  ]
  it('puts curated ids first, skipping missing or wrong-category ones', () => {
    const out = pickShelf(index, {
      category: 'presentation',
      count: 3,
      locale: 'zh',
      curated: ['d', 'gone', 'e'],
    })
    expect(out.map((x) => x.id)[0]).toBe('d')
    expect(out.map((x) => x.id)).not.toContain('e')
  })
  it('prefers the visitor language with artwork, then language without empty frames, then artwork', () => {
    expect(
      pickShelf(index, { category: 'presentation', count: 4, locale: 'zh' }).map((x) => x.id),
    ).toEqual(['b', 'd', 'c', 'a'])
  })
  it('never repeats, never exceeds count, and fills from any language', () => {
    const out = pickShelf(index, { category: 'presentation', count: 10, locale: 'sv' })
    expect(out).toHaveLength(4)
    expect(new Set(out.map((x) => x.id)).size).toBe(4)
  })
  it('is deterministic', () => {
    const a = pickShelf(index, { category: 'presentation', count: 3, locale: 'fr' })
    const b = pickShelf(index, { category: 'presentation', count: 3, locale: 'fr' })
    expect(a).toEqual(b)
  })
})

describe('pickOnePerCategory', () => {
  it('returns one per requested category, in order, skipping empty categories', () => {
    const index = [m('p1', { category: 'poster' }), m('r1', { category: 'resume' })]
    expect(
      pickOnePerCategory(index, { categories: ['resume', 'logo', 'poster'], locale: 'en' }).map(
        (x) => x.id,
      ),
    ).toEqual(['r1', 'p1'])
  })
})

describe('the Home strip rotation', () => {
  // two categories with the same five candidates, best first for a Chinese reader
  const pool = (category: string) => [
    m(`${category}-en-art`, { category, lang: 'en', images: 1 }),
    m(`${category}-zh-art`, { category, lang: 'zh', images: 1 }),
    m(`${category}-zh-ready`, { category, lang: 'zh' }),
    m(`${category}-en-ready`, { category, lang: 'en' }),
    m(`${category}-ja-photos`, { category, lang: 'ja', photos: 2 }),
  ]
  const index = [...pool('poster'), ...pool('flyer'), m('resume-only', { category: 'resume' })]
  const pick = (date: Date, opts: { locale?: string; curated?: string[] } = {}) =>
    pickOnePerCategory(index, {
      categories: ['poster', 'flyer', 'resume'],
      locale: opts.locale ?? 'zh',
      curated: opts.curated,
      pool: 4,
      date,
    }).map((t) => t.id)
  // 2026-10-19 is day 20,745: 20,745 mod 4 = 1
  const day = new Date(2026, 9, 19, 12)
  const next = new Date(2026, 9, 20, 12)

  it('the same date gives the same picks', () => {
    expect(pick(day)).toEqual(pick(new Date(2026, 9, 19, 12)))
    expect(pick(day)).toEqual(['poster-zh-ready', 'flyer-en-art', 'resume-only'])
  })

  it('the next day moves each category to its next candidate', () => {
    expect(pick(next)).toEqual(['poster-en-art', 'flyer-en-ready', 'resume-only'])
    // a pool of one never changes
    expect(pick(next)[2]).toBe(pick(day)[2])
  })

  it("the rotation keeps the visitor's language first", () => {
    // four days, one cycle: the best four in preference order, never the photo template
    const days = [0, 1, 2, 3].map((d) => pick(new Date(2026, 9, 19 + d, 12))[0])
    expect(days).toEqual(['poster-zh-ready', 'poster-en-art', 'poster-en-ready', 'poster-zh-art'])
    const cycle = [3, 0, 1, 2].map((d) => days[d])
    expect(cycle).toEqual(['poster-zh-art', 'poster-zh-ready', 'poster-en-art', 'poster-en-ready'])
    // an English reader's pool starts with English artwork
    expect(pick(new Date(2026, 9, 22, 12), { locale: 'en' })[0]).toBe('poster-en-art')
  })

  it('neighbouring categories are a step apart in their rotations', () => {
    for (let d = 0; d < 8; d++) {
      const [poster, flyer] = pick(new Date(2026, 9, 19 + d, 12))
      // the same pools, one step apart: never the same kind of template on the same day
      expect(flyer!.replace('flyer', '')).not.toBe(poster!.replace('poster', ''))
      expect(flyer!.replace('flyer', '')).toBe(
        pick(new Date(2026, 9, 20 + d, 12))[0]!.replace('poster', ''),
      )
    }
  })

  it('hand-picked templates join the rotation', () => {
    const curated = ['poster-ja-photos']
    const posters = [0, 1, 2, 3].map((d) => pick(new Date(2026, 9, 19 + d, 12), { curated })[0])
    // in the pool, which it would not be without the pick, but not shown every day
    expect(posters.filter((id) => id === 'poster-ja-photos')).toHaveLength(1)
    expect(new Set(posters).size).toBe(4)
  })

  it('the local calendar date sets the day', () => {
    expect(dayNumber(new Date(1970, 0, 1))).toBe(0)
    expect(dayNumber(new Date(2026, 9, 19, 0, 0, 1))).toBe(20745)
    expect(dayNumber(new Date(2026, 9, 19, 23, 59, 59))).toBe(20745)
    expect(dayNumber(new Date(2026, 9, 20, 0, 0, 0))).toBe(20746)
    expect(pick(new Date(2026, 9, 19, 0, 0, 1))).toEqual(pick(new Date(2026, 9, 19, 23, 59, 59)))
    // without a pool size, the best pick, whatever the date
    expect(
      pickOnePerCategory(index, { categories: ['poster'], locale: 'zh', date: next }).map(
        (t) => t.id,
      ),
    ).toEqual(['poster-zh-art'])
  })
})
