// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { readConfig, contentsOf, type SingleFile } from '../src/config'
import { DataError, newValues, readEntry, withoutEmpty, writeEntry, type Data } from '../src/entry'
import { editData, readData } from '../src/yaml-edit'

const shape = (fields: string, path = 'a.md') =>
  contentsOf(
    readConfig(`content: [{ name: a, type: file, path: ${path}, fields: [${fields}] }]`).items,
  )[0] as SingleFile
const POST = shape(
  '{ name: title, type: string }, { name: date, type: date }, { name: tags, type: string, list: true }, { name: draft, type: boolean }, { name: seo, type: object, fields: [{ name: since, type: date }] }, { name: body, type: rich-text }',
)
const change = (text: string, by: Data, content = POST) =>
  writeEntry(text, { ...(readEntry(text, content) as Data), ...by }, content)

const FILE = `---
# written by hand
title: 'It''s here'   # the headline
date: 2026-12-31
unknown: { deep: [1,2],   odd: yes }
tags:
  - bread   # first
  - cake

weight: 010
quote: >-
  two
  lines
---

# Hello

Text\twith  spaces.  
`

it('an entry that was not changed is the same bytes', () => {
  for (const text of [
    FILE,
    FILE.replace(/\n/g, '\r\n'),
    `\ufeff${FILE}`,
    'no front matter',
    '',
    '---\n---\n',
  ])
    expect(writeEntry(text, readEntry(text, POST), POST)).toBe(text)
})

it('the file says how its front matter is written', () => {
  const toml = '+++\ntitle = "One"\ndate = 2026-12-31\n\n[seo]\nsince = 2026-01-01\n+++\n\nText.\n'
  expect(readEntry(toml, POST)).toEqual({
    title: 'One',
    date: '2026-12-31',
    seo: { since: '2026-01-01' },
    body: 'Text.\n',
  })
  // a line that would end the front matter
  const summary = 'Before\n+++\nAfter'
  expect(readEntry(change(toml, { summary }), POST)).toMatchObject({ summary, body: 'Text.\n' })
  for (const text of [toml, toml.replace(/\n/g, '\r\n'), `\ufeff${toml}`, '+++\n+++\n'])
    expect(writeEntry(text, readEntry(text, POST), POST)).toBe(text)
  expect(change(toml, { title: 'Two', tags: ['a'] })).toBe(
    toml.replace('One', 'Two').replace('12-31\n', '12-31\ntags = ["a"]\n'),
  )
  expect(change(toml, { body: 'New.\n' })).toBe(toml.replace('Text', 'New'))
  // the configuration counts for what has none yet
  const own = { ...POST, format: 'toml-front-matter' as const }
  expect(writeEntry('', { body: 'Hi.\n', date: '2026-12-31', title: 'A' }, own)).toBe(
    '+++\ntitle = "A"\ndate = 2026-12-31\n+++\n\nHi.\n',
  )
  expect(change(FILE, { title: 'x' }, own)).toMatch(/^---\n/)
})

it('front matter this app does not write is refused', () => {
  for (const text of [
    '---js\nconst a = 1\n---\nText',
    '---json\n{}\n---\n',
    '{\n  "title": "a"\n}\nText',
  ])
    expect(() => readEntry(text, POST), text).toThrow(DataError)
  expect(readEntry('{ braces } alone', POST)).toEqual({ body: '{ braces } alone' })
})

it('a changed value changes its own text alone', () => {
  expect(change(FILE, { title: "She's here" })).toBe(FILE.replace("It''s", "She''s"))
  expect(change(FILE, { date: '2027-01-02' })).toBe(FILE.replace('2026-12-31', '2027-01-02'))
  expect(change(FILE, { tags: ['bread', 'pie'] })).toBe(FILE.replace('- cake', '- pie'))
  expect(change(FILE, { tags: ['cake'] })).toBe(FILE.replace('  - bread   # first\n', ''))
  expect(change(FILE, { tags: ['bread', 'cake', 'a: b'] })).toBe(
    FILE.replace('  - cake\n', '  - cake\n  - "a: b"\n'),
  )
  expect(change(FILE, { quote: 'one\nmore' })).toContain(
    'weight: 010\nquote: >-\n  one\n\n  more\n---',
  )
  expect(change(FILE, { body: 'New.\n' })).toBe(`${FILE.slice(0, FILE.indexOf('# Hello'))}New.\n`)
})

it('a new value goes to the end, and one taken away takes its line', () => {
  expect(change(FILE, { draft: true })).toBe(FILE.replace('  lines\n', '  lines\ndraft: true\n'))
  const { unknown: _, ...rest } = readEntry(FILE, POST) as Data
  expect(writeEntry(FILE, rest, POST)).toBe(FILE.replace(/unknown.*\n/, ''))
})

it('Windows line ends stay, and a new line has them too', () => {
  const text = FILE.replace(/\n/g, '\r\n')
  expect(change(text, { draft: true, title: 'x' })).toBe(
    FILE.replace('  lines\n', '  lines\ndraft: true\n')
      .replace("It''s here", 'x')
      .replace(/\n/g, '\r\n'),
  )
  const body = String((readEntry(text, POST) as Data).body).replace(/\r/g, '')
  expect(change(text, { body: body.replace('Text', 'More\ntext') })).toBe(
    text.replace('Text', 'More\r\ntext'),
  )
})

it('text that other readers take for a date or a switch is quoted, a date is not', () => {
  const made = writeEntry(
    '',
    {
      title: '2026-12-31',
      date: '2026-12-31',
      tags: ['yes', 'a'],
      seo: { since: '2027-01-01' },
      body: 'Hi\n',
    },
    POST,
  )
  expect(made).toBe(
    '---\ntitle: "2026-12-31"\ndate: 2026-12-31\ntags: ["yes", a]\nseo:\n  since: 2027-01-01\n---\n\nHi\n',
  )
})

it('a file without front matter gets one, and an empty body its first text', () => {
  expect(change('Hi\n', { title: 'T' })).toBe('---\ntitle: T\n---\n\nHi\n')
  expect(change('---\ntitle: T\n---\n', { body: 'Hi\n' })).toBe('---\ntitle: T\n---\n\nHi\n')
})

it('JSON keeps its indents, its order and the text of its numbers', () => {
  const text = '{\n\t"a": 1.50,\n\t"list": [1, 2, 3],\n\t"in": {\n\t\t"b": "x\\/y"\n\t}\n}\n'
  const data = () => readData(text, true) as any
  const edit = (by: (data: any) => void) => {
    const next = data()
    by(next)
    return editData(text, next, { json: true })
  }
  expect(edit((d) => (d.in.b = 'z'))).toBe(text.replace('"x\\/y"', '"z"'))
  expect(edit((d) => (d.in.c = { d: [true] }))).toBe(
    text.replace('y"\n', 'y",\n\t\t"c": {\n\t\t\t"d": [\n\t\t\t\ttrue\n\t\t\t]\n\t\t}\n'),
  )
  expect(edit((d) => delete d.in)).toBe('{\n\t"a": 1.50,\n\t"list": [1, 2, 3]\n}\n')
  expect(edit((d) => delete d.a)).toBe(text.replace('"a": 1.50,\n\t', ''))
  expect(edit((d) => (d.list = [1, 3, 4]))).toBe(text.replace('2, 3', '3, 4'))
  expect(edit((d) => d.list.push(4))).toBe(text.replace('3]', '3, 4]'))
})

it('a list of objects keeps keys no field knows', () => {
  const text = 'links:\n  - url: a # one\n    x: 1\n  - url: b\n    x: 2\n'
  const links = [
    { url: 'a', x: 1 },
    { url: 'c', x: 2 },
    { url: 'd', own: true },
  ]
  expect(editData(text, { links })).toBe(
    text.replace('url: b', 'url: c') + '  - url: d\n    own: true\n',
  )
})

it('anchors keep their meaning', () => {
  const text = 'a: &x { n: 1 }\nb: *x\n'
  const out = editData(text, { a: { n: 2 }, b: { n: 1 } })
  expect(readData(out)).toEqual({ a: { n: 2 }, b: { n: 1 } })
})

it('any change of any values reads back as those values, and leaves other lines alone', () => {
  let seed = 7
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const words = [
    'a',
    '',
    'yes',
    '#x',
    'a: b',
    '- c',
    'two\nlines',
    'end\n',
    ' lead',
    '2026-01-01',
    '"q"',
    "it's",
    '[x',
    '12',
    'é',
    '\ttab',
    'a #b',
    'null',
    '~',
    '!t',
    '*x',
    'a\n\n  b',
  ]
  const value = (depth: number): unknown => {
    const kind = next(depth ? 7 : 5)
    if (kind === 5) return Array.from({ length: next(4) }, () => value(depth - 1))
    if (kind === 6)
      return Object.fromEntries(
        Array.from({ length: next(4) }, () => ['k' + next(6), value(depth - 1)]),
      )
    return kind === 4 ? [next(100), true, null, 1.5][next(4)] : words[next(words.length)]
  }
  const mutate = (old: any, depth: number): any => {
    if (Array.isArray(old) && next(3)) {
      const out = [...old]
      if (next(2)) out.splice(next(out.length + 1), next(3), ...(next(2) ? [value(1)] : []))
      else if (out.length) out[next(out.length)] = value(1)
      return out
    }
    if (old && typeof old === 'object' && !Array.isArray(old) && next(4)) {
      const out = { ...old }
      const keys = Object.keys(out)
      for (const key of keys)
        if (!next(3)) {
          if (next(2)) delete out[key]
          else out[key] = mutate(out[key], depth - 1)
        }
      if (!next(3)) out['n' + next(5)] = value(1)
      return out
    }
    return value(depth)
  }
  for (let round = 0; round < 1500; round++) {
    const json = next(3) === 0
    const start = Object.fromEntries(
      Array.from({ length: 1 + next(5) }, (_, i) => ['k' + i, value(2)]),
    )
    let text = json
      ? JSON.stringify(start, null, [undefined, 2, '\t'][next(3)])
      : editData('', start)
    if (!json) text = text.replace(/^(k\d: \w+)$/gm, '$1  # note').replace(/^k2/m, '\n# above\nk2')
    const was = readData(text, json) as Data
    const wanted = { ...was, ['k' + next(5)]: mutate(was.k0, 2) }
    const out = editData(text, wanted, { json })
    expect(readData(out, json)).toEqual(wanted)
    if (!json && /# above/.test(text)) expect(out).toContain('# above')
  }
})

it('a field left or made empty is not written, one the file has empty stays', () => {
  const values = { title: '', tags: [], seo: { since: '' }, draft: false, x: '' }
  expect(withoutEmpty(values, { title: '' }, POST.fields)).toEqual({
    title: '',
    draft: false,
    x: '',
  })
})

it('a new entry starts with the defaults and today', () => {
  const { fields } = shape(
    "{ name: a, type: string, default: x }, { name: b, type: boolean, required: true }, { name: c, type: boolean },{ name: d, type: date }, { name: e, type: date, options: { format: 'dd.MM.yyyy' } }, { name: z, type: date, options: { format: 'MMM d' } }",
  )
  expect(newValues(fields, '2026-12-31T10:00:00')).toEqual({
    a: 'x',
    b: false,
    d: '2026-12-31',
    e: '31.12.2026',
  })
})

it('a new file has its keys in the order of the configuration', () => {
  const content = shape('{ name: a, type: string }, { name: b, type: string }')
  expect(writeEntry('', { body: 'Text\n', b: '2', a: '1' }, content)).toBe(
    '---\na: "1"\nb: "2"\n---\n\nText\n',
  )
})

it('a number nobody changed keeps its digits, also when its item moves', () => {
  const list = 'l:\n  - id: 12345678901234567890 # one\n    v: 1.50\n  - id: 0x10\n'
  const { l } = readData(list) as { l: Data[] }
  expect(editData(list, { l: [l[1], l[0]] })).toBe(
    'l:\n  - id: 0x10\n  - id: 12345678901234567890 # one\n    v: 1.50\n',
  )
  const moved = editData(list, { l: [l[1], { ...l[0], n: 'x' }] })
  expect(moved).toContain('id: 12345678901234567890')
  const json = '{ "l": [{ "id": 12345678901234567890 }, { "id": 1.0 }] }'
  const items = (readData(json, true) as { l: Data[] }).l
  expect(editData(json, { l: [items[1], { ...items[0], n: 'x' }] }, { json: true })).toMatch(
    /"id": *1\.0.*"id": *12345678901234567890/s,
  )
})

it('a list with two numbers that look the same here is not put in another order', () => {
  const [one, two] = ['9007199254740992', '9007199254740993']
  const same = Number(one)
  for (const json of [false, true]) {
    const ids = `{"ids": [${one}, ${two}, 8]}\n`
    for (const wanted of [[same, 8, same], [same, 8], [8, same, same], [same]])
      expect(() => editData(ids, { ids: wanted }, { json }), `${wanted}`).toThrow(DataError)
    expect(editData(ids, { ids: [same, same, 9] }, { json })).toBe(ids.replace('8', '9'))
    expect(editData(ids, { ids: [same, same, 8, 9] }, { json })).toBe(ids.replace('8', '8, 9'))
  }
  const posts = `l:\n  - id: ${one}\n    t: a\n  - id: ${two}\n    t: b\n`
  const post = (t: string) => ({ id: same, t })
  expect(editData(posts, { l: [post('a'), post('c')] })).toBe(posts.replace('t: b', 't: c'))
  for (const l of [[post('c')], [post('b'), post('a')], [post('b'), post('c')]])
    expect(() => editData(posts, { l })).toThrow(DataError)
})

it('the comment behind an item moves with it, and a new item has none', () => {
  const text = 'tags:\n  - a # first\n  - b   # second\n  - c\nend: 1\n'
  const tags = (...wanted: string[]) => editData(text, { tags: wanted, end: 1 })
  const made = (...items: string[]) =>
    `tags:\n${items.map((each) => `  - ${each}\n`).join('')}end: 1\n`
  const [a, b] = ['a # first', 'b   # second']
  expect(tags('b', 'a', 'c')).toBe(made(b, a, 'c'))
  expect(tags('c', 'b', 'a')).toBe(made('c', b, a))
  expect(tags('d', 'a', 'b', 'c')).toBe(made('d', a, b, 'c'))
  expect(tags('a', 'd', 'c')).toBe(made(a, 'd   # second', 'c'))
  expect(editData(text.replace(/\n/g, '\r\n'), { tags: ['b', 'a', 'c'], end: 1 })).toBe(
    made(b, a, 'c').replace(/\n/g, '\r\n'),
  )
  const nav = 'nav:\n  - name: A # in a\n    url: /a # about a\n  - name: B\n    url: /b\n'
  const list = (readData(nav) as { nav: Data[] }).nav
  expect(editData(nav, { nav: [{ name: 'C', url: '/c' }, ...list] })).toBe(
    nav.replace('nav:\n', 'nav:\n  - name: C\n    url: /c\n'),
  )
})

it('a comment between a key and its value stays when the value changes', () => {
  const change = (text: string, a: unknown) => editData(`${text}b:   1\n`, { a, b: 1 })
  const list = 'a: # note\n  # more\n  - x\n'
  expect(change(list, [{ u: 1 }])).toBe('a: # note\n  # more\n  - u: 1\nb:   1\n')
  expect(change(list, [])).toBe('a: # note\n  # more\n  []\nb:   1\n')
  expect(change('a: # note\n  text\n', 'other')).toBe('a: # note\n  other\nb:   1\n')
  const empty = 'a: # note\n'
  expect(change(empty, 'other')).toBe('a: other # note\nb:   1\n')
  expect(change(empty, ['x'])).toBe('a: [x] # note\nb:   1\n')
  expect(change(empty, [{ u: 1 }])).toBe('a: # note\n  - u: 1\nb:   1\n')
  expect(editData('a: # note\r\n  - x\r\n', { a: [{ u: 1 }] })).toBe('a: # note\r\n  - u: 1\r\n')
})

it('a sign for the start of the line stays in the lines that did not change', () => {
  expect(change('one\rtwo\nthree\n', { body: 'one\ntwo\nfour\n' })).toBe('one\rtwo\nfour\n')
  expect(change('one\rtwo\nthree\n', { body: 'one\ntwo\nmore\nthree\n' })).toBe(
    'one\rtwo\nmore\nthree\n',
  )
  // two changes in a file with mixed line ends
  expect(change('a\r\nb\nc\r\nd\n', { body: 'A\nb\nc\nD\n' })).toBe('A\r\nb\nc\r\nD\n')
  expect(change('one\rtwo\r', { body: 'one\nmore\ntwo\n' })).toBe('one\rmore\rtwo\r')
})

it('the ways for difficult values keep the comments and the digits of the others', () => {
  const anchored = 'author: &a Ada\neditor: *a\nzip: 0123 # keep\nver: 1.10\n'
  const was = readData(anchored) as Data
  expect(editData(anchored, { ...was, author: 'Bob' })).toBe(
    'author: Bob\neditor: Ada\nzip: 0123 # keep\nver: 1.10\n',
  )
  const plain = 'zip: 0123\ntweet: 1234567890123456789\nseo: x # c\n'
  const seo = [{ a: 'x\n---\ny' }]
  const out = editData(plain, { ...(readData(plain) as Data), seo })
  expect(out).toContain('zip: 0123\ntweet: 1234567890123456789\n')
  expect(readData(out)).toMatchObject({ seo })
  const flow = 'l: [12345678901234567890, 1.10]\n'
  const { l } = readData(flow) as { l: unknown[] }
  expect(editData(flow, { l: [...l, [{ a: 'a\r\nb' }]] })).toContain(
    '- 12345678901234567890\n  - 1.10\n',
  )
})

it('a key of the front matter that is called body stays', () => {
  const text = '---\ntitle: a\nbody: keep me\n---\nText\n'
  expect(change(text, { title: 'b' })).toBe(text.replace('title: a', 'title: b'))
  expect(change(text, { body: 'New\n' })).toBe(text.replace('Text', 'New'))
})
