// SPDX-License-Identifier: MIT
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * The music library's pieces as the catalogue at `catalog` lists them, with the pieces of its
 * shards (`shards[].path`, the video scores: docs/spec/music-library.md, Served files); an
 * empty list when there is no catalogue.
 * @param {string} catalog
 * @returns {{ id: string, bpm?: number, meter?: string }[]}
 */
export function libraryPieces(catalog) {
  if (!existsSync(catalog)) return []
  const main = JSON.parse(readFileSync(catalog, 'utf8'))
  const pieces = [...main.pieces]
  for (const shard of main.shards ?? []) {
    const file = join(dirname(catalog), shard.path, 'catalog.json')
    if (existsSync(file)) pieces.push(...JSON.parse(readFileSync(file, 'utf8')).pieces)
  }
  return pieces
}
