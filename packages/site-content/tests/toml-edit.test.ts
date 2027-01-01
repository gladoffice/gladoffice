// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import type { Data } from '../src/data'
import { editToml, readToml } from '../src/toml-edit'
import { DataError } from '../src/yaml-edit'

const TEXT = `# written by hand
title = 'The "best" bread'   # the headline
date = 2026-12-31T08:00:00+08:00
made = "2026-12-30"
draft = false
weight = 1.0
tags = [ "rye", 'wheat' ] # two
topics = [
  "bread", # first
  "cake",
]
params.color = "red"
quote = """
two
lines"""

[author]
  name = "Ada"
  "home page" = "https://example.com/#top"

[author.mail]
work = "a@example.com"

[[links]]
url = "a"
`
const isDate = (path: (string | number)[]) => ['date', 'made', 'until'].includes(String(path[0]))
const change = (by: Data, text = TEXT) =>
  editToml(text, { ...(readToml(text) as Data), ...by }, { isDate })
const author = (by: Data) => ({ author: { ...(readToml(TEXT).author as Data), ...by } })

it('a value that changes changes its own text alone', () => {
  expect(change({})).toBe(TEXT)
  expect(change({ title: 'New # one' })).toBe(TEXT.replace('The "best" bread', 'New # one'))
  expect(change({ title: "It's" })).toBe(TEXT.replace(`'The "best" bread'`, `"It's"`))
  expect(change({ draft: true })).toBe(TEXT.replace('false', 'true'))
  expect(change({ weight: 2 })).toBe(TEXT.replace('1.0', '2.0'))
  expect(change({ quote: 'one\nC:\\new "x"' })).toBe(
    TEXT.replace('"""\ntwo\nlines"""', '"""\none\nC:\\\\new \\"x\\""""'),
  )
  expect(change({ params: { color: 'blue' } })).toBe(TEXT.replace('"red"', '"blue"'))
  expect(change(author({ name: 'Eva', 'home page': 'x' }))).toBe(
    TEXT.replace('Ada', 'Eva').replace('https://example.com/#top', 'x'),
  )
  expect(change(author({ mail: { work: 'b' } }))).toBe(TEXT.replace('a@example.com', 'b'))
  const windows = TEXT.replace(/\n/g, '\r\n')
  expect(change({ draft: true, extra: 'x' }, windows)).toBe(
    windows.replace('false', 'true').replace('lines"""\r\n', 'lines"""\r\nextra = "x"\r\n'),
  )
})

it('a new key goes behind its neighbours, and one taken away takes its line', () => {
  expect(change({ until: '2027-01-02', image: 'a.png' })).toBe(
    TEXT.replace('lines"""\n', 'lines"""\nuntil = 2027-01-02\nimage = "a.png"\n'),
  )
  expect(change(author({ age: 36 }))).toBe(TEXT.replace('#top"\n', '#top"\n  age = 36\n'))
  expect(change({ params: { color: 'red', 'a b': [1] } })).toBe(
    TEXT.replace('"red"\n', '"red"\nparams."a b" = [1]\n'),
  )
  expect(change({ seo: { title: 'x', on: true } })).toContain(
    'lines"""\nseo = { title = "x", on = true }\n',
  )
  const without = (name: string) => {
    const { [name]: _, ...rest } = readToml(TEXT)
    return editToml(TEXT, rest)
  }
  expect(without('draft')).toBe(TEXT.replace('draft = false\n', ''))
  expect(without('topics')).toBe(TEXT.replace(/topics[^]*?\n\]\n/, ''))
  expect(without('author')).toBe(TEXT.replace(/\[author\][^]*(?=\[\[links)/, ''))
  expect(change({ a: 1 }, '')).toBe('a = 1\n')
  expect(change({ a: 1 }, '# note\n[b]\nc = 1\n')).toBe('# note\na = 1\n[b]\nc = 1\n')
  expect(change({ b: { c: 1, d: 2 } }, '[b]\nc = 1')).toBe('[b]\nc = 1\nd = 2\n')
})

it('a list keeps the text of its other items', () => {
  expect(change({ tags: ['rye', 'wheat', 'oat'] })).toBe(TEXT.replace(`'wheat'`, `'wheat', "oat"`))
  expect(change({ tags: ['wheat'] })).toBe(TEXT.replace(`"rye", `, ''))
  expect(change({ tags: ['rye'] })).toBe(TEXT.replace(`, 'wheat'`, ''))
  expect(change({ tags: ['rye', 'oat'] })).toBe(TEXT.replace(`'wheat'`, `'oat'`))
  expect(change({ tags: [] })).toBe(TEXT.replace(`[ "rye", 'wheat' ]`, '[]'))
  expect(change({ topics: ['bread', 'cake', 'pie'] })).toBe(
    TEXT.replace('  "cake",\n', '  "cake",\n  "pie",\n'),
  )
  expect(change({ topics: ['bread'] })).toBe(TEXT.replace('  "cake",\n', ''))
  expect(change({ topics: ['pie', 'cake'] })).toBe(TEXT.replace('"bread"', '"pie"'))
})

it('a date and a text keep their kind', () => {
  expect(readToml(TEXT)).toMatchObject({ date: '2026-12-31T08:00:00+08:00', made: '2026-12-30' })
  expect(change({ date: '2027-01-01' })).toContain('date = 2027-01-01\n')
  expect(change({ made: '2027-01-01' })).toContain('made = "2027-01-01"\n')
  expect(change({ title: '2027-01-01' })).toContain(`title = '2027-01-01'`)
  expect(change({ note: '2027-01-01' })).toContain('note = "2027-01-01"')
})

it('a group on one line and a moved item keep the text of what did not change', () => {
  const params = `params = {date = 2026-10-12T08:30:00.123456Z, made = "2026-01-02", label = 'A', at = [1.0, 2]}\n`
  const { params: old } = readToml(params) as { params: Data }
  expect(change({ params: { ...old, label: 'B', at: [2, 1], on: true } }, params)).toBe(
    params.replace(`'A', at = [1.0, 2]}`, `'B', at = [2, 1.0], on = true }`).replace('{', '{ '),
  )
  const { made: _, ...less } = old
  expect(change({ params: less }, params)).toBe(
    params.replace('made = "2026-01-02", ', '').replace('{', '{ ').replace('}', ' }'),
  )
  const days = 'days = [2026-10-12T08:30:00.123456Z, 2026-10-13]\n'
  const [first, second] = readToml(days).days as string[]
  expect(change({ days: [second, first] }, days)).toBe(
    'days = [2026-10-13, 2026-10-12T08:30:00.123456Z]\n',
  )
  expect(() => change({ a: { b: { c: 2 } } }, 'a = { b.c = 1 }\n')).toThrow(DataError)
})

it('a list with several items on a line loses only the one', () => {
  const tags = 'tags = [\n  "bread", "cake",\n]\n'
  expect(change({ tags: ['bread'] }, tags)).toBe('tags = [\n  "bread",\n]\n')
  expect(change({ tags: ['bread', 'cake', 'pie'] }, tags)).toBe(
    tags.replace('"cake"', '"cake", "pie"'),
  )
  expect(change({ tags: ['a'] }, 'tags = [\n  "a",\n  "b"]\n')).toBe('tags = [\n  "a"]\n')
  const noted = 'tags = [\n  # sour\n  "rye", # dark\n  "oat" # light\n]\n'
  expect(change({ tags: ['oat', 'rye', 'pie'] }, noted)).toBe(
    'tags = [\n  "oat", # light\n  # sour\n  "rye", # dark\n  "pie"\n]\n',
  )
})

it('what has no place is refused', () => {
  expect(() => change({ links: [{ url: 'b' }] })).toThrow(DataError)
  expect(() => change({ title: '\ud800' })).toThrow(DataError)
  expect(() => readToml('a = ')).toThrow(DataError)
  expect(() => readToml('id = 12345678901234567890')).toThrow(DataError)
})
