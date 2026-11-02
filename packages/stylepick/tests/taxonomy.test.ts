// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import {
  applyAssignments,
  checkTaxonomy,
  type Taxonomy,
  type TaxonomyStyle,
} from '../tools/lib/taxonomy'
import { readJson } from '../tools/lib/data'

const n = (id: string) => ({ id, name: { en: id, zh: id } })
const tax: Taxonomy = {
  categories: [{ ...n('painting'), children: [n('ink'), n('oil')] }],
  eras: [n('1900s'), n('timeless')],
  uses: [n('business'), n('education')],
}
const good = (id: string, category = 'painting/ink'): TaxonomyStyle => ({
  id,
  category,
  era: ['timeless'],
  uses: ['business'],
  complexity: 3,
})
const three = (category: string) => ['a', 'b', 'c'].map((x) => good(`${category}-${x}`, category))
const both = () => [...three('painting/ink'), ...three('painting/oil')]
const messages = (styles: TaxonomyStyle[], t = tax) =>
  checkTaxonomy(t, styles, ['en', 'zh']).map((i) => i.message)

describe('taxonomy', () => {
  test('accepts complete styles', () => {
    expect(messages(both())).toEqual([])
  })

  test('every style needs a known level-2 category', () => {
    expect(messages([...both(), good('x', 'painting')])).toContain(
      'x: category painting is not a level-2 category',
    )
    expect(messages([...both(), { id: 'y' }])).toContain('y: no category')
  })

  test('facets use the fixed lists', () => {
    const s = { ...good('z'), era: ['1700s'], uses: [], complexity: 6 }
    const m = messages([...both(), s])
    expect(m).toContain('z: unknown era 1700s')
    expect(m).toContain('z: needs at least one use')
    expect(m).toContain('z: complexity must be an integer 1–5')
  })

  test('a level-2 category needs at least three styles', () => {
    expect(messages([...three('painting/ink'), good('only', 'painting/oil')])).toContain(
      'painting/oil: 1 style (at least 3)',
    )
  })

  test('every name exists in every language', () => {
    const t = { ...tax, uses: [{ id: 'business', name: { en: 'Business' } }, n('education')] }
    expect(messages(both(), t)).toContain('use business: no zh name')
  })

  test('ids are unique across the tree', () => {
    const t = { ...tax, categories: [{ ...n('painting'), children: [n('ink'), n('ink')] }] }
    expect(messages(three('painting/ink'), t)).toContain('category painting/ink: duplicate id')
  })
})

describe('applying assignments', () => {
  const styles = [{ id: 'a' }, { id: 'b' }]
  const a = { category: 'painting/ink', era: ['timeless'], uses: ['business'], complexity: 2 }

  test('adds the four fields to every style', () => {
    const { styles: out, problems } = applyAssignments(styles, { a, b: a }, tax)
    expect(problems).toEqual([])
    expect(out[0]).toEqual({ id: 'a', ...a })
  })

  test('refuses unknown ids, missing styles and unknown values', () => {
    const { problems } = applyAssignments(
      styles,
      { a: { ...a, category: 'painting/acrylic', uses: ['space'] }, z: a },
      tax,
    )
    expect(problems).toEqual([
      'z: not in the catalogue',
      'a: unknown category painting/acrylic',
      'a: unknown use space',
      'b: no assignment',
    ])
  })
})

describe('the catalogue', () => {
  test('every use group of the taxonomy has styles, sports among them', () => {
    const { uses } = readJson<Taxonomy>('data/taxonomy.json')
    const styles = readJson<TaxonomyStyle[]>('data/styles.json')
    expect(uses.map((u) => u.id)).toContain('sports')
    for (const u of uses)
      expect(styles.filter((s) => s.uses?.includes(u.id)).length, u.id).toBeGreaterThanOrEqual(20)
  })
})
