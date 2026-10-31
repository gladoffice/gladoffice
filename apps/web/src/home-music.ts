// SPDX-License-Identifier: Apache-2.0
// Home's Music strip (docs/spec/shell.md, Home › Music): which classical pieces it shows and
// how it names them. Pure: the catalogue, the names and the random source come in.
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

const TITLES = new Set(['Queen', 'King', 'Sir', 'Saint', 'St.', 'Pope', 'Prince', 'Princess'])
const SUFFIX = /^(?:I{1,3}|IV|V|Jr\.?|Sr\.?)$/

/** a stored name's surname (with a generational suffix) and given-name initials */
function nameParts(name: string): { short: string; initials: string } | undefined {
  const words = name.trim().split(/\s+/)
  if (words.length < 2 || TITLES.has(words[0]!)) return undefined
  const suffix = SUFFIX.test(words.at(-1)!) ? words.pop() : undefined
  if (words.length < 2) return undefined
  const surname = words.pop()!
  // particles ("van", "von", "de") are lower case and dropped
  const given = words.filter((word) => word[0] !== word[0]!.toLowerCase())
  return {
    short: suffix ? `${surname} ${suffix}` : surname,
    initials: given.map((word) => word[0]).join(''),
  }
}

/**
 * A composer's short name: the surname as commonly used ("Ludwig van Beethoven" →
 * "Beethoven", "Johann Strauss II" → "Strauss II"). A one-word or titled name, or a surname
 * another composer in `all` with other initials shares, keeps the stored name.
 */
export function composerShortName(name: string, all: readonly string[]): string {
  const parts = nameParts(name)
  if (!parts) return name
  const clash = all.some((other) => {
    const them = nameParts(other)
    return them?.short === parts.short && them.initials !== parts.initials
  })
  return clash ? name : parts.short
}

export interface HomeMusicItem {
  id: string
  /** in the interface language when the library has it, else as stored */
  name: string
  composer: string
  composerFull: string
}

/** The strip's pieces: classical ones, drawn by popularity, named for the reader. */
export function homeMusicItems(
  catalog: Pick<LibraryCatalog, 'authors' | 'pieces'>,
  names: Record<string, [string, string]> | null,
  random: () => number = Math.random,
  count = HOME_MUSIC_COUNT,
): HomeMusicItem[] {
  const classical = catalog.pieces.filter((piece) => piece.collection === 'classical')
  const composers = [...new Set(classical.map((piece) => catalog.authors[piece.author] ?? ''))]
  return pickHomeMusic(classical, count, random).map((piece: LibraryPiece) => {
    const composerFull = catalog.authors[piece.author] ?? ''
    return {
      id: piece.id,
      name: names?.[piece.id]?.[0] || piece.name,
      composer: composerShortName(composerFull, composers),
      composerFull,
    }
  })
}
