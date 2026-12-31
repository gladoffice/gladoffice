// SPDX-License-Identifier: Apache-2.0
// The browser client (docs/spec/stt.md, 2): one transcription worker for the page, started
// on first use and kept (models stay open). The models are downloaded on their own from our
// site (`models/<sha>/`), on the web and in the desktop and mobile apps, which carry only the
// runtime. A build that lists none reports `missing`.
import { modelFolder, modelsSite, ortFolder } from '@gladoffice/cutout/folder'
import { missingPieces, readDownloads, storedAll } from '@gladoffice/heavy-files'
import { filesInApp } from '@gladoffice/heavy-files/in-app'
import { readOrt, RUNTIMES, runtimeBytes } from '@gladoffice/heavy-files/ort'
import type { SttAvailability, SttModel, Transcriber, Transcript } from './api'
import { listedName, neededFiles } from './model'
import type { SttReply, SttRequest } from './protocol'

let worker: Worker | null = null
/** a WebAssembly runtime that crashed stays broken: the next request starts a new worker */
let broken = false
let next = 0
const listeners = new Map<number, (reply: SttReply) => void>()

function start(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./worker.ts', import.meta.url), {
    type: 'module',
    name: 'transcription',
  })
  worker.onmessage = (event: MessageEvent<SttReply>) => listeners.get(event.data.id)?.(event.data)
  worker.onerror = (event) => {
    for (const [id, listen] of listeners)
      listen({ type: 'error', id, message: event.message || 'The transcription worker failed' })
    stop()
  }
  return worker
}

function stop() {
  worker?.terminate()
  worker = null
  broken = false
}

const abortError = () => new DOMException('Cancelled', 'AbortError')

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

  transcribe(request, { signal, onProgress } = {}): Promise<Transcript> {
    if (signal?.aborted) return Promise.reject(abortError())
    const id = ++next
    return new Promise<Transcript>((resolve, reject) => {
      const done = () => {
        signal?.removeEventListener('abort', onAbort)
        listeners.delete(id)
        if (broken && !listeners.size) stop()
      }
      const onAbort = () => {
        worker?.postMessage({ type: 'cancel', id } satisfies SttRequest)
        done()
        reject(abortError())
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      listeners.set(id, (reply) => {
        if (reply.type === 'progress') {
          onProgress?.(reply.progress)
          return
        }
        if (reply.type === 'error' && reply.message !== 'AbortError') broken = true
        done()
        if (reply.type === 'result') return resolve(reply.transcript)
        if (reply.message === 'AbortError') return reject(abortError())
        reject(new Error(reply.message))
      })
      const message: SttRequest = {
        type: 'transcribe',
        id,
        request,
        folder: modelFolder(),
        site: modelsSite(),
        ort: ortFolder(),
      }
      // transferred: an hour is 230 MB, and the caller hands it over (api.ts)
      start().postMessage(message, [request.audio.buffer])
    })
  },
}
