// SPDX-License-Identifier: Apache-2.0
/**
 * Writes the library's index files (docs/spec/music-library.md, Served files): the
 * catalogue, the search data and the names files of the current translations, the main
 * library's and each shard's (`video/`). The import and `translations.ts apply` both end here.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'
import {
  COLLECTIONS,
  LISTED_SHARDS,
  SHARDS,
  SHARD_PIECES,
  type Collection,
  type LibraryCatalog,
  type LibraryPiece,
  type LibrarySearchData,
  type LibraryShardRef,
  type LibraryStyle,
  scoreFile,
  withSearchTags,
  withShardSearch,
  withShards,
} from '../src/catalog'
import { requireEditable } from '../../../tools/packs/snapshots.mjs'
import type { ComposerRegistry } from '../src/composers'
import { moodTags, pieceMoods } from '../src/moods'
import { pieceTags } from '../src/tags'
import { LIBRARY_BUDGETS } from './budgets.mjs'
import { LICENSE, PACKAGE, namesFiles } from './names'
import { writeTerms } from './terms'

/** one piece per line, so a re-import's diff shows what changed */
function linesJson(head: Record<string, unknown>, key: string, items: unknown[]): string {
  const start = JSON.stringify({ ...head, [key]: [] }).slice(0, -3)
  return `${start}[\n${items.map((item) => JSON.stringify(item)).join(',\n')}\n]}\n`
}

/** an object, one entry per line */
function linesBlock(entries: Record<string, unknown>): string {
  const lines = Object.entries(entries).map(
    ([id, value]) => `${JSON.stringify(id)}:${JSON.stringify(value)}`,
  )
  return `{\n${lines.join(',\n')}\n}`
}

/** one entry per line */
function linesObject(
  head: Record<string, unknown>,
  key: string,
  entries: Record<string, unknown>,
): string {
  return `${JSON.stringify(head).slice(0, -1)},${JSON.stringify(key)}:${linesBlock(entries)}}\n`
}

export const brotli = (bytes: Uint8Array | string) =>
  brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length

interface Size {
  raw: number
  brotli: number
}
interface FolderSizes {
  catalog: Size
  search: Size
  names: { lang: string; pieces: number; brotli: number }[]
}
export interface IndexSizes extends FolderSizes {
  /** each shard's files (Served files, `video/`) */
  shards: (FolderSizes & LibraryShardRef)[]
}

/** Whether a catalogue, search data or names file, a shard's too, is over its budget. */
export function overBudget(sizes: IndexSizes): boolean {
  return [sizes, ...sizes.shards].some(
    (folder) =>
      folder.catalog.brotli > LIBRARY_BUDGETS.catalog ||
      folder.search.brotli > LIBRARY_BUDGETS.search ||
      folder.names.some((names) => names.brotli > LIBRARY_BUDGETS.names),
  )
}

/**
 * A piece with its moods in the vocabulary (Moods) and its tags (its own, its style's and
 * those old mood words name) after its uses, or none when it has none.
 */
export function withTags(piece: LibraryPiece): LibraryPiece {
  const tags = pieceTags(piece.style, [...(piece.tags ?? []), ...moodTags(piece.moods)])
  const entry: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(piece)) {
    if (key === 'tags') continue
    entry[key] = key === 'moods' ? pieceMoods(piece.moods) : value
    if (key === 'uses' && tags.length) entry.tags = tags
  }
  return entry as unknown as LibraryPiece
}

const size = (text: string): Size => ({ raw: Buffer.byteLength(text), brotli: brotli(text) })

/** The registry's composer ids by canonical name and alias (Composer names). */
function composerIdsByName(): Map<string, string> {
  const registry = JSON.parse(
    readFileSync(join(PACKAGE, 'composers', 'composers.json'), 'utf8'),
  ) as ComposerRegistry
  return new Map(
    registry.composers.flatMap((c) => [c.name, ...(c.aliases ?? [])].map((name) => [name, c.id])),
  )
}

/**
 * One folder's `catalog.json`, `search.json` and `i18n/<lang>.json`: `pieces` in display
 * order with their tags, their authors (names) listed in sort order.
 */
function writeFolder(
  folder: string,
  pieces: { piece: LibraryPiece; author: string }[],
  styles: LibraryStyle[],
  descriptions: Record<string, string>,
  shards: LibraryShardRef[] = [],
): FolderSizes {
  mkdirSync(folder, { recursive: true })
  const authors = [...new Set(pieces.map(({ author }) => author))].sort()
  const ids = composerIdsByName()
  const composerIds = authors.map((author) => ids.get(author) ?? '')
  const names = namesFiles(
    new Map(
      pieces.map(({ piece }) => [
        piece.id,
        { name: piece.name, description: descriptions[piece.id] ?? '' },
      ]),
    ),
  )
  const catalogText = linesJson(
    {
      license: LICENSE,
      version: 1,
      authors,
      ...(composerIds.some(Boolean) ? { composerIds } : {}),
      nameLangs: [...names.keys()],
      ...(shards.length ? { shards } : {}),
      styles,
    },
    'pieces',
    // the tags go to search.json (Served files)
    pieces.map(({ piece: { tags: _, ...piece }, author }) => ({
      ...piece,
      author: authors.indexOf(author),
    })),
  )
  writeFileSync(join(folder, 'catalog.json'), catalogText)
  const ordered: Record<string, string> = {}
  for (const { piece } of pieces) ordered[piece.id] = descriptions[piece.id] ?? ''
  const tags: Record<string, string[]> = {}
  for (const { piece } of pieces) if (piece.tags) tags[piece.id] = piece.tags
  const searchText = `${JSON.stringify({ license: LICENSE }).slice(0, -1)},"descriptions":${linesBlock(ordered)},"tags":${linesBlock(tags)}}\n`
  writeFileSync(join(folder, 'search.json'), searchText)
  rmSync(join(folder, 'i18n'), { recursive: true, force: true })
  if (names.size) mkdirSync(join(folder, 'i18n'))
  const sizes: FolderSizes = { catalog: size(catalogText), search: size(searchText), names: [] }
  for (const [lang, file] of names) {
    const text = linesObject({ license: LICENSE }, 'pieces', file.pieces)
    writeFileSync(join(folder, 'i18n', `${lang}.json`), text)
    sizes.names.push({ lang, pieces: Object.keys(file.pieces).length, brotli: brotli(text) })
  }
  return sizes
}

/** `classical/scores.json`: the MusicXML pack's files, per piece id (MusicXML pack) */
export interface ScoresIndex {
  license: string
  scores: Record<string, { bytes: number; sha256: string; route: 'source' | 'cluster' | 'export' }>
}

/**
 * The ids of the pieces the catalogue marks `score: 1`: a source score that a pack of
 * packs.json holds. A score exported from our own .gladmusic is not one, as the app converts
 * the piece itself, and an unpacked file would be a 404 (MusicXML pack, Marks).
 */
export function scoreIds(): Set<string> {
  const read = <T>(...path: string[]) =>
    JSON.parse(readFileSync(join(PACKAGE, ...path), 'utf8')) as T
  const { files } = read<{ files: Record<string, unknown> }>('..', '..', 'packs.json')
  return new Set(
    Object.entries(read<ScoresIndex>('classical', 'scores.json').scores)
      .filter(
        ([id, { route }]) =>
          route !== 'export' && `packages/music-library/library/${scoreFile(id)}` in files,
      )
      .map(([id]) => id),
  )
}

/**
 * `catalog.json`, `search.json`, `i18n/<lang>.json` and `terms/<lang>.json` under `library`
 * for the pieces of `catalog` (its `nameLangs` replaced by the languages written); the
 * pieces of a shard's collection go to the shard's folder instead (Served files, `video/`).
 */
export function writeIndex(
  catalog: Omit<LibraryCatalog, 'nameLangs' | 'license' | 'version' | 'shards'>,
  descriptions: Record<string, string>,
  library = join(PACKAGE, 'library'),
  scores = scoreIds(),
): IndexSizes {
  requireEditable(library)
  const styleOrder = new Map(catalog.styles.map((style, i) => [style.id, i]))
  const category = (piece: LibraryPiece) =>
    piece.collection ? COLLECTIONS.indexOf(piece.collection) : COLLECTIONS.length
  const pieces = catalog.pieces
    .map(withTags)
    .map(({ score: _, ...piece }): LibraryPiece =>
      scores.has(piece.id) ? { ...piece, score: 1 } : piece,
    )
    .sort(
      (a, b) =>
        category(a) - category(b) ||
        styleOrder.get(a.style)! - styleOrder.get(b.style)! ||
        a.name.localeCompare(b.name, 'en') ||
        a.id.localeCompare(b.id),
    )
    .map((piece) => ({ piece, author: catalog.authors[piece.author]! }))
  const shards: LibraryShardRef[] = []
  const shardSizes: IndexSizes['shards'] = []
  const served = { ...LISTED_SHARDS, ...SHARDS }
  const own = (collection: string) => pieces.filter(({ piece }) => piece.collection === collection)
  for (const [collection, path] of Object.entries(SHARDS))
    if (own(collection).length > SHARD_PIECES)
      throw new Error(`${path}: more than ${SHARD_PIECES} pieces`)
  const parts = Object.entries(served).flatMap(([collection, name]) => {
    const all = own(collection)
    const folders = Array.from({ length: Math.ceil(all.length / SHARD_PIECES) }, (_, i) =>
      all.slice(i * SHARD_PIECES, (i + 1) * SHARD_PIECES),
    )
    if (!(collection in LISTED_SHARDS))
      return folders.map((part) => ({ collection, path: name, part }))
    const older = new RegExp(`^${name}(-\\d+(-[0-9a-f]{8})?)?$`)
    for (const old of readdirSync(library))
      if (older.test(old)) rmSync(join(library, old), { recursive: true, force: true })
    // a folder's name changes with what it holds, so a cached older one is never read beside a
    // newer main catalogue (the service worker refreshes each file on its own)
    return folders.map((part, i) => {
      const generation = createHash('sha256')
        .update(
          // by name: the author index depends on the authors list the caller built
          JSON.stringify(
            part.map(({ piece: { author: _, ...piece }, author }) => [
              piece,
              author,
              descriptions[piece.id],
            ]),
          ),
        )
        .digest('hex')
        .slice(0, 8)
      return { collection, path: `${name}-${i + 1}-${generation}/`, part }
    })
  })
  for (const path of Object.values(SHARDS))
    rmSync(join(library, path), { recursive: true, force: true })
  for (const { collection, path, part } of parts) {
    const ref = { collection: collection as Collection, path, pieces: part.length }
    shards.push(ref)
    shardSizes.push({ ...ref, ...writeFolder(join(library, path), part, [], descriptions) })
  }
  const main = pieces.filter(({ piece }) => !piece.collection || !(piece.collection in served))
  const sizes = writeFolder(library, main, catalog.styles, descriptions, shards)
  writeTerms(library)
  return { ...sizes, shards: shardSizes }
}

/**
 * The library's catalogue (each piece with its tags) and descriptions as written last, the
 * shards' pieces joined in (`writeIndex` splits them out again).
 */
export function readIndex(library = join(PACKAGE, 'library')): {
  catalog: LibraryCatalog
  descriptions: Record<string, string>
} {
  const read = <T>(path: string) => JSON.parse(readFileSync(join(library, path), 'utf8')) as T
  const main = read<LibraryCatalog>('catalog.json')
  const paths = (main.shards ?? []).map((shard) => shard.path)
  const catalog = withShards(
    main,
    paths.map((path) => read<LibraryCatalog>(`${path}catalog.json`)),
  )
  const search = withShardSearch(
    read<LibrarySearchData>('search.json'),
    paths.map((path) => read<LibrarySearchData>(`${path}search.json`)),
  )
  return { catalog: withSearchTags(catalog, search), descriptions: search.descriptions }
}
