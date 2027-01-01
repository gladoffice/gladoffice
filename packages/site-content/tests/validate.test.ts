// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { expectBudget } from '../../../tools/testing/perf-gate.mjs'
import { contentsOf, readConfig, type Field } from '../src/config'
import { dateFormat, readDate, writeDate } from '../src/dates'
import { problemsIn } from '../src/validate'

const content = (fields: string, more = '') =>
  contentsOf(
    readConfig(
      `i18n: { locales: [en, fr] }\ncontent: [{ name: a, type: file, path: a.yml, ${more} fields: [${fields}] }]`,
    ).items,
  )[0]!
const said = (fields: string, values: unknown, was?: unknown) =>
  problemsIn(content(fields).fields, values, was).map(({ at, reason, detail }) =>
    [at, reason, detail].filter(Boolean).join(' '),
  )

it('each kind of field is checked before a save', () => {
  const fields = `{ name: t, type: string, required: true }, { name: p, type: string, pattern: { regex: '^a', message: Begin with a } },
    { name: s, type: text, options: { minlength: 2, maxlength: 3 } }, { name: n, type: number, options: { min: 1, max: 5 } },
    { name: d, type: date }, { name: c, type: color }, { name: x, type: select, options: { values: [a, { value: b, label: B }] } },
    { name: l, type: string, list: { min: 2, max: 3 } }, { name: o, type: object, fields: [{ name: i, type: string, required: true }] }`
  expect(
    said(fields, {
      p: 'b',
      s: 'long',
      n: 9,
      d: '2026-02-30',
      c: 'red',
      x: 'z',
      l: ['q'],
      o: { j: 1 },
    }),
  ).toEqual([
    't required',
    'p pattern Begin with a',
    's long 3',
    'n high 5',
    'd type',
    'c type',
    'x choice',
    'l few 2',
    'o.i required',
  ])
  expect(
    said(fields, {
      t: 'x',
      p: 'ab',
      s: 'abc',
      n: 1,
      d: '2026-02-28',
      c: '#fff',
      x: 'b',
      l: ['a', 'b'],
      o: { i: 'x' },
    }),
  ).toEqual([])
})

it('a value the file has already does not stop a save', () => {
  expect(
    said(
      '{ name: c, type: color }, { name: t, type: string }',
      { c: 'red', t: 'new' },
      { c: 'red' },
    ),
  ).toEqual([])
})

it('a field that cannot be changed here is not asked for', () => {
  expect(
    said(
      '{ name: b, type: block, required: true }, { name: r, type: string, readonly: true, required: true }',
      {},
    ),
  ).toEqual([])
})

it('a field with languages is checked in each', () => {
  const { fields, locales } = content(
    '{ name: t, type: string, required: true, localized: true }',
    'i18n: { scheme: fields },',
  )
  expect(problemsIn(fields, { t: { en: 'x' } }, undefined, locales)).toEqual([
    { at: 't.fr', reason: 'required' },
  ])
})

it('a date is read and written in the field’s own form', () => {
  const form = "dd.MM.yyyy 'at' HH:mm"
  expect(writeDate('2026-12-31T09:05', form)).toBe('31.12.2026 at 09:05')
  expect(readDate('31.12.2026 at 09:05', form)).toBe('2026-12-31T09:05:00')
  expect(readDate('31.02.2026 at 09:05', form)).toBeUndefined()
  // an offset is this device's in a new date, and any in one that is there
  const zoned = "yyyy-MM-dd'T'HH:mm:ssXXX"
  expect(dateFormat({ options: { format: zoned } } as unknown as Field)).toBe(zoned)
  expect(writeDate('2026-12-31T09:05', zoned)).toMatch(/^2026-12-31T09:05:00(?:Z|[+-]\d\d:\d\d)$/)
  expect(writeDate('2026-12-31T09:05', 'yyyy-MM-dd HH:mm:ss xx')).toMatch(/ [+-]\d{4}$/)
  expect(readDate('2026-12-31T09:05:00-08:00', zoned)).toBe('2026-12-31T09:05:00')
  expect(readDate('2026-12-31T09:05:00+01:60', zoned)).toBeUndefined()
  // a file that has another form keeps it, but gets no other text
  const date = '{ name: d, type: date }'
  expect(said(date, { d: '2026/12/01' }, { d: '2026/12/01' })).toEqual([])
  expect(said(date, { d: 'typo' }, { d: '2026/12/01' })).toEqual(['d type'])
})

it('a pattern that would take for ever does not', () => {
  const at = (regex: string, value: string) => {
    const { fields } = content(`{ name: t, type: string, pattern: '${regex}' }`)
    const began = Date.now()
    const found = problemsIn(fields, { t: value }).length
    expectBudget(expect, `the pattern ${regex}, ms`, Date.now() - began, 3000)
    return found
  }
  const title = 'A normal title of an article with some words: yes'
  expect(at('^(\\w+\\s?)*$', title)).toBe(0)
  expect(at('^Title: (\\w+\\s?)*$', `Title: ${title}`)).toBe(0)
  // the usual form of an address repeats too, and is checked
  expect(at('^[a-z0-9]+(-[a-z0-9]+)*$', `${'a-long-address-'.repeat(5)}end`)).toBe(0)
  expect(at('^[a-z0-9]+(-[a-z0-9]+)*$', `${'a-long-address-'.repeat(5)}End`)).toBe(1)
})
