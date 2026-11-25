// SPDX-License-Identifier: Apache-2.0
// The tempo of a library piece a Music clip plays (docs/spec/video.md, 3, Beat grid), for
// clips made before clips kept it: the music library's catalogue is loaded only when such a
// clip exists, on the first call, and once; its shards only when an id is not in it
// (docs/spec/music-library.md, Lookup by id).
import type { LibraryFiles } from '@gladoffice/music-library/files'
import type { ArtboardDocument } from '../types'
import { tempoOf, type Tempo } from './beats'

/** the pieces of the document's Music clips that have no tempo of their own */
export function piecesWithoutTempo(doc: Pick<ArtboardDocument, 'audio'>): string[] {
  const out = new Set<string>()
  for (const c of doc.audio ?? [])
    if (c.track === 'music' && c.piece && c.bpm === undefined) out.add(c.piece)
  return [...out]
}

let library: Promise<LibraryFiles> | null = null

/** the library's files, made on the first call; they keep what they have read */
function files(): Promise<LibraryFiles> {
  library ??= import('@gladoffice/music-library/files').then(
    ({ LibraryFiles }) => new LibraryFiles(),
  )
  return library
}

/**
 * The tempo of each of `ids` the catalogue knows (the beat grid's `lookup`); an empty map
 * without loading anything when `ids` is empty, or when the catalogue cannot be read.
 */
export async function loadPieceTempos(ids: readonly string[]): Promise<Map<string, Tempo>> {
  if (!ids.length) return new Map()
  try {
    const found = await Promise.all(ids.map(async (id) => (await files()).find(id)))
    return new Map(
      found.flatMap((entry) => {
        const tempo = entry && tempoOf(entry.piece)
        return tempo ? [[entry.piece.id, tempo] as const] : []
      }),
    )
  } catch {
    return new Map()
  }
}
