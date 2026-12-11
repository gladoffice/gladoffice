// SPDX-License-Identifier: Apache-2.0
// The package's served files as the view reads them: the main files joined with the shards
// listed with the main pieces (docs/spec/music-library.md, Served files, Classical shard).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  isListedShard,
  withListedShards,
  withShardSearch,
  type LibraryCatalog,
  type LibraryNames,
  type LibrarySearchData,
} from '../src/catalog'
import { LibraryFiles } from '../src/files'

export const LIBRARY = join(import.meta.dirname, '..', 'library')
const read = <T>(path: string) => JSON.parse(readFileSync(join(LIBRARY, path), 'utf8')) as T
const listed = (read<LibraryCatalog>('catalog.json').shards ?? [])
  .filter(isListedShard)
  .map((shard) => shard.path)

/** the package's own files, as the view would fetch them */
export const diskFiles = () =>
  new LibraryFiles(
    async (url) =>
      new Response(readFileSync(join(LIBRARY, decodeURIComponent(url.split('/library/')[1]!)))),
  )

export const servedCatalog = (): LibraryCatalog =>
  withListedShards(
    read('catalog.json'),
    listed.map((path) => read(`${path}catalog.json`)),
  )

export const servedSearch = (): LibrarySearchData =>
  withShardSearch(
    read('search.json'),
    listed.map((path) => read(`${path}search.json`)),
  )

export const servedNames = (lang: string): LibraryNames => {
  const all = ['', ...listed].map((path) => read<LibraryNames>(`${path}i18n/${lang}.json`))
  return { license: all[0]!.license, pieces: Object.assign({}, ...all.map((n) => n.pieces)) }
}
