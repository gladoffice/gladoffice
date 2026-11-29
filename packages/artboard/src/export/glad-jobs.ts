// SPDX-License-Identifier: Apache-2.0
import type { ServeHandle } from '@gladoffice/platform/timed-worker'
import { readGlad, writeGlad, type GladMediaCache } from './glad-codec'
import type { GladReadNotes } from './glad-files'
import {
  gladDocumentForWorker,
  gladDocumentFromWorker,
  type GladWireDocument,
} from './glad-unknown'

export type GladJob =
  | { op: 'write'; doc: GladWireDocument; cacheId?: number }
  | { op: 'read'; bytes: Uint8Array; notes?: GladReadNotes }

export interface GladReadReply {
  doc: GladWireDocument
  notes?: GladReadNotes
}

export type GladReply = Uint8Array | GladReadReply

export function createGladJob(): ServeHandle<GladJob, GladReply> {
  const caches = new Map<number, GladMediaCache>()
  const cacheFor = (id: number | undefined) => {
    if (id === undefined) return
    const cached = caches.get(id)
    if (cached) return cached
    const cache: GladMediaCache = new Map()
    caches.set(id, cache)
    if (caches.size > 4) caches.delete(caches.keys().next().value!)
    return cache
  }

  return async (request, call) => {
    if (request.op === 'write') {
      const bytes = await writeGlad(gladDocumentFromWorker(request.doc), cacheFor(request.cacheId))
      call.transfer([bytes.buffer as ArrayBuffer])
      return bytes
    }
    const notes = request.notes
    const doc = await readGlad(request.bytes, notes)
    return { doc: gladDocumentForWorker(doc), notes }
  }
}
