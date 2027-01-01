// SPDX-License-Identifier: Apache-2.0
// The browser's client (docs/spec/translate-offline.md): one translation worker for the page,
// started on first use and ended when idle. The engine and the models are downloaded on their own
// from our site (`models/<sha>/`), on the web and in the desktop and mobile apps.
import { modelFolder, modelsSite } from '@gladoffice/cutout/folder'
import { missingPieces, readDownloads } from '@gladoffice/heavy-files'
import { workerClient } from '@gladoffice/heavy-files/worker-client'
import { listedModels, routeFiles, type DownloadProgress, type OfflineTranslator } from './api'
import type { TranslateMessage, TranslateReply } from './protocol'

const ask = workerClient<Parameters<DownloadProgress>, TranslateReply>(
  () =>
    new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'translation' }),
  'The translation worker failed',
)

/** the models this build offers, by their folders */
export const offlineModels = async (): Promise<string[]> =>
  listedModels(await readDownloads(modelFolder()))

export const offlineTranslator: OfflineTranslator = {
  async availability(route) {
    // a list that cannot be fetched rejects: a failed download, which the dialog can retry
    const files = routeFiles(await readDownloads(modelFolder()), route)
    if (!files) return { state: 'missing' }
    const missing = await missingPieces(
      files.flatMap((file) => file.pieces),
      modelsSite(),
    )
    const bytes = missing.reduce((n, piece) => n + piece.size, 0)
    return bytes ? { state: 'download', bytes } : { state: 'ready' }
  },
  async translate(request, { signal, onDownload } = {}) {
    const message = {
      type: 'translate',
      request,
      folder: modelFolder(),
      site: modelsSite(),
    } satisfies Omit<Extract<TranslateMessage, { type: 'translate' }>, 'id'>
    const onProgress = onDownload && ((p: Parameters<DownloadProgress>) => onDownload(...p))
    return (await ask(message, { signal, onProgress })).texts
  },
}
