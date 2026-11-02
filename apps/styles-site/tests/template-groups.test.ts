// SPDX-License-Identifier: Apache-2.0
// Templates in this style, grouped by category (docs/spec/styles-site.md, Style page).
import { describe, expect, it } from 'vitest'
import { GROUP_SIZE, GROUPED_ABOVE, galleryOrder, templateGroups } from '../src/lib/template-groups'

const card = (id: string, category: string, at: number, lang?: string) => ({
  id,
  category,
  at,
  lang,
})

describe('templates in this style', () => {
  it('a style with ten templates or fewer keeps one list', () => {
    const cards = Array.from({ length: GROUPED_ABOVE }, (_, i) => card(`t${i}`, 'poster', i, 'en'))
    expect(templateGroups(cards, 'en')).toBeUndefined()
  })

  it('more than ten: one group per category, the largest first, ties by id, five at most each', () => {
    const cards = [
      ...Array.from({ length: 14 }, (_, i) => card(`p${i}`, 'presentation', i, 'en')),
      ...Array.from({ length: 3 }, (_, i) => card(`s${i}`, 'social-post', 20 + i, 'en')),
      ...Array.from({ length: 3 }, (_, i) => card(`f${i}`, 'flyer', 30 + i, 'en')),
    ]
    const groups = templateGroups(cards, 'en')!
    expect(groups.map((g) => [g.category, g.count, g.cards.length])).toEqual([
      ['presentation', 14, 5],
      ['flyer', 3, 3],
      ['social-post', 3, 3],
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
