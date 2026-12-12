// SPDX-License-Identifier: Apache-2.0
// Home's Music strip: which pieces it draws and how it names them (docs/spec/shell.md, Home › Music).
import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import type { LibraryCatalog } from '@gladoffice/music-library'
import { LibraryFiles } from '@gladoffice/music-library/files'
import { HOME_MUSIC_COUNT, homeMusicItems, pickHomeMusic, seededRandom } from '../src/home-music'

/** the package's files as Home reads them, the classical shard joined in */
const catalog: LibraryCatalog = await new LibraryFiles(
  async (url) =>
    new Response(
      await readFile(
        new URL(
          `../../../packages/music-library/library/${url.split('/library/')[1]}`,
          import.meta.url,
        ),
      ),
    ),
).catalog()
const classical = catalog.pieces.filter((piece) => piece.collection === 'classical')

it('the Home music draw is weighted by popularity, the most popular pieces the likeliest first picks', () => {
  const firsts = new Map<string, number>()
  const random = seededRandom(7)
  for (let run = 0; run < 20000; run++) {
    const [first] = pickHomeMusic(classical, 1, random)
    firsts.set(first!.id, (firsts.get(first!.id) ?? 0) + 1)
  }
  const ranked = [...firsts].sort((a, b) => b[1] - a[1])
  const count = (id: string) => firsts.get(id) ?? 0
  const elise = count('classical-beethoven-fur-elise')
  // one point of popularity is about 7 % of weight, less than the draw's own scatter, so
  // which of the 99s and Für Elise leads depends on the catalogue the seed meets
  expect(classical.find((piece) => piece.id === ranked[0]![0])?.popularity).toBeGreaterThanOrEqual(
    99,
  )
  expect(elise / ranked[0]![1]).toBeGreaterThan(0.85)
  // a piece 10 points less popular is about half as likely
  const ninety = classical.filter((piece) => piece.popularity === 90).map((piece) => piece.id)
  const average = ninety.reduce((sum, id) => sum + count(id), 0) / ninety.length
  expect(average / elise).toBeGreaterThan(0.35)
  expect(average / elise).toBeLessThan(0.7)
  // only classical pieces, and the well-known ones dominate the draws: over a thousand pieces
  // at 40 or less carry about a tenth of the weight, so one can still be drawn now and then
  const popularity = new Map(classical.map((piece) => [piece.id, piece.popularity ?? 0]))
  let drawn = 0
  let known = 0
  for (let seed = 1; seed <= 50; seed++) {
    const items = homeMusicItems(catalog, seededRandom(seed))
    expect(items).toHaveLength(HOME_MUSIC_COUNT)
    for (const item of items) {
      expect(popularity.has(item.id)).toBe(true)
      drawn++
      if (popularity.get(item.id)! > 40) known++
    }
  }
  expect(known / drawn).toBeGreaterThan(0.85)
  // 20,000 weighted draws over some 1,600 pieces
}, 120_000)

it('the Home music draw repeats with the same seed and never repeats a piece', () => {
  const draw = (seed: number) => pickHomeMusic(classical, 10, seededRandom(seed)).map((p) => p.id)
  expect(draw(42)).toEqual(draw(42))
  expect(draw(42)).not.toEqual(draw(43))
  for (let seed = 0; seed < 50; seed++) expect(new Set(draw(seed)).size).toBe(10)
  expect(pickHomeMusic(classical.slice(0, 3), 10, seededRandom(1))).toHaveLength(3)
  expect(pickHomeMusic([], 10, seededRandom(1))).toEqual([])
})
