// SPDX-License-Identifier: Apache-2.0
// The transcription worker (docs/spec/stt.md, 2 and 6): Whisper and Silero in onnxruntime-web's
// WebAssembly build, the runtime from the one runtime folder (`ort/<hash>/`); the desktop app's
// larger model in the app's own ONNX Runtime. The model files are
// downloaded on their own from our site (`models/<sha>/`), on the web and in the apps: each piece
// checked against the build's list, counted for the progress bar and kept.
import {
  gunzip,
  loadVerified,
  missingPieces,
  MODELS_CACHE,
  readDownloads,
  type Fetching,
} from '@gladoffice/heavy-files'
import {
  invokeViaPage,
  nativeOrt,
  openOrt,
  readOrt,
  runtimeBytes,
} from '@gladoffice/heavy-files/ort'
import { LARGE_MODEL } from './api'
import { listedName, neededFiles } from './model'
import { openStt } from './opened'
import { sttHandler, type OpenStt, type SttFolders, type SttRequest } from './protocol'

/**
 * The model holds 8-bit integers, which the native runtime computes on the processor. It has
 * not run on CUDA, DirectML or Core ML: none goes in here before its text and speed are measured
 * (docs/spec/stt.md, 6).
 */
const PROVIDERS = ['cpu']

const open: OpenStt = async (model, { folder, site, ort }, progress, signal) => {
  let fetching: Fetching = { signal }
  const [list, runtime] = await Promise.all([
    readDownloads(folder, fetching),
    readOrt(ort, fetching),
  ])
  const files = neededFiles(model).map((name) => {
    const pieces = list[listedName(model, name)]
    if (!pieces) throw new Error(`Cannot load ${name}: the build does not list it`)
    return { name, pieces }
  })
  const pieces = files.flatMap((file) => file.pieces)
  const total = pieces.reduce((n, p) => n + p.size, runtimeBytes(runtime, 'wasm'))
  // a model this device holds opens without a download to report
  const downloads = (await missingPieces(pieces, site)).length > 0
  let loaded = 0
  const onBytes = (count: number) => {
    loaded += count
    if (downloads) progress(loaded, Math.max(total, loaded))
  }
  const store = await globalThis.caches?.open(MODELS_CACHE).catch(() => undefined)
  const read = async (name: string) => {
    const file = files.find((file) => file.name === name)
    if (!file) throw new Error(`The speech-to-text files have no ${name}`)
    return gunzip(await loadVerified(file.pieces, site, store, onBytes, fetching))
  }
  // the larger model's files are read one by one, as each opens: its graphs are over a gigabyte
  const large = model === LARGE_MODEL
  const early = new Map<string, Uint8Array>()
  const [onnx] = await Promise.all([
    openOrt(runtime, 'wasm', onBytes, fetching),
    ...(large ? [] : files).map(async ({ name }) => early.set(name, await read(name))),
  ])
  const stt = await openStt(
    onnx,
    model,
    async (name) => early.get(name) ?? read(name),
    { executionProviders: ['wasm'], graphOptimizationLevel: 'all' },
    large ? nativeOrt(invokeViaPage, PROVIDERS) : undefined,
  )
  // a graph read again later is not this request's to cancel
  fetching = {}
  const where = stt.native ? `the native ONNX Runtime (${stt.native.provider})` : 'WebAssembly'
  console.info(`GladOffice: speech to text (${model}) runs on ${where}`)
  return stt
}

/** the better of the small models this device holds: a download would be one nobody was shown */
const smaller = async ({ folder, site }: SttFolders, signal: AbortSignal) => {
  const list = await readDownloads(folder, { signal })
  for (const model of ['small', 'base'] as const) {
    const pieces = neededFiles(model).flatMap((name) => list[listedName(model, name)] ?? [null])
    const known = pieces.filter((piece) => piece !== null)
    if (known.length === pieces.length && !(await missingPieces(known, site)).length) return model
  }
  return undefined
}

const handle = sttHandler(open, (reply) => self.postMessage(reply), smaller)
self.onmessage = (event: MessageEvent<SttRequest>) => {
  if (event.data?.type === 'transcribe' || event.data?.type === 'cancel') void handle(event.data)
}
