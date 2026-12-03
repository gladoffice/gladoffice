// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { searchIconNames } from './search'

// docs/spec/editors/design-objects.md, Icons; libraries.md, 10, Search order
describe('searchIconNames', () => {
  const lucide = ['ChartBar', 'ArrowUpRight', 'CircleArrowUp', 'Heart', 'ArrowUp', 'HeartHandshake']
  const phosphor = ['shopping-cart', 'cart', 'shopping-cart-simple', 'chart-line', 'frame-art']

  it('the icon the query names comes first', () => {
    expect(searchIconNames(lucide, 'arrow up')).toEqual([
      'ArrowUp',
      'ArrowUpRight',
      'CircleArrowUp',
    ])
    expect(searchIconNames(lucide, 'heart')).toEqual(['Heart', 'HeartHandshake'])
    expect(searchIconNames(phosphor, 'cart')).toEqual([
      'cart',
      'shopping-cart',
      'shopping-cart-simple',
    ])
    // a whole word names an icon; "art" inside "chart" does not
    const art = searchIconNames(phosphor, 'art')
    expect(art[0]).toBe('frame-art')
    expect(art.slice(1)).toEqual(
      phosphor.filter((n) => n !== 'frame-art' && n.replace(/-/g, '').includes('art')),
    )
  })

  // second review: a stop word of the interface language alone keeps the set's order
  it("a query of the interface language's stop words alone keeps the order", () => {
    const set = ['yang-yin', 'yang']
    expect(searchIconNames(set, 'yang', 'id')).toEqual(['yang-yin', 'yang'])
    expect(searchIconNames(set, 'yang')).toEqual(['yang', 'yang-yin'])
  })

  it('names first changes only the order of the icons', () => {
    // the hits: the query in the name's words, or without spaces in the name without hyphens
    expect(new Set(searchIconNames(lucide, 'arrowup'))).toEqual(
      new Set(['ArrowUpRight', 'CircleArrowUp', 'ArrowUp']),
    )
    expect(searchIconNames(lucide, 'zzz')).toEqual([])
  })
})
