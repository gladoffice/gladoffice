// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { buildIndex, search } from '../src/command-search/build'
import type { SearchCommand } from '../src/command-search/types'

// docs/spec/command-search.md, Ranking: the shared tiers (search-rank.test.ts) over a command's
// name, English name, aliases and menu path
const command = (id: string, name: string, extra: Partial<SearchCommand> = {}): SearchCommand => ({
  id,
  name,
  path: ['Menu'],
  place: 'menu',
  ...extra,
})
const ids = (results: SearchCommand[]) => results.map((result) => result.id)

it('command search ranks exact, prefix, word starts, all words, then partial', () => {
  const index = buildIndex([
    command('a', 'Flip horizontal'),
    command('b', 'Rotate image'),
    command('c', 'Rotate'),
    command('d', 'Image rotation'),
    command('e', 'Crop to selection', { path: ['Image', 'Selection'] }),
  ])
  expect(ids(search(index, 'rotate'))).toEqual(['c', 'b'])
  expect(ids(search(index, 'rot'))).toEqual(['c', 'b', 'd'])
  // the name that starts with the query first
  expect(ids(search(index, 'image rot'))).toEqual(['d', 'b'])
  // the menu path counts as a text the words may appear in
  expect(ids(search(index, 'crop image'))).toEqual(['e'])
  // no fuzzy letter skipping; partial matches only when nothing matched whole
  expect(ids(search(index, 'crsel'))).toEqual([])
  expect(ids(search(index, 'flip vertical'))).toEqual(['a'])
})

it('a menu path is never an exact match: a name that starts with the query ranks above a whole menu', () => {
  // review of 2026-12-17: "select" in an editor with a Select menu put All and Inverse first
  const index = buildIndex([
    command('all', 'All', { path: ['Select'] }),
    command('inverse', 'Inverse', { path: ['Select'] }),
    command('tool', 'Select tool', { path: ['Tools'] }),
    command('rect', 'Rectangle select', { path: ['Tools'] }),
  ])
  expect(ids(search(index, 'select'))).toEqual(['tool', 'rect', 'all', 'inverse'])
  // the path still holds words of a query of several
  expect(ids(search(index, 'select all'))).toEqual(['all'])
})

it('command search ignores case and accents and matches CJK inside the name', () => {
  const index = buildIndex([
    command('fr', 'Insérer une équation'),
    command('zh', '旋转图像'),
    command('ja', '画像の回転'),
  ])
  expect(ids(search(index, 'EQUATION'))).toEqual(['fr'])
  expect(ids(search(index, 'inserer'))).toEqual(['fr'])
  expect(ids(search(index, '图像'))).toEqual(['zh'])
  expect(ids(search(index, '回転'))).toEqual(['ja'])
})

it('command search matches English names and aliases in both languages', () => {
  const index = buildIndex(
    [
      command('image.rotate', 'Drehen', { nameEn: 'Rotate' }),
      command('image.levels', 'Tonwerte', { nameEn: 'Levels' }),
      command('image.cutout', 'Hintergrund entfernen', { nameEn: 'Remove background' }),
    ],
    [
      { 'image.rotate': 'turn, angle, tilt', 'image.levels': 'brightness' },
      { 'image.levels': 'Helligkeit', 'image.cutout': 'Freistellen' },
    ],
  )
  expect(ids(search(index, 'rotate', [], 'de'))).toEqual(['image.rotate'])
  expect(ids(search(index, 'tilt', [], 'de'))).toEqual(['image.rotate'])
  expect(ids(search(index, 'bright', [], 'de'))).toEqual(['image.levels'])
  expect(ids(search(index, 'helligkeit', [], 'de'))).toEqual(['image.levels'])
  expect(ids(search(index, 'remove backgr', [], 'de'))).toEqual(['image.cutout'])
  expect(ids(search(index, 'freistellen', [], 'de'))).toEqual(['image.cutout'])
  // the name in the interface language beats the same text found only in an alias
  const both = buildIndex(
    [command('alias', 'Other'), command('name', 'Turn table')],
    [{ alias: 'turn table, spin' }],
  )
  expect(ids(search(both, 'turn tab'))).toEqual(['name', 'alias'])
})

it('ties: available before disabled, the shorter name, then the editor order; recent only with an empty query', () => {
  const index = buildIndex([
    command('a', 'Align top', { disabled: true }),
    command('b', 'Align middle'),
    command('c', 'Align end'),
  ])
  expect(ids(search(index, 'align'))).toEqual(['c', 'b', 'a'])
  // a typed query is not boosted by recent use
  expect(ids(search(index, 'align', ['b']))).toEqual(['c', 'b', 'a'])
  // an empty query lists the recent first, then the rest in the editor's order
  expect(ids(search(index, '', ['b']))).toEqual(['b', 'a', 'c'])
  // the first command with an id wins; empty ids are left out
  const deduped = buildIndex([command('a', 'One'), command('a', 'Two'), command('', 'None')])
  expect(deduped.map((entry) => entry.command.name)).toEqual(['One'])
})
