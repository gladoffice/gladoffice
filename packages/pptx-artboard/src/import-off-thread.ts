// SPDX-License-Identifier: Apache-2.0
import { createTimedWorker } from '@gladoffice/platform/timed-worker'
import { PartTooLargeError } from '@gladoffice/platform/zip-parts'
import type { ImportProgress, ImportReply, ImportRequest, ImportResult } from './import-jobs'
import { applyRaster, reportKey } from './import-pictures'
import { rasterizeOnPage } from './import-raster'

/** Open a deck in a worker where available, keeping the source bytes for in-place saves. */
export async function importPptxOffThread(
  bytes: Uint8Array,
  {
    name,
    progress,
    signal,
  }: { name?: string; progress?: (n: number, count: number) => void; signal?: AbortSignal } = {},
): Promise<ImportResult> {
  const worker = createTimedWorker<ImportRequest, ImportReply>({
    create: () =>
      typeof Worker !== 'undefined' && typeof document !== 'undefined'
        ? new Worker(new URL('./pptxImport.worker.ts', import.meta.url), { type: 'module' })
        : null,
    inline: async (request, call) => (await import('./import-jobs')).runImportInline(request, call),
  })
  let reply: ImportReply
  try {
    reply = await worker.run(
      { bytes, ...(name === undefined ? {} : { name }) },
      {
        ...(progress ? { progress: (value) => progress(...(value as ImportProgress)) } : {}),
        ...(signal ? { signal } : {}),
      },
    )
  } finally {
    worker.dispose()
  }
  signal?.throwIfAborted()
  if ('xmlLimit' in reply) {
    const { part, bytes, limit } = reply.xmlLimit
    throw new PartTooLargeError(part, bytes, limit)
  }
  const { imported, deferred } = reply
  if (deferred.length) {
    const report = new Map(
      imported.report.items.map((item) => [reportKey(item.slide, item.code), item]),
    )
    for (const { target, ext, bytes, slide } of deferred) {
      const url = bytes ? await rasterizeOnPage(bytes, ext) : null
      signal?.throwIfAborted()
      applyRaster(target, url, slide === undefined ? undefined : { index: slide, report })
    }
    imported.report.items = [...report.values()]
  }
  return imported
}
