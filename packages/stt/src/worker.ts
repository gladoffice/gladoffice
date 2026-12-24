// SPDX-License-Identifier: Apache-2.0
// The transcription worker (docs/spec/stt.md, 2 and 6): Whisper and Silero in onnxruntime-web's
// WebAssembly build, the runtime from the one runtime folder (`ort/<hash>/`), but Whisper in the
// desktop app's own ONNX Runtime where the page offers it. The model files are
// downloaded on their own from our site (`models/<sha>/`), on the web and in the apps: each piece
// checked against the build's list, counted for the progress bar and kept.
import {
  gunzip,
  loadVerified,
  missingPieces,
  MODELS_CACHE,
  readDownloads,
} from '@gladoffice/heavy-files'
import {
  hasNative,
  invokeViaPage,
  nativeFirst,
  nativeOrt,
  openOrt,
  readOrt,
  runtimeBytes,
} from '@gladoffice/heavy-files/ort'
import { listedName, neededFiles } from './model'
import { openStt } from './opened'
import { sttHandler, type OpenStt, type SttRequest } from './protocol'

/**
 * The models hold 8-bit integers, which the native runtime computes on the processor. They have
 * not run on CUDA, DirectML or Core ML: none goes in here before its text and speed are measured
 * (docs/spec/stt.md, 6).
 */
const PROVIDERS = ['cpu']

const open: OpenStt = async (model, { folder, site, ort }, progress, signal, native) => {
  const fetching = { signal }
  const [list, runtime] = await Promise.all([
    readDownloads(folder, fetching),
    readOrt(ort, fetching),
  ])
  const files = neededFiles(model).map((name) => {
    const pieces = list[listedName(name)]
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
  const [onnx, opened] = await Promise.all([
    openOrt(runtime, 'wasm', onBytes, fetching),
    Promise.all(
      files.map(async ({ name, pieces }) => {
        const packed = await loadVerified(pieces, site, store, onBytes, fetching)
        return [name, await gunzip(packed)] as const
      }),
    ),
  ])
  const byName = new Map(opened)
  const openOn = (runtime?: ReturnType<typeof nativeOrt>) =>
    openStt(
      onnx,
      model,
      async (name) => {
        const bytes = byName.get(name)
        if (!bytes) throw new Error(`The speech-to-text files have no ${name}`)
        return bytes
      },
      { executionProviders: ['wasm'], graphOptimizationLevel: 'all' },
      runtime,
    )
  const stt = await nativeFirst(
    native && (await hasNative()),
    () => openOn(nativeOrt(invokeViaPage, PROVIDERS)),
    () => openOn(),
  )
  const where = stt.native ? `the native ONNX Runtime (${stt.native.provider})` : 'WebAssembly'
  console.info(`GladOffice: speech to text (${model}) runs on ${where}`)
  return stt
}

const handle = sttHandler(open, (reply) => self.postMessage(reply))
self.onmessage = (event: MessageEvent<SttRequest>) => {
  if (event.data?.type === 'transcribe' || event.data?.type === 'cancel') void handle(event.data)
}
