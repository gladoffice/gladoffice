// SPDX-License-Identifier: Apache-2.0
// The translation worker (docs/spec/translate-offline.md): the engine and the route's models, from
// our own site on the web and in the apps, each piece checked against the build's list and kept.
import {
  gunzip,
  loadVerified,
  missingPieces,
  MODELS_CACHE,
  readDownloads,
} from '@gladoffice/heavy-files'
import { ENGINE_FILE, routeFiles } from './api'
import { openEngine } from './engine'
import { translateHandler, type TranslateMessage } from './protocol'

const handle = translateHandler(
  async (route, signal, { folder, site }, progress) => {
    const fetching = signal ? { signal } : {}
    const files = routeFiles(await readDownloads(folder, fetching), route)
    if (!files) throw new Error(`The build has no translation model for ${route.join(', ')}`)
    // a model this device holds opens without a download to report
    const missing = await missingPieces(
      files.flatMap((file) => file.pieces),
      site,
    )
    const total = missing.reduce((n, piece) => n + piece.size, 0)
    const store = await globalThis.caches?.open(MODELS_CACHE).catch(() => undefined)
    let loaded = 0
    const opened = await Promise.all(
      files.map(async ({ name, pieces }) => {
        const coming = pieces.some((piece) => missing.includes(piece))
        const packed = await loadVerified(
          pieces,
          site,
          store,
          (count) => {
            if (coming) progress(Math.min((loaded += count), total), total)
          },
          fetching,
        )
        return [name, await gunzip(packed)] as const
      }),
    )
    const inFolder = (folder: string) =>
      new Map(
        opened.flatMap(([name, bytes]) =>
          name.startsWith(`${folder}/`) ? [[name.slice(folder.length + 1), bytes] as const] : [],
        ),
      )
    return openEngine(
      new Map(opened).get(ENGINE_FILE)!,
      route.map((folder) => ({ folder, files: inFolder(folder) })),
    )
  },
  (reply) => self.postMessage(reply),
)
self.onmessage = (event: MessageEvent<TranslateMessage>) => {
  if (event.data?.type === 'translate' || event.data?.type === 'cancel') void handle(event.data)
}
