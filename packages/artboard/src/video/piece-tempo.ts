// SPDX-License-Identifier: Apache-2.0
// The tempo of a library piece a Music clip plays (docs/spec/video.md, 3, Beat grid), for
// clips made before clips kept it: the music library's catalogue is loaded only when such a
// clip exists, on the first call, and once.
import type { ArtboardDocument } from '../types'
import { tempoOf, type Tempo } from './beats'

/** the pieces of the document's Music clips that have no tempo of their own */
export function piecesWithoutTempo(doc: Pick<ArtboardDocument, 'audio'>): string[] {
  const out = new Set<string>()
  for (const c of doc.audio ?? [])
    if (c.track === 'music' && c.piece && c.bpm === undefined) out.add(c.piece)
  return [...out]
}

let catalog: Promise<Map<string, Tempo>> | null = null

/** every catalogued piece's tempo, by id (the catalogue loaded on the first call) */
function tempos(): Promise<Map<string, Tempo>> {
  catalog ??= import('@gladoffice/music-library/files')
    .then(({ LibraryFiles }) => new LibraryFiles().catalog())
    .then((c) => {
      const out = new Map<string, Tempo>()
      for (const p of c.pieces) {
        const tempo = tempoOf(p)
        if (tempo) out.set(p.id, tempo)
      }
      return out
    })
    .catch((error: unknown) => {
      // a failed load is tried again next time
      catalog = null
      throw error
    })
  return catalog
}

/**
 * The tempo of each of `ids` the catalogue knows (the beat grid's `lookup`); an empty map
 * without loading anything when `ids` is empty, or when the catalogue cannot be read.
 */
export async function loadPieceTempos(ids: readonly string[]): Promise<Map<string, Tempo>> {
  if (!ids.length) return new Map()
  try {
    const all = await tempos()
    return new Map(ids.flatMap((id) => (all.has(id) ? [[id, all.get(id)!] as const] : [])))
  } catch {
    return new Map()
  }
}
