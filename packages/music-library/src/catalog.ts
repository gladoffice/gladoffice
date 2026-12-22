// SPDX-License-Identifier: Apache-2.0
/**
 * The music library's served data (docs/spec/music-library.md, Served files): what the
 * import tool writes into `library/` and the browser, the agent tools and the tests read.
 */

export const STYLE_GROUPS = ['classical', 'background', 'other', 'game', 'world'] as const
export type StyleGroup = (typeof STYLE_GROUPS)[number]
/**
 * `classical` also identifies the public-domain imports for agent searches and Author;
 * `video-score` the soundtracks of the video templates (Collections, Video scores).
 */
export const COLLECTIONS = ['classical', 'video-score'] as const
export type Collection = (typeof COLLECTIONS)[number]
/**
 * The collections served in a shard of their own and listed under their own entry, each its
 * folder below `library/` (Video scores), of at most `SHARD_PIECES`.
 */
export const SHARDS: Partial<Record<Collection, string>> = { 'video-score': 'video/' }
/**
 * Collections served in a shard of their own but listed with the main pieces, so their shard
 * loads with the main catalogue (Served files, Classical shard): the main catalogue alone
 * would outgrow its budget. Each is the start of its folders' names below `library/`,
 * `classical-<n>-<generation>/`, as many as `SHARD_PIECES` need (Classical shards).
 */
export const LISTED_SHARDS: Partial<Record<Collection, string>> = { classical: 'classical' }
/**
 * The most pieces one shard folder holds before the next takes over: about
 * 1,200 classical pieces fill 64 KiB of catalogue to some 43 KiB (Served files, Classical shards).
 */
export const SHARD_PIECES = 1200

/** A shard the main catalogue names (Served files, `video/`). */
export interface LibraryShardRef {
  collection: Collection
  /** its folder below `library/`, with a trailing slash */
  path: string
  /** how many pieces it holds */
  pieces: number
}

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
  /**
   * `classical`: a public-domain or CC0 classical import (Classical masterpieces);
   * `video-score`: a soundtrack of the video templates, served in its shard (Video scores)
   */
  collection?: Collection
  /** Worldwide public familiarity, 0–100; absent means 0 (generated originals). */
  popularity?: number
  /** 1: a published pack has the piece's source score, `scores/<id>.mxl` (MusicXML pack, Marks) */
  score?: 1
  /** the public-domain print an AI read the notes from (AI-transcribed pieces) */
  aiTranscribedFrom?: string
}

export interface LibraryCatalog {
  license: string
  version: 1
  /** "GPT 6 Astra high", … as templates write `author` */
  authors: string[]
  /**
   * per author, its id in `composers/composers.json` ('' for an author that is no composer
   * there), the composer's Author filter value; absent where no author is a composer
   */
  composerIds?: string[]
  /** the languages with an `i18n/<lang>.json` of names and descriptions */
  nameLangs: string[]
  /** the shards beside the main files; absent when there is none, and in a shard's own file */
  shards?: LibraryShardRef[]
  /** in display order: by group, then region, then name; empty in a shard's file */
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

/** A piece of a collection served in a shard. */
export const isShardPiece = (piece: Pick<LibraryPiece, 'collection'>): boolean =>
  !!piece.collection && piece.collection in SHARDS

/** A shard the main catalogue names whose pieces are listed with the main ones. */
export const isListedShard = (shard: Pick<LibraryShardRef, 'collection'>): boolean =>
  shard.collection in LISTED_SHARDS

/**
 * The served main catalogue joined with its listed shards' (`LISTED_SHARDS`): what the view
 * and every reader take as the main catalogue, naming only the other shards.
 */
export function withListedShards(
  served: LibraryCatalog,
  listed: readonly Pick<LibraryCatalog, 'authors' | 'composerIds' | 'nameLangs' | 'pieces'>[],
): LibraryCatalog {
  if (!listed.length) return served
  const { shards: _, pieces, ...rest } = withShards(served, listed)
  // the Default order lists the classical pieces first (Library view, Sort)
  const own = served.pieces.length
  const joined = { ...rest, pieces: [...pieces.slice(own), ...pieces.slice(0, own)] }
  const others = (served.shards ?? []).filter((shard) => !isListedShard(shard))
  return others.length ? { ...joined, shards: others } : joined
}

/** The main catalogue joined with its shards' (each shard's authors added after its own). */
export function withShards(
  main: LibraryCatalog,
  shards: readonly Pick<LibraryCatalog, 'authors' | 'composerIds' | 'nameLangs' | 'pieces'>[],
): LibraryCatalog {
  const authors = [...main.authors]
  const composerIds = main.authors.map((_, at) => main.composerIds?.[at] ?? '')
  const pieces = [...main.pieces]
  for (const shard of shards)
    for (const piece of shard.pieces) {
      const name = shard.authors[piece.author]!
      let at = authors.indexOf(name)
      if (at < 0) at = authors.push(name) - 1
      composerIds[at] ||= shard.composerIds?.[piece.author] ?? ''
      pieces.push({ ...piece, author: at })
    }
  const nameLangs = [...new Set([main.nameLangs, ...shards.map((s) => s.nameLangs)].flat())]
  return {
    ...main,
    authors,
    ...(composerIds.some(Boolean) ? { composerIds } : {}),
    nameLangs,
    pieces,
  }
}

/** The main search data joined with its shards'. */
export function withShardSearch(
  main: LibrarySearchData,
  shards: readonly LibrarySearchData[],
): LibrarySearchData {
  return {
    license: main.license,
    descriptions: Object.assign({}, main.descriptions, ...shards.map((s) => s.descriptions)),
    tags: Object.assign({}, main.tags, ...shards.map((s) => s.tags)),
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
/** a piece's score in the MusicXML pack, served beside the pieces (MusicXML pack) */
export const scoreFile = (id: string) => `scores/${id}.mxl`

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
