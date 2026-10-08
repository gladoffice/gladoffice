// SPDX-License-Identifier: Apache-2.0
// From artboard (MIT, same author as GladOffice); see NOTICE.
import { describe, expect, it } from 'vitest'
import type { TemplateMeta } from '../types'
import { pickOnePerCategory, pickShelf } from './shelves'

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
