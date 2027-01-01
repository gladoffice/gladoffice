// SPDX-License-Identifier: Apache-2.0
import { zipSync } from 'fflate'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import { packStrings, unpackStrings } from '@gladoffice/platform/shared-strings'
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
  | ExportJob

/** the last step of an export, long on a large one and the same for any document */
export type ExportJob =
  | { op: 'zip'; files: Record<string, Uint8Array>; level: 0 | 6 }
  | { op: 'repair'; bytes: Uint8Array }
  | { op: 'info'; bytes: Uint8Array; info: DocInfo }

export interface GladReadReply {
  doc: GladWireDocument
  notes?: GladReadNotes
}

export type GladWriteReply = { bytes: Uint8Array; resets: string[] }

export type GladReply = Uint8Array | GladReadReply | GladWriteReply

export async function runExportJob(job: ExportJob): Promise<Uint8Array> {
  if (job.op === 'zip') return zipSync(job.files, { level: job.level })
  if (job.op === 'info') {
    const { writeDocInfo } = await import('@gladoffice/ooxml-repair/doc-info-write')
    // generated: the bytes come from our own writer, not from outside
    return writeDocInfo(job.bytes, 'pptx', job.info, true)
  }
  const { repairPackage } = await import('@gladoffice/ooxml-repair')
  return repairPackage(job.bytes, 'pptx')
}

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
      const { doc, cacheId } = request
      const resets: string[] = []
      const sent = gladDocumentFromWorker(unpackStrings(doc))
      const bytes = await writeGlad(sent, cacheFor(cacheId), { resets })
      call.transfer([bytes.buffer as ArrayBuffer])
      return { bytes, resets }
    }
    if (request.op !== 'read') {
      const bytes = await runExportJob(request)
      call.transfer([bytes.buffer as ArrayBuffer])
      return bytes
    }
    const notes = request.notes
    const doc = await readGlad(request.bytes, notes)
    return { doc: packStrings(gladDocumentForWorker(doc)), notes }
  }
}
