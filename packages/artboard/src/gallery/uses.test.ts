// SPDX-License-Identifier: Apache-2.0
// The gallery's Use filter (docs/spec/shell.md, Home › Templates › Gallery filters › Use).
import { describe, expect, it } from 'vitest'
import type { TemplateMeta, UseNames } from '../types'
import { countUses, searchUseChoices, useChoices, withUses } from './uses'

const meta = (id: string, uses?: string[]) =>
  ({
    id,
    name: id,
    category: 'poster',
    tags: [],
    width: 1,
    height: 1,
    palette: [],
    uses,
  }) as TemplateMeta

const names: UseNames = {
  groups: { 'food-drink': 'Food and drink', business: 'Business', children: 'Children' },
  uses: {
    cafe: ['Café and coffee shop', 'food-drink'],
    bakery: ['Bakery and patisserie', 'food-drink'],
    'annual-report': ['Annual report', 'business'],
    'pitch-deck': ['Pitch deck', 'business'],
    'toy-shop': ['Toy shop', 'children'],
  },
}

const index = [
  meta('a', ['cafe', 'bakery']),
  meta('b', ['bakery']),
  meta('c', ['annual-report']),
  meta('d', []),
  meta('e'),
]
const ids = (list: TemplateMeta[]) => list.map((m) => m.id)

describe('the Use filter', () => {
  it('a template matches any chosen use case or any use case of a chosen group; none chosen keeps every template', () => {
    expect(ids(withUses(index, [], names))).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(ids(withUses(index, ['cafe'], names))).toEqual(['a'])
    expect(ids(withUses(index, ['food-drink'], names))).toEqual(['a', 'b'])
    expect(ids(withUses(index, ['cafe', 'business'], names))).toEqual(['a', 'c'])
    // before the names load, a use case still matches by its id
    expect(ids(withUses(index, ['bakery'], null))).toEqual(['a', 'b'])
  })

  it('lists the groups with templates, most first, each followed by its use cases with counts, and keeps chosen ones at 0', () => {
    const counts = countUses(index, names)
    // a group counts each template once
    expect(counts.get('food-drink')).toBe(2)
    expect(counts.get('bakery')).toBe(2)
    expect(useChoices(counts, names, 'en')).toEqual([
      { id: 'food-drink', name: 'Food and drink', count: 2, group: true },
      { id: 'bakery', name: 'Bakery and patisserie', count: 2 },
      { id: 'cafe', name: 'Café and coffee shop', count: 1 },
      { id: 'business', name: 'Business', count: 1, group: true },
      { id: 'annual-report', name: 'Annual report', count: 1 },
    ])
    // a chosen use case without templates stays, under its group
    const kept = useChoices(counts, names, 'en', ['toy-shop'])
    expect(kept.slice(-2)).toEqual([
      { id: 'children', name: 'Children', count: 0, group: true },
      { id: 'toy-shop', name: 'Toy shop', count: 0 },
    ])
    expect(useChoices(counts, names, 'en', ['children']).at(-1)).toEqual({
      id: 'children',
      name: 'Children',
      count: 0,
      group: true,
    })
  })

  it('the use search shows a matching group with its use cases and a matching use case under its group', () => {
    const all = useChoices(countUses(index, names), names, 'en')
    expect(searchUseChoices(all, 'FOOD').map((c) => c.id)).toEqual(['food-drink', 'bakery', 'cafe'])
    // accents are ignored
    expect(searchUseChoices(all, 'cafe').map((c) => c.id)).toEqual(['food-drink', 'cafe'])
    expect(searchUseChoices(all, 'report').map((c) => c.id)).toEqual(['business', 'annual-report'])
    expect(searchUseChoices(all, '')).toEqual(all)
    expect(searchUseChoices(all, 'zzz')).toEqual([])
  })
})
