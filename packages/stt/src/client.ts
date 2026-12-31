// SPDX-License-Identifier: Apache-2.0
// The browser client (docs/spec/stt.md, 2): one transcription worker for the page, started
// on first use and ended after two minutes without a request. The models are downloaded on their own from our
// site (`models/<sha>/`), on the web and in the desktop and mobile apps, which carry only the
// runtime. A build that lists none reports `missing`.
import { modelFolder, modelsSite, ortFolder } from '@gladoffice/cutout/folder'
import { missingPieces, readDownloads, storedAll } from '@gladoffice/heavy-files'
import { filesInApp } from '@gladoffice/heavy-files/in-app'
import { readOrt, RUNTIMES, runtimeBytes } from '@gladoffice/heavy-files/ort'
import { workerClient } from '@gladoffice/heavy-files/worker-client'
import type { SttAvailability, SttModel, SttProgress, Transcriber, Transcript } from './api'
import { listedName, neededFiles } from './model'
import type { SttReply, SttRequest } from './protocol'

const ask = workerClient<SttProgress, SttReply>(
  () =>
    new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'transcription' }),
  'The transcription worker failed',
)

export const transcriber: Transcriber = {
  async availability(model: SttModel = 'base'): Promise<SttAvailability> {
    // a list that cannot be fetched rejects: a failed download, which the dialog can retry
    const [list, runtime] = await Promise.all([readDownloads(modelFolder()), readOrt(ortFolder())])
    const files = neededFiles(model).map((name) => list[listedName(name)])
    if (files.some((pieces) => !pieces)) return { state: 'missing' }
    const pieces = files.flatMap((p) => p!)
    // what is still to come: the agent must not download the rest of a model unasked
    const missing = await missingPieces(pieces, modelsSite())
    const runtimeHere =
      filesInApp() || (await storedAll(runtime.folder, [RUNTIMES.wasm.binary], runtime.sizes))
    const sum = (list: typeof pieces) => list.reduce((n, p) => n + p.size, 0)
    if (!missing.length && runtimeHere) return { state: 'ready', bytes: sum(pieces) }
    const bytes = sum(missing) + (runtimeHere ? 0 : runtimeBytes(runtime, 'wasm'))
    return { state: 'download', bytes }
  },

  async transcribe(request, options = {}): Promise<Transcript> {
    const message = {
      type: 'transcribe',
      request,
      folder: modelFolder(),
      site: modelsSite(),
      ort: ortFolder(),
    } satisfies Omit<Extract<SttRequest, { type: 'transcribe' }>, 'id'>
    // transferred: an hour is 230 MB, and the caller hands it over (api.ts)
    return (await ask(message, { ...options, transfer: [request.audio.buffer] })).transcript
  },
}
