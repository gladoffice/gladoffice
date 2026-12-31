// SPDX-License-Identifier: Apache-2.0
/**
 * The browser client (docs/spec/tts.md, 6 and 11): one speech worker for the page, started on
 * first use and kept (the model stays open). The files live in the build's speech folder
 * (`tts/<hash>/`) and runtime folder (`ort/<hash>/`); the service worker keeps them once used
 * (`gladoffice-tts`). A build without speech files reports `missing`. The desktop app carries
 * them on disk (`filesInApp`): they are `ready` there and their loading is no download.
 */
import { downloadBytes, pieceUrls, readList } from '@gladoffice/heavy-files'
import { filesInApp } from '@gladoffice/heavy-files/in-app'
import { serveNativeOnnx } from '@gladoffice/heavy-files/native-page'
import { readOrt, runtimeBytes } from '@gladoffice/heavy-files/ort'
import type { SpeechAvailability, SpeechChunk, SpeechEngine, SpeechResult } from './api'
import { G2P_FILES } from './g2p/load'
import { MODEL_FILE, voiceFile } from './model'
import { SPEECH_CACHE } from './cache'
import type { TtsReply, TtsRequest } from './protocol'
import { ROBOT, VOICES } from './voices'

const url = (path: string) => new URL(path, document.baseURI).href
/** the speech folder's absolute URL, '' when this build ships none */
const folder = (): string => {
  const path = import.meta.env.GLADOFFICE_TTS ?? ''
  return path && url(path)
}
const ortFolder = () => url(import.meta.env.GLADOFFICE_ORT || 'ort/dev/')

let worker: Worker | null = null
let next = 0
const listeners = new Map<number, (reply: TtsReply) => void>()

function start(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'speech' })
  serveNativeOnnx(worker)
  worker.onmessage = (event: MessageEvent<TtsReply>) => listeners.get(event.data.id)?.(event.data)
  worker.onerror = (event) => {
    for (const [id, listen] of listeners)
      listen({ type: 'error', id, message: event.message || 'The speech worker failed' })
    worker?.terminate()
    worker = null
  }
  return worker
}

const abortError = () => new DOMException('Cancelled', 'AbortError')

type Answer = { type: 'chunk'; chunk: SpeechChunk } | { type: 'result'; result: SpeechResult }

/** one request's answers from the worker: each chunk, or the whole result when `whole` */
async function* ask(
  request: Parameters<SpeechEngine['speak']>[0],
  options: Parameters<SpeechEngine['speak']>[1] = {},
  whole = false,
): AsyncGenerator<Answer> {
  const { signal, onDownload, onSpoken } = options
  if (signal?.aborted) throw abortError()
  if (!folder() && request.voice !== ROBOT) throw new Error('Speech is not available in this build')
  const id = ++next
  const replies: TtsReply[] = []
  let wake: (() => void) | null = null
  const push = (reply: TtsReply) => {
    replies.push(reply)
    wake?.()
  }
  listeners.set(id, push)
  const onAbort = () => {
    worker?.postMessage({ type: 'cancel', id } satisfies TtsRequest)
    push({ type: 'error', id, message: 'AbortError' })
  }
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    const message: TtsRequest = {
      type: 'speak',
      id,
      request,
      whole,
      folder: folder(),
      ort: ortFolder(),
    }
    start().postMessage(message)
    for (;;) {
      if (!replies.length) await new Promise<void>((resolve) => (wake = resolve))
      wake = null
      const reply = replies.shift()!
      if (reply.type === 'progress') {
        // the desktop app reads the files from disk: nothing downloads, no progress to show
        if (!filesInApp()) onDownload?.({ loaded: reply.loaded, total: reply.total })
      } else if (reply.type === 'chunk') yield { type: 'chunk', chunk: reply.chunk }
      else if (reply.type === 'spoken') onSpoken?.()
      else if (reply.type === 'result') yield { type: 'result', result: reply.result }
      else if (reply.type === 'done') return
      else throw reply.message === 'AbortError' ? abortError() : new Error(reply.message)
    }
  } finally {
    signal?.removeEventListener('abort', onAbort)
    listeners.delete(id)
  }
}

async function* speak(
  request: Parameters<SpeechEngine['speak']>[0],
  options?: Parameters<SpeechEngine['speak']>[1],
): AsyncGenerator<SpeechChunk> {
  for await (const answer of ask(request, options)) if (answer.type === 'chunk') yield answer.chunk
}

/** the whole speech, joined and written as WAV in the worker */
async function speakAll(
  request: Parameters<SpeechEngine['speak']>[0],
  options?: Parameters<SpeechEngine['speak']>[1],
): Promise<SpeechResult> {
  for await (const answer of ask(request, options, true))
    if (answer.type === 'result') return answer.result
  throw new Error('The speech worker sent no result')
}

async function cache(): Promise<Cache | undefined> {
  try {
    return await globalThis.caches?.open(SPEECH_CACHE)
  } catch {
    return undefined
  }
}

async function storedBytes(): Promise<number> {
  const store = await cache()
  let total = 0
  for (const request of (await store?.keys()) ?? []) {
    const response = await store!.match(request)
    const length = Number(response?.headers.get('content-length'))
    total += length > 0 ? length : ((await response?.blob())?.size ?? 0)
  }
  return total
}

export const speech: SpeechEngine = {
  voices: VOICES,
  async availability(): Promise<SpeechAvailability> {
    const at = folder()
    if (!at) return { state: 'missing' }
    // a list that cannot be fetched rejects: a failed download, which the dialog can retry
    const [sizes, runtime] = await Promise.all([readList(at), readOrt(ortFolder())])
    // the first use: the model, the G2P data, the runtime and one voice; any other voice
    // (about 0.5 MB) downloads when it is first used
    const bytes =
      downloadBytes(sizes, [MODEL_FILE, ...G2P_FILES, voiceFile(VOICES[0]!.id)]) +
      runtimeBytes(runtime, 'wasm')
    if (filesInApp()) return { state: 'ready', bytes }
    const served = sizes[`${MODEL_FILE}.gz`] ? `${MODEL_FILE}.gz` : MODEL_FILE
    const stored = await globalThis.caches?.match(pieceUrls(at, served, sizes)[0]!)
    return { state: stored ? 'ready' : 'download', bytes }
  },
  speak,
  speakAll,
  prepareRobot: () => start().postMessage({ type: 'prepare' } satisfies TtsRequest),
  storedBytes,
  async removeStored() {
    await globalThis.caches?.delete(SPEECH_CACHE)
  },
}
