// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { contentsOf, readConfig, type Collection } from '../src/config'
import { columnsOf, rowsOf, searchRows, sortRows } from '../src/list'

const posts = contentsOf(
  readConfig(`content: [{ name: p, type: collection, path: p, view: { fields: [title, date, author.name], search: [tags] },
    fields: [{ name: title, type: string }, { name: date, type: date }, { name: tags, type: string, list: true }] }]`)
    .items,
)[0] as Collection
const TEXTS: Record<string, string> = {
  'p/a.md': '---\ntitle: Crème brûlée\ndate: 2026-01-02\ntags: [sweet]\n---\nx',
  'p/b.md': '---\ntitle: Bread 10\ndate: 2026-03-02\n---\nx',
  'p/c.md': '---\ntitle: Bread 9\n---\nx',
  'p/broken.md': '---\ntitle: [\n---\nx',
}
const rows = rowsOf(
  posts,
  [...Object.keys(TEXTS), 'p/later.md'].map((path) => ({ path, locales: {} })),
  (path) => TEXTS[path],
)

it('a list has titles, and the file’s name for what cannot be read or is not here yet', () => {
  expect(rows.map(({ title }) => title)).toEqual([
    'Crème brûlée',
    'Bread 10',
    'Bread 9',
    'broken.md',
    'later.md',
  ])
  expect(columnsOf(posts)).toEqual(['date', 'author.name'])
})

it('a text is parsed once, and again when it changed', () => {
  const texts = { ...TEXTS }
  const read = () =>
    rowsOf(
      posts,
      ['p/a.md', 'p/b.md'].map((path) => ({ path, locales: {} })),
      (path) => texts[path],
    )
  const [a, b] = read()
  texts['p/b.md'] = '---\ntitle: Rolls\n---\nx'
  const [again, changed] = read()
  expect(again!.values).toBe(a!.values)
  expect(changed!.values).not.toBe(b!.values)
  expect(changed!.title).toBe('Rolls')
})

it('a search finds every word, without accents, in titles, names and the searched fields', () => {
  const found = (query: string) => searchRows(rows, query, posts).map(({ path }) => path)
  expect(found('creme SWEET')).toEqual(['p/a.md'])
  expect(found('broken')).toEqual(['p/broken.md'])
  expect(found('  ')).toHaveLength(5)
})

it('rows are ordered by title as people count, or by a field with the empty ones last', () => {
  const by = (field: string | undefined, down: boolean) =>
    sortRows(rows, posts, field, down, 'en').map(({ title }) => title)
  expect(by(undefined, false).slice(0, 2)).toEqual(['Bread 9', 'Bread 10'])
  expect(by('date', true).slice(0, 2)).toEqual(['Bread 10', 'Crème brûlée'])
  expect(by('date', false).slice(0, 2)).toEqual(['Crème brûlée', 'Bread 10'])
})
