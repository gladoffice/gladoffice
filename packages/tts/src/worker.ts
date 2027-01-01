// SPDX-License-Identifier: Apache-2.0
/**
 * The speech worker (docs/spec/tts.md, 2 and 6): Kokoro v1.1-zh (q4) in onnxruntime-web's
 * WebAssembly build (the proof of concept found WebGPU no faster for this model; the desktop
 * app's native ONNX Runtime first, docs/spec/native-compute.md), with the model, voices and
 * G2P data from the build's speech folder (`tts/<hash>/`, gzipped pieces) and the runtime from
 * the one runtime folder (`ort/<hash>/`). Everything is downloaded once, counted for the
 * progress bar, and kept by the service worker.
 */
import { downloadBytes, forgetStored, loadFile, readList } from '@gladoffice/heavy-files'
import {
  hasNative,
  openOrt,
  readOrt,
  runtimeBytes,
  withBackend,
  type Backend,
} from '@gladoffice/heavy-files/ort'
import type { OpenedSpeech } from './engine'
import { G2P_FILES, loadG2P } from './g2p/load'
import { MODEL_FILE, ortModel, voiceFile } from './model'
import { SPEECH_CACHE } from './cache'
import { speechHandler, type OpenSpeech, type TtsRequest } from './protocol'
import { readVoice } from './synth'

let nativeFailed = false

const open: OpenSpeech = async ({ folder, ort }, progress, signal) => {
  const fetching = { signal }
  const [sizes, runtime] = await Promise.all([readList(folder, fetching), readOrt(ort, fetching)])
  const data = G2P_FILES
  const load = (name: string, onBytes: (count: number) => void) =>
    loadFile(folder, name, sizes, onBytes, fetching)
  // a failed native open is followed by a WebAssembly one, which counts its bytes again:
  // the bar holds its place until that open passes it
  let shown = 0
  const openOn = async (backend: Backend) => {
    const total = downloadBytes(sizes, [MODEL_FILE, ...data]) + runtimeBytes(runtime, backend)
    let loaded = 0
    const onBytes = (count: number) => {
      shown = Math.max(shown, (loaded += count))
      progress(shown, Math.max(total, shown))
    }
    const [model, onnx, files] = await Promise.all([
      load(MODEL_FILE, onBytes),
      openOrt(runtime, backend, onBytes, fetching),
      Promise.all(data.map(async (name) => [name, await load(name, onBytes)] as const)),
    ])
    const session = await onnx.InferenceSession.create(model, {
      executionProviders: [backend],
      graphOptimizationLevel: 'all',
    })
    if (backend === 'native') {
      // a native run that fails sends this worker's next open to WebAssembly
      const run = session.run.bind(session)
      session.run = ((...args: Parameters<typeof run>) =>
        run(...args).catch((error: unknown) => {
          nativeFailed = true
          throw error
        })) as typeof session.run
    }
    return { model: ortModel(onnx, session), byName: new Map(files) }
  }
  // the proof of concept found WebGPU no faster for this model, so it is never tried
  const { model, byName } = await withBackend(
    openOn,
    async () => false,
    async () => !nativeFailed && (await hasNative()),
  )
  const voices = new Map<string, Promise<Float32Array>>()
  const speech: OpenedSpeech = {
    model,
    g2p: await loadG2P(async (name) => {
      const bytes = byName.get(name)
      if (!bytes) throw new Error(`The speech files have no ${name}`)
      return bytes
    }),
    voice(id) {
      let voice = voices.get(id)
      if (!voice) {
        voice = loadFile(folder, voiceFile(id), sizes, () => {}).then(readVoice)
        voice.catch(() => voices.delete(id))
        voices.set(id, voice)
      }
      return voice
    },
  }
  return speech
}

const handle = speechHandler(
  open,
  (reply, transfer) => self.postMessage(reply, { transfer }),
  (folder) => forgetStored(SPEECH_CACHE, folder),
)
self.onmessage = (event: MessageEvent<TtsRequest>) => {
  if (['speak', 'cancel', 'prepare'].includes(event.data?.type)) void handle(event.data)
}
