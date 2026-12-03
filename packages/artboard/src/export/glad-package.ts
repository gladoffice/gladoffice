// SPDX-License-Identifier: Apache-2.0
import { createTimedWorker } from '@gladoffice/platform/timed-worker'
import type { PackageFiles } from '@gladoffice/platform/package-folder'
import type { ArtboardDocument } from '../types'
import { registerPackageFormat } from '@gladoffice/platform/package-entries'
import { GLAD_MIMETYPE } from '@gladoffice/platform/zip-head'
import {
  gladFolderFormat,
  readGlad as readInline,
  writeGlad as writeInline,
  type GladMediaCache,
} from './glad-codec'
import type { GladReadNotes } from './glad-files'
import type { GladJob, GladReadReply, GladReply } from './glad-jobs'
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

// a `.glad` folder's save asks this format what the previous design uses (docs/spec/
// gladdoc.md, Ownership): registered whenever a design is read or written
registerPackageFormat(GLAD_MIMETYPE, gladFolderFormat)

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

/** The document as a `.glad` package. Reusing a cache spares unchanged media. */
export async function writeGlad(
  doc: ArtboardDocument,
  cache?: GladMediaCache,
): Promise<Uint8Array> {
  if (!canUseGladWorker()) return writeInline(doc, cache)
  const wire = gladDocumentForWorker(doc)
  return run({ op: 'write', doc: wire, cacheId: cache && idOf(cache) }, () =>
    writeInline(gladDocumentFromWorker(wire), cache),
  )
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
  return gladDocumentFromWorker(reply.doc)
}
