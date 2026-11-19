// SPDX-License-Identifier: Apache-2.0
/**
 * The music library's served data (docs/spec/music-library.md, Served files): what the
 * import tool writes into `library/` and the browser, the agent tools and the tests read.
 */

export const STYLE_GROUPS = ['classical', 'background', 'other', 'game', 'world'] as const
export type StyleGroup = (typeof STYLE_GROUPS)[number]
/** `classical` also identifies the public-domain imports for agent searches and Author. */
export const COLLECTIONS = ['classical'] as const
export type Collection = (typeof COLLECTIONS)[number]

export interface LibraryStyle {
  id: string
  /** English; the shown name uses the dictionary's `style_<labelId ?? id>`. */
  name: string
  /** Another style's dictionary label when categories share a style name. */
  labelId?: string
  group: StyleGroup
  /** a region slug (`east-asia`), world styles only */
  region: string | null
  /** place ids (`china`, `ireland`): countries and cultures, for search and the Country filter */
  places: string[]
}

export interface LibraryPiece {
  id: string
  /** English; translated names are in `i18n/<lang>.json` */
  name: string
  style: string
  /** index into `LibraryCatalog.authors` */
  author: number
  moods: string[]
  uses: string[]
  /**
   * Tags (`src/tags.ts`): game scenes and genres, occasions, topics and feelings, every
   * context the piece works in; absent means none. `catalog.json` leaves them out: they are
   * in `search.json`, and `withSearchTags` adds them.
   */
  tags?: string[]
  /** instrument presets of the score's tracks; kick, snare and hat are `drums` */
  instruments: string[]
  loop: boolean
  bpm: number
  /** the form's length at the score's tempo, without the reverb tail */
  seconds: number
  /** "C minor" */
  key: string
  /** "4/4" */
  meter: string
  /** the size of `pieces/<id>.gladmusic` */
  bytes: number
  /** `classical`: a public-domain or CC0 classical import (Classical masterpieces) */
  collection?: Collection
  /** Worldwide public familiarity, 0–100; absent means 0 (generated originals). */
  popularity?: number
}

export interface LibraryCatalog {
  license: string
  version: 1
  /** "GPT 6 Astra high", … as templates write `author` */
  authors: string[]
  /** the languages with an `i18n/<lang>.json` of names and descriptions */
  nameLangs: string[]
  /** in display order: by group, then region, then name */
  styles: LibraryStyle[]
  /** category display order: collections first, then style display order and English name */
  pieces: LibraryPiece[]
}

/** `search.json`: what only a search, the Games filter and a tag filter need */
export interface LibrarySearchData {
  license: string
  /** English description per piece id */
  descriptions: Record<string, string>
  /** tags per piece id (`LibraryPiece.tags`); a piece without tags has no entry */
  tags?: Record<string, string[]>
}

/** The catalogue with each piece's tags from `search.json` (Served files). */
export function withSearchTags(
  catalog: LibraryCatalog,
  search: Pick<LibrarySearchData, 'tags'>,
): LibraryCatalog {
  const tags = search.tags ?? {}
  return {
    ...catalog,
    pieces: catalog.pieces.map((piece) =>
      tags[piece.id] ? { ...piece, tags: tags[piece.id] } : piece,
    ),
  }
}

/** `i18n/<lang>.json`: per piece id, [name, description] in that language */
export interface LibraryNames {
  license: string
  pieces: Record<string, [string, string]>
}

/**
 * `terms/<lang>.json`: per dictionary key (`style_lofi`, `mood_calm`, `use_slides`) or tag
 * (`tag_wedding`), the search words of that language; a tag's first word is its label.
 */
export type LibraryTerms = Record<string, string[]>

/** The languages piece names and descriptions are translated into (template text languages). */
export const NAME_LANGS = ['fr', 'zh', 'zh-TW', 'es', 'ja', 'ko'] as const

export const pieceFile = (id: string) => `pieces/${id}.gladmusic`

export const styleLabelKey = (style: LibraryStyle) => `style_${style.labelId ?? style.id}`

export const CLASSICAL_PERIODS = [
  'baroque',
  'classical-era',
  'romantic',
  'early-20th-century',
  'folk-traditional',
] as const
export type ClassicalPeriod = (typeof CLASSICAL_PERIODS)[number]
export const classicalStyleId = (period: string) => `classical:${period}`
