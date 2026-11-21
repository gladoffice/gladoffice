// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { buildIndex, search } from '../src/command-search/build'
import { matchScore, normalize } from '../src/command-search/match'
import type { SearchCommand } from '../src/command-search/types'

// docs/spec/command-search.md, Search quality
const command = (id: string, name: string, extra: Partial<SearchCommand> = {}): SearchCommand => ({
  id,
  name,
  path: ['Menu'],
  place: 'menu',
  ...extra,
})
const ids = (results: SearchCommand[]) => results.map((result) => result.id)

it('matcher ranks exact, prefix, word prefix, substring, then fuzzy', () => {
  const exact = matchScore('rotate', 'rotate')
  const prefix = matchScore('rot', 'rotate')
  const wordPrefix = matchScore('rot', 'image rotate')
  const substring = matchScore('tat', 'rotate')
  const fuzzy = matchScore('rte', 'rotate')
  expect(exact).toBeGreaterThan(prefix)
  expect(prefix).toBeGreaterThan(wordPrefix)
  expect(wordPrefix).toBeGreaterThan(substring)
  expect(substring).toBeGreaterThan(fuzzy)
  expect(fuzzy).toBeGreaterThan(0)
  expect(matchScore('xyz', 'rotate')).toBe(0)
  // several words: each the start of a word, in order
  expect(matchScore('ro im', 'rotate image')).toBeGreaterThan(matchScore('roim', 'rotate image'))
  // fewer gaps score higher
  expect(matchScore('rtt', 'rotate')).toBeGreaterThan(matchScore('rte', 'rotate'))

  const index = buildIndex([
    command('a', 'Flip horizontal'),
    command('b', 'Rotate image'),
    command('c', 'Rotate'),
    command('d', 'Image rotation'),
    command('e', 'Crop to selection'),
  ])
  expect(ids(search(index, 'rotate'))).toEqual(['c', 'b'])
  expect(ids(search(index, 'rot'))).toEqual(['c', 'b', 'd'])
  expect(ids(search(index, 'crsel'))).toEqual(['e'])
})

it('matcher ignores case and accents and matches CJK by substring', () => {
  expect(normalize('Élément  Ü…')).toBe('element u')
  expect(normalize('ＡＢＣ')).toBe('abc')
  // Japanese voiced marks stay: が is not か
  expect(normalize('が')).not.toBe(normalize('か'))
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

it('matcher matches English names and aliases in both languages', () => {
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
  expect(ids(search(index, 'rotate'))).toEqual(['image.rotate'])
  expect(ids(search(index, 'tilt'))).toEqual(['image.rotate'])
  expect(ids(search(index, 'bright'))).toEqual(['image.levels'])
  expect(ids(search(index, 'helligkeit'))).toEqual(['image.levels'])
  expect(ids(search(index, 'remove bg'))).toEqual(['image.cutout'])
  expect(ids(search(index, 'freistellen'))).toEqual(['image.cutout'])
  // the name in the interface language beats the same text as an alias
  const both = buildIndex(
    [command('alias', 'Other', { nameEn: 'Other' }), command('name', 'Turn')],
    [{ alias: 'turn' }],
  )
  expect(ids(search(both, 'turn'))).toEqual(['name', 'alias'])
})

it('recently used results rank first among equals', () => {
  const index = buildIndex([
    command('a', 'Align top'),
    command('b', 'Align mid'),
    command('c', 'Align end'),
  ])
  // equal matches keep the editor's order (a shorter name is the closer match otherwise)
  expect(ids(search(index, 'align'))).toEqual(['a', 'b', 'c'])
  expect(ids(search(index, 'align', ['c']))).toEqual(['c', 'a', 'b'])
  // an empty query lists the recent first, then the rest in the editor's order
  expect(ids(search(index, '', ['b']))).toEqual(['b', 'a', 'c'])
  // the boost never lifts a worse tier over a better one
  expect(ids(search(index, 'align top', ['c']))).toEqual(['a'])
  // the first command with an id wins; empty ids are left out
  const deduped = buildIndex([command('a', 'One'), command('a', 'Two'), command('', 'None')])
  expect(deduped.map((entry) => entry.command.name)).toEqual(['One'])
})
