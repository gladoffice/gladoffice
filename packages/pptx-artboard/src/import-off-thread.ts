// SPDX-License-Identifier: Apache-2.0
import { unpackStrings } from '@gladoffice/platform/shared-strings'
import { createTimedWorker } from '@gladoffice/platform/timed-worker'
import { PartTooLargeError } from '@gladoffice/platform/zip-parts'
import type { ImportProgress, ImportReply, ImportRequest, ImportResult } from './import-jobs'
import { applyRaster, reportKey } from './import-pictures'
import { rasterizeOnPage } from './import-raster'

/** how long the import may go without another slide read */
const QUIET_MS = 180_000

function createImportWorker() {
  return createTimedWorker<ImportRequest, ImportReply>({
    create: () =>
      typeof Worker !== 'undefined' && typeof document !== 'undefined'
        ? new Worker(new URL('./pptxImport.worker.ts', import.meta.url), { type: 'module' })
        : null,
    inline: async (request, call) => (await import('./index')).runImportInline(request, call),
  })
}

let warmedWorker: ReturnType<typeof createImportWorker> | undefined

/** Start loading the import worker while the editor boots. */
export function warmPptxImport(): void {
  warmedWorker ??= createImportWorker()
  warmedWorker.warm()
}

/** Open a deck in a worker where available, keeping the source bytes for in-place saves. */
export async function importPptxOffThread(
  bytes: Uint8Array,
  {
    name,
    progress,
    signal,
  }: { name?: string; progress?: (n: number, count: number) => void; signal?: AbortSignal } = {},
): Promise<ImportResult> {
  const worker = warmedWorker ?? createImportWorker()
  warmedWorker = undefined
  let reply: ImportReply
  try {
    reply = await worker.run(
      { bytes, ...(name === undefined ? {} : { name }) },
      {
        timeoutMs: QUIET_MS,
        quiet: true,
        ...(progress && {
          progress: (value) => {
            const [n, count] = value as ImportProgress
            if (count) progress(n, count)
          },
        }),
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
  const { imported, deferred } = unpackStrings(reply)
  if (deferred.length) {
    const report = new Map(
      imported.report.items.map((item) => [reportKey(item.slide, item.code), item]),
    )
    const drawn = new Map<Uint8Array, string | null>()
    for (const { target, ext, bytes, slide } of deferred) {
      if (bytes && !drawn.has(bytes)) drawn.set(bytes, await rasterizeOnPage(bytes, ext))
      const url = bytes ? drawn.get(bytes)! : null
      signal?.throwIfAborted()
      applyRaster(target, url, slide === undefined ? undefined : { index: slide, report })
    }
    imported.report.items = [...report.values()]
  }
  return imported
}
