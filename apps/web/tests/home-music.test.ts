// SPDX-License-Identifier: Apache-2.0
// Home's Music strip: which pieces it draws and how it names them (docs/spec/shell.md, Home › Music).
import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import type { LibraryCatalog } from '@gladoffice/music-library'
import {
  HOME_MUSIC_COUNT,
  composerShortName,
  homeMusicItems,
  pickHomeMusic,
  seededRandom,
} from '../src/home-music'

const catalog = JSON.parse(
  await readFile(
    new URL('../../../packages/music-library/library/catalog.json', import.meta.url),
    'utf8',
  ),
) as LibraryCatalog
const classical = catalog.pieces.filter((piece) => piece.collection === 'classical')

it('the Home music draw is weighted by popularity with Für Elise the likeliest first pick', () => {
  const firsts = new Map<string, number>()
  const random = seededRandom(7)
  for (let run = 0; run < 4000; run++) {
    const [first] = pickHomeMusic(classical, 1, random)
    firsts.set(first!.id, (firsts.get(first!.id) ?? 0) + 1)
  }
  const ranked = [...firsts].sort((a, b) => b[1] - a[1])
  expect(ranked[0]![0]).toBe('classical-beethoven-fur-elise')
  // a piece 10 points less popular is about half as likely
  const count = (id: string) => firsts.get(id) ?? 0
  const elise = count('classical-beethoven-fur-elise')
  const ninety = classical.filter((piece) => piece.popularity === 90).map((piece) => piece.id)
  const average = ninety.reduce((sum, id) => sum + count(id), 0) / ninety.length
  expect(average / elise).toBeGreaterThan(0.35)
  expect(average / elise).toBeLessThan(0.7)
  // only classical pieces, and the well-known ones dominate a draw
  const items = homeMusicItems(catalog, null, seededRandom(1))
  expect(items).toHaveLength(HOME_MUSIC_COUNT)
  for (const item of items)
    expect(classical.find((piece) => piece.id === item.id)?.popularity ?? 0).toBeGreaterThan(40)
})

it('the Home music draw repeats with the same seed and never repeats a piece', () => {
  const draw = (seed: number) => pickHomeMusic(classical, 10, seededRandom(seed)).map((p) => p.id)
  expect(draw(42)).toEqual(draw(42))
  expect(draw(42)).not.toEqual(draw(43))
  for (let seed = 0; seed < 50; seed++) expect(new Set(draw(seed)).size).toBe(10)
  expect(pickHomeMusic(classical.slice(0, 3), 10, seededRandom(1))).toHaveLength(3)
  expect(pickHomeMusic([], 10, seededRandom(1))).toEqual([])
})

it('composer short names drop given names and keep ambiguous or titled names', () => {
  const all = [
    'Ludwig van Beethoven',
    'Johann Sebastian Bach',
    'Johann Strauss I',
    'Johann Strauss II',
    'Frédéric Chopin',
    'Nikolai Rimsky-Korsakov',
    'Queen Liliʻuokalani',
    'Franz Xaver Gruber',
    'Carl Philipp Emanuel Bach',
    'Traditional',
  ]
  const short = (name: string) => composerShortName(name, all)
  expect(short('Ludwig van Beethoven')).toBe('Beethoven')
  expect(short('Frédéric Chopin')).toBe('Chopin')
  expect(short('Franz Xaver Gruber')).toBe('Gruber')
  expect(short('Nikolai Rimsky-Korsakov')).toBe('Rimsky-Korsakov')
  expect(short('Johann Strauss I')).toBe('Strauss I')
  expect(short('Johann Strauss II')).toBe('Strauss II')
  // two Bachs: the stored names stay
  expect(short('Johann Sebastian Bach')).toBe('Johann Sebastian Bach')
  expect(short('Queen Liliʻuokalani')).toBe('Queen Liliʻuokalani')
  expect(short('Traditional')).toBe('Traditional')
  // two spellings of one composer still share a surname
  expect(composerShortName('Nikolay Rimsky-Korsakov', [...all, 'Nikolay Rimsky-Korsakov'])).toBe(
    'Rimsky-Korsakov',
  )
})

it('Home music items use the names file of the interface language', () => {
  const elise = 'classical-beethoven-fur-elise'
  const items = homeMusicItems(
    { ...catalog, pieces: classical.filter((piece) => piece.id === elise) },
    { [elise]: ['致爱丽丝', '…'] },
    seededRandom(1),
  )
  expect(items).toEqual([
    {
      id: elise,
      name: '致爱丽丝',
      composer: 'Beethoven',
      composerFull: 'Ludwig van Beethoven',
    },
  ])
})
