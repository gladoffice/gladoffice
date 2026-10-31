// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { TemplateMeta } from '../types'
import {
  DEFAULT_TEMPLATE_VIEW,
  TEMPLATE_FACETS,
  cardBadges,
  filterByFacets,
  orientationOf,
} from './facets'

const meta = (overrides: Partial<TemplateMeta>): TemplateMeta => ({
  id: 'x',
  name: 'x',
  category: 'poster',
  tags: [],
  width: 1080,
  height: 1080,
  palette: ['#ffffff'],
  ...overrides,
})

const index = [
  meta({ id: 'a', width: 1920, height: 1080, author: 'Opus 4.8 xhigh', lang: 'en', pageCount: 6 }),
  meta({ id: 'b', width: 1080, height: 1920, author: 'Fable 5 xhigh', lang: 'fr', photos: 2 }),
  meta({ id: 'c', palette: ['#3a86ff'], author: 'Opus 4.8 xhigh', lang: 'zh', scroll: true }),
]
const ids = (list: TemplateMeta[]) => list.map((m) => m.id)

describe('template facets', () => {
  it('every facet in the default view exists', () => {
    for (const id of [...DEFAULT_TEMPLATE_VIEW.filters, ...DEFAULT_TEMPLATE_VIEW.badges])
      expect(TEMPLATE_FACETS[id], id).toBeDefined()
    for (const id of DEFAULT_TEMPLATE_VIEW.filters)
      expect(TEMPLATE_FACETS[id]!.filter, id).toBeDefined()
  })

  it('the "any" choice of each filter keeps every template', () => {
    for (const facet of Object.values(TEMPLATE_FACETS)) {
      if (!facet.filter) continue
      expect(ids(filterByFacets(index, { [facet.id]: facet.filter.any })), facet.id).toEqual([
        'a',
        'b',
        'c',
      ])
    }
  })

  it('combines several facet choices', () => {
    expect(orientationOf(index[0]!)).toBe('landscape')
    expect(ids(filterByFacets(index, { language: 'en' }))).toContain('a')
    expect(ids(filterByFacets(index, { language: 'zh', photos: 'none' }))).toEqual(['c'])
    // no colour facet (owner decision, 2026-10-31): an old colour choice filters nothing
    expect(TEMPLATE_FACETS.color).toBeUndefined()
    expect(ids(filterByFacets(index, { color: 'blue' }))).toEqual(['a', 'b', 'c'])
    // the model is the gallery's own filter (models.ts), not a facet's
    expect(TEMPLATE_FACETS.author!.filter).toBeUndefined()
  })

  it('cards show only the caption facets the host asks for', () => {
    expect(cardBadges(index[0]!, ['author', 'pages']).map((b) => b.text)).toEqual([
      '{count} pages',
      'Opus 4.8 xhigh',
    ])
    expect(cardBadges(index[0]!, ['pages']).map((b) => b.text)).toEqual(['{count} pages'])
    expect(cardBadges(index[2]!, []).length).toBe(0)
    expect(cardBadges(index[2]!, ['pages']).map((b) => b.text)).toEqual(['Long page'])
  })

  it('card caption items keep the author last and show one page description', () => {
    expect(cardBadges(index[0]!, DEFAULT_TEMPLATE_VIEW.badges)).toEqual([
      { text: '{count} pages', params: { count: 6 } },
      {
        text: 'Opus 4.8 xhigh',
        raw: true,
        title: 'Made with {author}',
        titleParams: { author: 'Opus 4.8 xhigh' },
      },
    ])
    expect(cardBadges(meta({ scroll: true, pageCount: 7 }), ['pages'])).toEqual([
      { text: 'Long page' },
    ])
    expect(cardBadges(meta({ pageCount: 1 }), ['pages', 'author'])).toEqual([])
    expect(cardBadges(meta({}), ['pages', 'author'])).toEqual([])
    expect(cardBadges(index[0]!, ['author']).map((item) => item.text)).toEqual(['Opus 4.8 xhigh'])
  })
})
