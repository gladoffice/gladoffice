// SPDX-License-Identifier: Apache-2.0
// Home's recent list (docs/spec/shell.md, Recent files): starred files first, then the
// chosen order; stars of files no longer in the list are dropped.
import { expect, it } from 'vitest'
import type { OfficeFile } from '@gladoffice/platform'
import { keepPlaces, keptStars, orderRecent } from '../src/recent-order'

const file = (id: string, name: string): OfficeFile => ({
  id,
  name,
  bytes: new Uint8Array(),
  mimeType: 'application/octet-stream',
  lastModified: 1,
})
// the platform lists recent files last opened first
const files = [file('a', 'zebra.docx'), file('b', 'Äpfel.xlsx'), file('c', 'apple.pdf')]
const ids = (list: OfficeFile[]) => list.map((entry) => entry.id)

it('starred files come first in either order', () => {
  expect(ids(orderRecent(files, { sort: 'date', starred: ['c'], lang: 'en' }))).toEqual([
    'c',
    'a',
    'b',
  ])
  expect(ids(orderRecent(files, { sort: 'name', starred: ['a', 'b'], lang: 'en' }))).toEqual([
    'b',
    'a',
    'c',
  ])
})

it('sorting by name follows the interface language', () => {
  // German and English put Ä with A; Swedish sorts it after Z
  expect(ids(orderRecent(files, { sort: 'name', starred: [], lang: 'de' }))).toEqual([
    'b',
    'c',
    'a',
  ])
  expect(ids(orderRecent(files, { sort: 'name', starred: [], lang: 'sv' }))).toEqual([
    'c',
    'a',
    'b',
  ])
  // the date order is the platform's, untouched
  expect(ids(orderRecent(files, { sort: 'date', starred: [], lang: 'en' }))).toEqual([
    'a',
    'b',
    'c',
  ])
})

it('files that join keep the rows in place: new ones go to the end, in their order', () => {
  expect(ids(keepPlaces(files, ['c', 'gone']))).toEqual(['c', 'a', 'b'])
  expect(ids(keepPlaces(files, []))).toEqual(['a', 'b', 'c'])
})

it('stars of forgotten files are dropped', () => {
  expect(keptStars(['a', 'gone', 'c'], files)).toEqual(['a', 'c'])
})
