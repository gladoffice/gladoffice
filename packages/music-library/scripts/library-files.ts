// SPDX-License-Identifier: Apache-2.0
/**
 * Writes the library's index files (docs/spec/music-library.md, Served files): the
 * catalogue, the search data and the names files of the current translations, the main
 * library's and each shard's (`video/`). The import and `translations.ts apply` both end here.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'
import {
  COLLECTIONS,
  SHARDS,
  isShardPiece,
  pieceFile,
  type Collection,
  type LibraryCatalog,
  type LibraryLyrics,
  type LibraryPiece,
  type LibrarySearchData,
  type LibraryShardRef,
  type LibraryStyle,
  withSearchTags,
  withShardSearch,
  withShards,
} from '../src/catalog'
import { sungText } from '../src/lyrics'
import { moodTags, pieceMoods } from '../src/moods'
import { pieceTags } from '../src/tags'
import { CONTENT_LICENSE, LICENSE, PACKAGE, loadLyricsDeliveries, namesFiles } from './names'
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

/**
 * One folder's `catalog.json`, `search.json` and `i18n/<lang>.json`: `pieces` in display
 * order with their tags, their authors (names) listed in sort order.
 */
function writeFolder(
  folder: string,
  pieces: { piece: LibraryPiece; author: string }[],
  styles: LibraryStyle[],
  descriptions: Record<string, string>,
  allLyrics: ReadonlyMap<string, LibraryLyrics>,
  shards: LibraryShardRef[] = [],
): FolderSizes {
  mkdirSync(folder, { recursive: true })
  const authors = [...new Set(pieces.map(({ author }) => author))].sort()
  const names = namesFiles(
    new Map(
      pieces.map(({ piece }) => [
        piece.id,
        { name: piece.name, description: descriptions[piece.id] ?? '' },
      ]),
    ),
  )
  // this folder's songs in each language (Lyrics in the interface language)
  const ids = new Set(pieces.map(({ piece }) => piece.id))
  const lyrics = new Map<string, LibraryLyrics['pieces']>()
  for (const [lang, file] of allLyrics) {
    const own = Object.entries(file.pieces).filter(([id]) => ids.has(id))
    if (own.length) lyrics.set(lang, Object.fromEntries(own))
  }
  const sung = (id: string) => [...lyrics].filter(([, own]) => own[id]).map(([lang]) => lang)
  const catalogText = linesJson(
    {
      license: LICENSE,
      version: 1,
      authors,
      nameLangs: [...names.keys()],
      ...(shards.length ? { shards } : {}),
      styles,
    },
    'pieces',
    // the tags go to search.json (Served files)
    pieces.map(({ piece: { tags: _, lyrics: _old, ...piece }, author }) => ({
      ...piece,
      author: authors.indexOf(author),
      ...(sung(piece.id).length ? { lyrics: sung(piece.id) } : {}),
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
  rmSync(join(folder, 'lyrics'), { recursive: true, force: true })
  if (lyrics.size) mkdirSync(join(folder, 'lyrics'))
  for (const [lang, own] of lyrics)
    writeFileSync(
      join(folder, 'lyrics', `${lang}.json`),
      linesObject({ license: CONTENT_LICENSE }, 'pieces', own),
    )
  return sizes
}

/**
 * The songs of each language whose words fit their score as the app writes them in
 * (`sungText`: every section with words given, as many syllables as notes, the result opens);
 * a song they do not fit is left out of that language, so it is not offered in it (Lyrics).
 */
export function fittingLyrics(
  lyrics: ReadonlyMap<string, LibraryLyrics>,
  library: string,
): Map<string, LibraryLyrics> {
  const out = new Map<string, LibraryLyrics>()
  for (const [lang, file] of lyrics) {
    const pieces = Object.entries(file.pieces).filter(([id, words]) => {
      const path = join(library, pieceFile(id))
      return existsSync(path) && sungText(readFileSync(path, 'utf8'), words) !== null
    })
    if (pieces.length) out.set(lang, { ...file, pieces: Object.fromEntries(pieces) })
  }
  return out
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
  // read and checked before any served file is removed (a bad delivery changes nothing); a
  // script that writes before this reads them first and passes them (Lyrics)
  delivered: ReadonlyMap<string, LibraryLyrics> = loadLyricsDeliveries(),
): IndexSizes {
  const lyrics = fittingLyrics(delivered, library)
  const styleOrder = new Map(catalog.styles.map((style, i) => [style.id, i]))
  const category = (piece: LibraryPiece) =>
    piece.collection ? COLLECTIONS.indexOf(piece.collection) : COLLECTIONS.length
  const pieces = catalog.pieces
    .map(withTags)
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
  for (const [collection, path] of Object.entries(SHARDS) as [Collection, string][]) {
    const own = pieces.filter(({ piece }) => piece.collection === collection)
    rmSync(join(library, path), { recursive: true, force: true })
    if (!own.length) continue
    const ref = { collection, path, pieces: own.length }
    shards.push(ref)
    shardSizes.push({
      ...ref,
      ...writeFolder(join(library, path), own, [], descriptions, lyrics),
    })
  }
  const main = pieces.filter(({ piece }) => !isShardPiece(piece))
  const sizes = writeFolder(library, main, catalog.styles, descriptions, lyrics, shards)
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
