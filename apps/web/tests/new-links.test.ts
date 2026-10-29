// SPDX-License-Identifier: Apache-2.0
// New links (docs/spec/shell.md, New links).
import { expect, it } from 'vitest'
import { homeCategories, readHashRoute } from '../src/file-kind'
import { newCardRoute, newRoute } from '../src/new-links'

const route = (hash: string) => newRoute(readHashRoute(hash))

it('new links name a document and its first format', () => {
  const cases: [string, string, string | undefined][] = [
    ...['doc', 'docs', 'document'].map((a): [string, string, undefined] => [a, 'docs', undefined]),
    ...['docx', 'word'].map((a): [string, string, string] => [a, 'docs', 'docx']),
    ...['sheet', 'sheets', 'spreadsheet'].map((a): [string, string, undefined] => [
      a,
      'sheets',
      undefined,
    ]),
    // Sheets has no CSV start: csv is a workbook
    ...['xlsx', 'xls', 'excel', 'csv'].map((a): [string, string, string] => [a, 'sheets', 'xlsx']),
    ...['slides', 'slide', 'presentation'].map((a): [string, string, undefined] => [
      a,
      'slides',
      undefined,
    ]),
    ...['pptx', 'ppt', 'powerpoint'].map((a): [string, string, string] => [a, 'slides', 'pptx']),
    ['pdf', 'pdf', undefined],
    ['design', 'design', undefined],
    ...['site', 'app', 'website', 'web', 'mobile'].map((a): [string, string, undefined] => [
      a,
      'web',
      undefined,
    ]),
    ...['text', 'txt', 'code'].map((a): [string, string, undefined] => [a, 'code', undefined]),
    ...['md', 'markdown'].map((a): [string, string, string] => [a, 'code', 'md']),
    ...['music', 'sound', 'song', 'score', 'scores'].map((a): [string, string, undefined] => [
      a,
      'music',
      undefined,
    ]),
  ]
  for (const [alias, category, format] of cases)
    expect(route(`#/new/${alias}`), alias).toEqual({
      target: { category, ...(format ? { format } : {}) },
    })
})

it('a new link ignores case and sends an unknown type to Home', () => {
  expect(route('#/new/DocX')).toEqual({ target: { category: 'docs', format: 'docx' } })
  expect(route('#/new/Word/')).toEqual({ target: { category: 'docs', format: 'docx' } })
  expect(route('#/new/slides?x=1')).toEqual({ target: { category: 'slides' } })
  // Home: `new`, an unknown type, and html, which no longer is an alias
  for (const hash of ['#/new', '#/new/', '#/new/nothing', '#/new/html', '#/new/doc/extra'])
    expect(route(hash), hash).toEqual({})
  // other routes are not new links
  for (const hash of ['#/home', '#/newer', '#/2f6c-tab', '#/templates/new'])
    expect(route(hash), hash).toBeUndefined()
})

it('each Home card has a new link', () => {
  expect(homeCategories.map(({ id }) => newCardRoute(id))).toEqual([
    '#/new/doc',
    '#/new/sheet',
    '#/new/slides',
    '#/new/design',
    '#/new/site',
    '#/new/pdf',
    '#/new/text',
    '#/new/music',
  ])
  for (const { id } of homeCategories)
    expect(route(newCardRoute(id))).toEqual({ target: { category: id } })
})
