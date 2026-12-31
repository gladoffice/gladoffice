// SPDX-License-Identifier: Apache-2.0
// The browser client (docs/spec/stt.md, 2): one transcription worker for the page, started
// on first use and kept (models stay open). The models are downloaded on their own from our
// site (`models/<sha>/`), on the web and in the desktop and mobile apps, which carry only the
// runtime. A build that lists none reports `missing`.
import { modelFolder, modelsSite, ortFolder } from '@gladoffice/cutout/folder'
import { largerState } from '@gladoffice/cutout/larger'
import { missingPieces, readDownloads, storedAll } from '@gladoffice/heavy-files'
import { filesInApp } from '@gladoffice/heavy-files/in-app'
import { serveNativeOnnx } from '@gladoffice/heavy-files/native-page'
import { readOrt, RUNTIMES, runtimeBytes } from '@gladoffice/heavy-files/ort'
import {
  LARGE_MODEL,
  type SttAvailability,
  type SttModel,
  type Transcriber,
  type Transcript,
} from './api'
import { listedName, neededFiles } from './model'
import type { SttReply, SttRequest } from './protocol'

let worker: Worker | null = null
/** a WebAssembly runtime that crashed stays broken: the next request starts a new worker */
let broken = false
/** the worker has its port to the desktop app's runtime */
let served = false
/** the larger model could not run: it is not tried again in this visit */
let failed = false
let next = 0

/** the larger model leaves memory after this long without work, ms: longer than a dictation waits for a voice */
const LARGE_IDLE = 150_000
let idle: ReturnType<typeof setTimeout> | undefined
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
  broken = served = false
}

const abortError = () => new DOMException('Cancelled', 'AbortError')

export const transcriber: Transcriber = {
  async availability(model: SttModel = 'base'): Promise<SttAvailability> {
    if (model === LARGE_MODEL) {
      // its download is its own, offered beside the choice (docs/spec/desktop.md, Larger AI models)
      const { state, bytes } = await largerState('speech')
      if (failed || (state !== 'ready' && state !== 'unfit')) return { state: 'missing' }
      return { state: 'ready', bytes, ...(state === 'unfit' && !served ? { unfit: true } : {}) }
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

  async transcribe(request, { signal, onProgress } = {}): Promise<Transcript> {
    const large = request.model === LARGE_MODEL
    // once it runs, its own memory is missing from what is free
    const unfit = large && (failed || (!served && (await largerState('speech')).state !== 'ready'))
    if (signal?.aborted) throw abortError()
    clearTimeout(idle)
    const id = ++next
    return new Promise<Transcript>((resolve, reject) => {
      const done = () => {
        signal?.removeEventListener('abort', onAbort)
        listeners.delete(id)
        if (listeners.size) return
        if (broken) stop()
        else if (served) idle = setTimeout(stop, LARGE_IDLE)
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
        if (reply.type === 'error' && reply.message !== 'AbortError') {
          broken = true
          if (large && !unfit) failed = true
        }
        done()
        if (reply.type === 'result') {
          if (reply.transcript.instead && !unfit) failed = true
          return resolve(reply.transcript)
        }
        if (reply.message === 'AbortError') return reject(abortError())
        reject(new Error(reply.message))
      })
      const message: SttRequest = {
        type: 'transcribe',
        id,
        request,
        ...(unfit ? { unfit } : {}),
        folder: modelFolder(),
        site: modelsSite(),
        ort: ortFolder(),
      }
      const to = start()
      if (large && !unfit && !served) {
        serveNativeOnnx(to, { cpu: true })
        served = true
      }
      // transferred: an hour is 230 MB, and the caller hands it over (api.ts)
      to.postMessage(message, [request.audio.buffer])
    })
  },
}
