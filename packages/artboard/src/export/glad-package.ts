// SPDX-License-Identifier: Apache-2.0
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import { packStrings, unpackStrings } from '@gladoffice/platform/shared-strings'
import { createTimedWorker } from '@gladoffice/platform/timed-worker'
import type { PackageFiles } from '@gladoffice/platform/package-folder'
import type { ArtboardDocument } from '../types'
import { readGlad as readInline, writeGlad as writeInline, type GladMediaCache } from './glad-codec'
import type { GladReadNotes } from './glad-files'
import {
  runExportJob,
  type GladJob,
  type GladReadReply,
  type GladReply,
  type GladWriteReply,
} from './glad-jobs'
import { gladDocumentForWorker, gladDocumentFromWorker } from './glad-unknown'
import { canUseGladWorker, createGladWorker } from './glad-worker'

export {
  embedGladFonts,
  gladEntries,
  gladFolderFormat,
  gladJsonEntries,
  gladListedEntries,
  readGladEntries,
} from './glad-codec'
export type { GladMediaCache } from './glad-codec'

const GLAD_OFF_THREAD_MIN_BYTES = 2 * 1024 * 1024

const cacheIds = new WeakMap<GladMediaCache, number>()
let lastCacheId = 0
function idOf(cache: GladMediaCache) {
  const known = cacheIds.get(cache)
  if (known !== undefined) return known
  const id = ++lastCacheId
  cacheIds.set(cache, id)
  return id
}

// Keep caller-side notes and caches available if the worker fails to load.
const fallbacks = new WeakMap<GladJob, () => Promise<GladReply>>()
const worker = createTimedWorker<GladJob, GladReply>({
  create: createGladWorker,
  inline: (request) => fallbacks.get(request)!(),
})

function run<R extends GladReply>(request: GladJob, fallback: () => Promise<R>): Promise<R> {
  fallbacks.set(request, fallback)
  return worker.run(request, {}) as Promise<R>
}

/** An export's files as one zip, made off the page (docs/spec/quality.md, Long tasks yield). */
export async function zipOffPage(
  files: Record<string, Uint8Array>,
  level: 0 | 6 = 6,
): Promise<Blob> {
  const job = { op: 'zip', files, level } as const
  const zip = await run(job, () => runExportJob(job))
  return new Blob([zip as BlobPart], { type: 'application/zip' })
}

/** The Office repair of a PowerPoint file (`officeRepaired`), made off the page. */
export function repairOffPage(bytes: Uint8Array): Promise<Uint8Array> {
  const job = { op: 'repair', bytes } as const
  return run(job, () => runExportJob(job))
}

/** A PowerPoint file with `info` as its document properties (document-info.md), off the page. */
export function writeInfoOffPage(bytes: Uint8Array, info: DocInfo): Promise<Uint8Array> {
  const job = { op: 'info', bytes, info } as const
  return run(job, () => runExportJob(job))
}

/** The document as a `.glad` package. Reusing a cache spares unchanged media; `notes.resets`
 * names each value the file cannot hold, which it leaves out or resets. */
export async function writeGlad(
  doc: ArtboardDocument,
  cache?: GladMediaCache,
  notes?: GladReadNotes,
): Promise<Uint8Array> {
  if (!canUseGladWorker()) return writeInline(doc, cache, notes)
  const wire = gladDocumentForWorker(doc)
  const job = { op: 'write', doc: packStrings(wire), cacheId: cache && idOf(cache) } as const
  const { bytes, resets } = await run<GladWriteReply>(job, async () => {
    const resets: string[] = []
    return { bytes: await writeInline(gladDocumentFromWorker(wire), cache, { resets }), resets }
  })
  notes?.resets?.push(...resets)
  return bytes
}

/** Read a `.glad` package and collect the requested notes. A prepare hook runs inline. */
export async function readGlad(
  bytes: Uint8Array,
  notes?: GladReadNotes,
  prepare?: (entries: PackageFiles) => void,
): Promise<ArtboardDocument> {
  if (bytes.byteLength < GLAD_OFF_THREAD_MIN_BYTES || prepare || !canUseGladWorker())
    return readInline(bytes, notes, prepare)
  const requested = notes && {
    newer: notes.newer,
    ignored: notes.ignored && [],
    resets: notes.resets && [],
    unknown: notes.unknown && [],
    extra: notes.extra && [],
  }
  const reply = await run<GladReadReply>({ op: 'read', bytes, notes: requested }, async () => ({
    doc: { doc: await readInline(bytes, notes), opaque: [] },
  }))
  if (notes && reply.notes) {
    if (reply.notes.newer) notes.newer = reply.notes.newer
    if (reply.notes.ignored) notes.ignored?.push(...reply.notes.ignored)
    if (reply.notes.resets) notes.resets?.push(...reply.notes.resets)
    if (reply.notes.unknown) notes.unknown?.push(...reply.notes.unknown)
    if (reply.notes.extra) notes.extra?.push(...reply.notes.extra)
  }
  return gladDocumentFromWorker(unpackStrings(reply.doc))
}
