// SPDX-License-Identifier: Apache-2.0
// Templates in this style, grouped by category (docs/spec/styles-site.md, Style page).
import { describe, expect, it } from 'vitest'
import { TEMPLATE_CATEGORIES } from '../../../packages/templates/src/categories'
import { CATEGORY_ORDER, galleryOrder, groupSize, templateGroups } from '../src/lib/template-groups'

const card = (id: string, category: string, at: number, lang?: string) => ({
  id,
  category,
  at,
  lang,
})

describe('templates in this style', () => {
  it('a style is grouped whatever its count: two templates of one category make a group', () => {
    const cards = [card('a', 'poster', 0, 'en'), card('b', 'poster', 1, 'en')]
    expect(templateGroups(cards, 'en')!.map((g) => [g.category, g.count])).toEqual([['poster', 2]])
  })

  it('one group per category with two or more, in the fixed category order, unlisted ones after them by id', () => {
    const cards = [
      ...Array.from({ length: 3 }, (_, i) => card(`s${i}`, 'social-post', 20 + i, 'en')),
      ...Array.from({ length: 2 }, (_, i) => card(`z${i}`, 'zine', 40 + i, 'en')),
      ...Array.from({ length: 2 }, (_, i) => card(`a${i}`, 'almanac', 50 + i, 'en')),
      ...Array.from({ length: 14 }, (_, i) => card(`p${i}`, 'presentation', i, 'en')),
      ...Array.from({ length: 2 }, (_, i) => card(`l${i}`, 'logo', 60 + i, 'en')),
      ...Array.from({ length: 3 }, (_, i) => card(`f${i}`, 'flyer', 30 + i, 'en')),
      ...Array.from({ length: 4 }, (_, i) => card(`w${i}`, 'website', 70 + i, 'en')),
    ]
    const groups = templateGroups(cards, 'en')!
    expect(groups.map((g) => [g.category, g.count])).toEqual([
      ['presentation', 14],
      ['website', 4],
      ['flyer', 3],
      ['social-post', 3],
      ['logo', 2],
      ['almanac', 2],
      ['zine', 2],
    ])
  })

  it("a category with one template joins the last group, Other, in the gallery's order, five at most", () => {
    const singles = ['flyer', 'quote', 'logo', 'menu', 'card', 'doc', 'zine'].map((category, i) =>
      card(`one-${category}`, category, 10 - i, i === 3 ? 'fr' : 'en'),
    )
    const cards = [
      card('p0', 'presentation', 20, 'en'),
      card('p1', 'presentation', 21, 'en'),
      ...singles,
    ]
    const groups = templateGroups(cards, 'en')!
    expect(groups.map((g) => [g.category, g.count, g.cards.length])).toEqual([
      ['presentation', 2, 2],
      [undefined, 7, 5],
    ])
    // English first (catalogue order), then the French one
    expect(groups[1]!.cards.map((c) => c.id)).toEqual([
      'one-zine',
      'one-doc',
      'one-card',
      'one-logo',
      'one-quote',
    ])
  })

  it('no category with two templates: one list, no groups and no Other', () => {
    const cards = ['flyer', 'quote', 'logo'].map((category, i) => card(category, category, i, 'en'))
    expect(templateGroups(cards, 'en')).toBeUndefined()
    expect(templateGroups([], 'en')).toBeUndefined()
  })

  it("the order starts with the owner's twelve and lists every category once", () => {
    expect(CATEGORY_ORDER.slice(0, 12)).toEqual([
      'presentation',
      'website',
      'mobile-app',
      'flyer',
      'resume',
      'invitation',
      'infographic',
      'poster',
      'business-card',
      'certificate',
      'social-post',
      'social-story',
    ])
    expect([...CATEGORY_ORDER].sort()).toEqual(TEMPLATE_CATEGORIES.map((c) => c.id).sort())
  })

  it('presentation and website show ten at most, every other category five', () => {
    expect(groupSize('presentation')).toBe(10)
    expect(groupSize('website')).toBe(10)
    for (const id of ['mobile-app', 'flyer', 'poster', 'quote', 'zine'])
      expect(groupSize(id)).toBe(5)
    const cards = ['presentation', 'website', 'flyer', 'quote'].flatMap((category, c) =>
      Array.from({ length: 12 }, (_, i) => card(`${category}${i}`, category, c * 20 + i, 'en')),
    )
    expect(templateGroups(cards, 'en')!.map((g) => [g.category, g.count, g.cards.length])).toEqual([
      ['presentation', 12, 10],
      ['website', 12, 10],
      ['flyer', 12, 5],
      ['quote', 12, 5],
    ])
  })

  it("a group follows the gallery's order: the page's language, then neutral, then the rest, each in catalogue order", () => {
    const cards = [
      card('a', 'poster', 4, 'en'),
      card('b', 'poster', 1, 'fr'),
      card('c', 'poster', 3, 'zh'),
      card('d', 'poster', 0, undefined),
      card('e', 'poster', 2, 'zh'),
      card('f', 'poster', 5, 'und'),
    ]
    expect(galleryOrder(cards, 'zh').map((c) => c.id)).toEqual(['e', 'c', 'd', 'f', 'b', 'a'])
    // zh-TW reads zh
    expect(galleryOrder(cards, 'zh-TW').map((c) => c.id)).toEqual(['e', 'c', 'd', 'f', 'b', 'a'])
    expect(galleryOrder(cards, 'en').map((c) => c.id)).toEqual(['a', 'd', 'f', 'b', 'e', 'c'])
    const many = [
      ...cards,
      ...Array.from({ length: 10 }, (_, i) => card(`x${i}`, 'poster', 10 + i, 'fr')),
    ]
    expect(
      templateGroups(many, 'zh')![0]!
        .cards.slice(0, 4)
        .map((c) => c.id),
    ).toEqual(['e', 'c', 'd', 'f'])
  })
})

it('template names fall back to English before the original language', async () => {
  const { templateName } = await import('../src/lib/template-groups')
  const t = { name: 'English name', names: { fr: 'French name' } }
  expect(templateName(t, 'fr')).toBe('French name')
  expect(templateName(t, 'ru')).toBe('English name')
  expect(templateName(t, 'en')).toBe('English name')
  expect(templateName({ name: 'English name', names: {} }, 'he')).toBe('English name')
})
