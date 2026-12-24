// SPDX-License-Identifier: Apache-2.0
/**
 * Facets and filters (docs/spec/music-library.md, Facets and Library view): the same
 * functions compute the bands at import and in the browser. Filters combine with AND
 * across facets and OR within one.
 */
import { modelOf } from '@gladoffice/platform/author-model'
import type { LibraryCatalog, LibraryPiece, LibraryStyle } from './catalog'
import { pieceTags } from './tags'

export const TEMPO_BANDS = ['slow', 'medium', 'fast'] as const
export type TempoBand = (typeof TEMPO_BANDS)[number]
export const LENGTH_BANDS = ['short', 'medium', 'long', 'extended'] as const
export type LengthBand = (typeof LENGTH_BANDS)[number]

/** slow below 80 BPM, medium 80–119, fast from 120 */
export function tempoBand(bpm: number): TempoBand {
  return bpm < 80 ? 'slow' : bpm < 120 ? 'medium' : 'fast'
}

/** short below 30 s, medium 30–60 s, long over 60 s up to 3 min, extended over 3 min */
export function lengthBand(seconds: number): LengthBand {
  return seconds < 30 ? 'short' : seconds <= 60 ? 'medium' : seconds <= 180 ? 'long' : 'extended'
}

/** `major` or `minor` from a key such as "C minor" */
export function modeOf(key: string): 'major' | 'minor' {
  return /\bminor\b/i.test(key) ? 'minor' : 'major'
}

/** The facets a selection can name; `style` is the left column (a group, region or style). */
export const FACETS = [
  'style',
  'mood',
  'use',
  'tag',
  'instrument',
  'place',
  'tempo',
  'length',
  'loop',
  'collection',
  'author',
] as const
export type Facet = (typeof FACETS)[number]
export type Selection = Partial<Record<Facet, readonly string[]>>

/**
 * A classical composer with at least this many pieces is an Author value of its own; the
 * others share `other-classical`, so the list stays about 20 names long (owner, 2026-12-12).
 */
export const COMPOSER_MIN_PIECES = 20
export const OTHER_CLASSICAL = 'other-classical'

type Authored = Pick<LibraryCatalog, 'authors' | 'composerIds' | 'pieces'>
const NO_AUTHORS: Authored = { authors: [], pieces: [] }
const composerOf = (catalog: Authored, piece: LibraryPiece) =>
  catalog.composerIds?.[piece.author] || catalog.authors[piece.author]!

interface AuthorGroups {
  /** the classical composers listed on their own, most pieces first */
  listed: string[]
  /** every classical composer */
  composers: Set<string>
  /** every model */
  models: Set<string>
}
const groupsOf = new WeakMap<readonly LibraryPiece[], AuthorGroups>()

/** The Author filter's values by group (Author filter). */
export function authorGroups(catalog: Authored): AuthorGroups {
  const known = groupsOf.get(catalog.pieces)
  if (known) return known
  const counts = new Map<string, number>()
  const models = new Set<string>()
  for (const piece of catalog.pieces)
    if (piece.collection === 'classical') {
      const composer = composerOf(catalog, piece)
      counts.set(composer, (counts.get(composer) ?? 0) + 1)
    } else models.add(modelOf(catalog.authors[piece.author]!))
  const listed = [...counts]
    .filter(([, count]) => count >= COMPOSER_MIN_PIECES)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en'))
    .map(([composer]) => composer)
  const groups = { listed, composers: new Set(counts.keys()), models }
  groupsOf.set(catalog.pieces, groups)
  return groups
}

/**
 * The Author values `word` names: `human` every classical value, `ai` every model, anything
 * else itself as its model (a model with its effort reads as the model).
 */
export function authorWords(catalog: Authored, word: string): string[] {
  const groups = authorGroups(catalog)
  if (word === 'human') return [...groups.listed, OTHER_CLASSICAL]
  if (word === 'ai') return [...groups.models]
  return [modelOf(word)]
}

/** A piece's values for one facet. */
export function valuesOf(
  piece: LibraryPiece,
  facet: Facet,
  styles: ReadonlyMap<string, LibraryStyle>,
  catalog: Authored = NO_AUTHORS,
): readonly string[] {
  switch (facet) {
    case 'style':
      return [piece.style]
    case 'mood':
      return piece.moods
    case 'use':
      return piece.uses
    case 'tag':
      return pieceTags(piece.style, piece.tags)
    case 'instrument':
      return piece.instruments
    case 'place':
      return styles.get(piece.style)?.places ?? []
    case 'tempo':
      return [tempoBand(piece.bpm)]
    case 'length':
      return [lengthBand(piece.seconds)]
    case 'loop':
      return piece.loop ? ['loop'] : []
    case 'collection':
      return piece.collection ? [piece.collection] : []
    case 'author': {
      // one value per model, whatever effort it ran at (Author filter)
      if (piece.collection !== 'classical') return [modelOf(catalog.authors[piece.author]!)]
      // a composer outside the list keeps its own value too, for its row's link
      const composer = composerOf(catalog, piece)
      return authorGroups(catalog).listed.includes(composer)
        ? [composer]
        : [composer, OTHER_CLASSICAL]
    }
  }
}

export const styleMap = (catalog: LibraryCatalog): Map<string, LibraryStyle> =>
  new Map(catalog.styles.map((style) => [style.id, style]))

/**
 * The style ids a value names: a style id, a group (`world`) or a region (`europe`). The
 * left column and the agent tool's `style` both use it.
 */
export function resolveStyles(catalog: LibraryCatalog, values: readonly string[]): string[] {
  const ids = new Set<string>()
  for (const value of values)
    for (const style of catalog.styles)
      if (style.id === value || style.group === value || style.region === value) ids.add(style.id)
  return [...ids]
}

function matchesExcept(
  piece: LibraryPiece,
  selection: Selection,
  styles: ReadonlyMap<string, LibraryStyle>,
  catalog: Authored,
  except?: Facet,
): boolean {
  for (const facet of FACETS) {
    if (facet === except) continue
    const chosen = selection[facet]
    if (!chosen?.length) continue
    const values = valuesOf(piece, facet, styles, catalog)
    if (!chosen.some((value) => values.includes(value))) return false
  }
  return true
}

/** Keeps the supplied order: category display order by default, or the search's ranking. */
export function filterPieces(
  catalog: LibraryCatalog,
  selection: Selection,
  pieces: readonly LibraryPiece[] = catalog.pieces,
): LibraryPiece[] {
  const styles = styleMap(catalog)
  return pieces.filter((piece) => matchesExcept(piece, selection, styles, catalog))
}

/**
 * How many pieces each value of `facet` would show with the other facets as they are
 * (the value's own facet ignored), over `pieces` (the search's results, or all).
 */
export function facetCounts(
  catalog: LibraryCatalog,
  selection: Selection,
  facet: Facet,
  pieces: readonly LibraryPiece[] = catalog.pieces,
): Map<string, number> {
  const styles = styleMap(catalog)
  const counts = new Map<string, number>()
  for (const piece of pieces) {
    if (!matchesExcept(piece, selection, styles, catalog, facet)) continue
    for (const value of valuesOf(piece, facet, styles, catalog))
      counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return counts
}

/** "1:07" */
export function formatLength(seconds: number): string {
  const whole = Math.round(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}
