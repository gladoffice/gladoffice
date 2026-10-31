// SPDX-License-Identifier: Apache-2.0
// Home's Music strip (docs/spec/shell.md, Home › Music): which classical pieces it shows and
// in what order. Pure: the catalogue and the random source come in.
import type { LibraryCatalog, LibraryPiece } from '@gladoffice/music-library'

/** how many pieces the strip shows */
export const HOME_MUSIC_COUNT = 10

/** a piece's draw weight: 1 at popularity 100, half for every 10 points less */
const musicWeight = (popularity = 0) => 2 ** ((popularity - 100) / 10)

/** A small seedable random source (mulberry32), for repeatable draws in tests. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let x = state
    x = Math.imul(x ^ (x >>> 15), x | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * `count` pieces without repeats, weighted by popularity, in draw order (Efraimidis–Spirakis:
 * each piece's key is `u ** (1 / weight)`, the largest keys win).
 */
export function pickHomeMusic<T extends { popularity?: number }>(
  pieces: readonly T[],
  count: number,
  random: () => number,
): T[] {
  return pieces
    .map((piece) => ({ piece, key: random() ** (1 / musicWeight(piece.popularity)) }))
    .sort((a, b) => b.key - a.key)
    .slice(0, count)
    .map(({ piece }) => piece)
}

export interface HomeMusicItem {
  id: string
  /** the stored (English) name; the shown one comes from the names file */
  name: string
  /** the catalogue author, a composer's canonical name */
  author: string
}

/** The strip's pieces: classical ones, drawn by popularity. */
export function homeMusicItems(
  catalog: Pick<LibraryCatalog, 'authors' | 'pieces'>,
  random: () => number = Math.random,
  count = HOME_MUSIC_COUNT,
): HomeMusicItem[] {
  const classical = catalog.pieces.filter((piece) => piece.collection === 'classical')
  return pickHomeMusic(classical, count, random).map((piece: LibraryPiece) => ({
    id: piece.id,
    name: piece.name,
    author: catalog.authors[piece.author] ?? '',
  }))
}
