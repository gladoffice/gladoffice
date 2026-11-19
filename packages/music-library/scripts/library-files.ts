// SPDX-License-Identifier: Apache-2.0
/**
 * Writes the library's index files (docs/spec/music-library.md, Served files): the
 * catalogue, the search data and the names files of the current translations. The import
 * and `translations.ts apply` both end here.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'
import {
  COLLECTIONS,
  type LibraryCatalog,
  type LibraryPiece,
  type LibrarySearchData,
} from '../src/catalog'
import { moodTags, pieceMoods } from '../src/moods'
import { pieceTags } from '../src/tags'
import { LICENSE, PACKAGE, namesFiles } from './names'
import { writeTerms } from './terms'

/** one piece per line, so a re-import's diff shows what changed */
function linesJson(head: Record<string, unknown>, key: string, items: unknown[]): string {
  const start = JSON.stringify({ ...head, [key]: [] }).slice(0, -3)
  return `${start}[\n${items.map((item) => JSON.stringify(item)).join(',\n')}\n]}\n`
}

/** one entry per line */
function linesObject(
  head: Record<string, unknown>,
  key: string,
  entries: Record<string, unknown>,
): string {
  const start = JSON.stringify({ ...head, [key]: {} }).slice(0, -3)
  const lines = Object.entries(entries).map(
    ([id, value]) => `${JSON.stringify(id)}:${JSON.stringify(value)}`,
  )
  return `${start}{\n${lines.join(',\n')}\n}}\n`
}

export const brotli = (bytes: Uint8Array | string) =>
  brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length

export interface IndexSizes {
  catalog: { raw: number; brotli: number }
  search: { raw: number; brotli: number }
  names: { lang: string; pieces: number; brotli: number }[]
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

/**
 * `catalog.json`, `search.json`, `i18n/<lang>.json` and `terms/<lang>.json` under `library`
 * for the pieces of `catalog` (its `nameLangs` replaced by the languages written).
 */
export function writeIndex(
  catalog: Omit<LibraryCatalog, 'nameLangs' | 'license' | 'version'>,
  descriptions: Record<string, string>,
  library = join(PACKAGE, 'library'),
): IndexSizes {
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
  const names = namesFiles(
    new Map(
      pieces.map((piece) => [
        piece.id,
        { name: piece.name, description: descriptions[piece.id] ?? '' },
      ]),
    ),
  )
  const catalogText = linesJson(
    {
      license: LICENSE,
      version: 1,
      authors: catalog.authors,
      nameLangs: [...names.keys()],
      styles: catalog.styles,
    },
    'pieces',
    pieces,
  )
  writeFileSync(join(library, 'catalog.json'), catalogText)
  const ordered: Record<string, string> = {}
  for (const piece of pieces) ordered[piece.id] = descriptions[piece.id] ?? ''
  const searchText = linesObject({ license: LICENSE }, 'descriptions', ordered)
  writeFileSync(join(library, 'search.json'), searchText)
  writeTerms(library)
  rmSync(join(library, 'i18n'), { recursive: true, force: true })
  if (names.size) mkdirSync(join(library, 'i18n'))
  const sizes: IndexSizes = {
    catalog: { raw: Buffer.byteLength(catalogText), brotli: brotli(catalogText) },
    search: { raw: Buffer.byteLength(searchText), brotli: brotli(searchText) },
    names: [],
  }
  for (const [lang, file] of names) {
    const text = linesObject({ license: LICENSE }, 'pieces', file.pieces)
    writeFileSync(join(library, 'i18n', `${lang}.json`), text)
    sizes.names.push({ lang, pieces: Object.keys(file.pieces).length, brotli: brotli(text) })
  }
  return sizes
}

/** The library's catalogue and descriptions as written last. */
export function readIndex(library = join(PACKAGE, 'library')): {
  catalog: LibraryCatalog
  descriptions: Record<string, string>
} {
  const catalog = JSON.parse(readFileSync(join(library, 'catalog.json'), 'utf8')) as LibraryCatalog
  const search = JSON.parse(readFileSync(join(library, 'search.json'), 'utf8')) as LibrarySearchData
  return { catalog, descriptions: search.descriptions }
}
