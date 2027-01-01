// SPDX-License-Identifier: Apache-2.0
// The browser client (docs/spec/stt.md, 2): one transcription worker for the page, started
// on first use and ended when idle. The models are downloaded on their own from our site
// (`models/<sha>/`), on the web and in the desktop and mobile apps, which carry only the runtime.
// A build that lists none reports `missing`.
import { modelFolder, modelsSite, ortFolder } from '@gladoffice/cutout/folder'
import { largerState } from '@gladoffice/cutout/larger'
import { missingPieces, readDownloads, storedAll } from '@gladoffice/heavy-files'
import { filesInApp } from '@gladoffice/heavy-files/in-app'
import { serveNativeOnnx } from '@gladoffice/heavy-files/native-page'
import { readOrt, RUNTIMES, runtimeBytes } from '@gladoffice/heavy-files/ort'
import { workerClient } from '@gladoffice/heavy-files/worker-client'
import {
  LARGE_MODEL,
  type SttAvailability,
  type SttModel,
  type SttProgress,
  type Transcriber,
  type Transcript,
} from './api'
import { listedName, neededFiles } from './model'
import type { SttReply, SttRequest } from './protocol'

/** the worker has its port to the desktop app's runtime */
let served = false
/** the larger model is open in the worker: its own memory is missing from what is free */
let loaded = false
/** the larger model could not run: it is not tried again in this visit */
let failed = false

const ask = workerClient<SttProgress, SttReply>(
  () =>
    new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'transcription' }),
  'The transcription worker failed',
  () => (served = loaded = false),
)

export const transcriber: Transcriber = {
  async availability(model: SttModel = 'base'): Promise<SttAvailability> {
    if (model === LARGE_MODEL) {
      // its download is its own, offered beside the choice (docs/spec/desktop.md, Larger AI models)
      const { state, bytes } = await largerState('speech')
      if (failed || (state !== 'ready' && state !== 'unfit')) return { state: 'missing' }
      return { state: 'ready', bytes, ...(state === 'unfit' && !loaded ? { unfit: true } : {}) }
    }
    // a list that cannot be fetched rejects: a failed download, which the dialog can retry
    const [list, runtime] = await Promise.all([readDownloads(modelFolder()), readOrt(ortFolder())])
    const files = neededFiles(model).map((name) => list[listedName(model, name)])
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
    const large = request.model === LARGE_MODEL
    const unfit = large && (failed || (!loaded && (await largerState('speech')).state !== 'ready'))
    const message = {
      type: 'transcribe',
      request,
      ...(unfit ? { unfit } : {}),
      folder: modelFolder(),
      site: modelsSite(),
      ort: ortFolder(),
    } satisfies Omit<Extract<SttRequest, { type: 'transcribe' }>, 'id'>
    const prepare = (worker: Worker) => {
      if (!large || unfit || served) return
      serveNativeOnnx(worker, { cpu: true })
      served = true
    }
    const onProgress = (progress: SttProgress) => {
      // a Cancel before this leaves nothing open
      if (large && !unfit && progress.stage === 'transcribe') loaded = true
      options.onProgress?.(progress)
    }
    try {
      // transferred: an hour is 230 MB, and the caller hands it over (api.ts)
      const transfer = [request.audio.buffer]
      const { transcript } = await ask(message, { ...options, onProgress, prepare, transfer })
      if (transcript.instead && !unfit) failed = true
      return transcript
    } catch (error) {
      if (large && !unfit && (error as Error).name !== 'AbortError') failed = true
      throw error
    }
  },
}
