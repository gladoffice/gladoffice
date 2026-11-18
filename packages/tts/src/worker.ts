// SPDX-License-Identifier: Apache-2.0
/**
 * The speech worker (docs/spec/tts.md, 2 and 6): Kokoro v1.1-zh (q8) in onnxruntime-web's
 * WebAssembly build (the proof of concept found WebGPU no faster for this model), with the
 * model, voices and G2P data from the build's speech folder (`tts/<hash>/`, gzipped pieces)
 * and the runtime from the one runtime folder (`ort/<hash>/`). Everything is downloaded once,
 * counted for the progress bar, and kept by the service worker.
 */
import { downloadBytes, forgetStored, loadFile, readList } from '@gladoffice/heavy-files'
import { openOrt, readOrt, runtimeBytes } from '@gladoffice/heavy-files/ort'
import type { OpenedSpeech } from './engine'
import { loadG2P } from './g2p/load'
import { MODEL_FILE, ortModel, voiceFile } from './model'
import { SPEECH_CACHE, speechHandler, type OpenSpeech, type TtsRequest } from './protocol'
import { readVoice } from './synth'

/** the files that are not the model or a voice: the G2P data, by their names */
const dataNames = (served: string[]) =>
  served
    .map((name) => name.replace(/\.gz$/, ''))
    .filter((name) => name !== MODEL_FILE && name !== 'files.json' && !name.startsWith('voices/'))

const open: OpenSpeech = async ({ folder, ort }, progress, signal) => {
  const fetching = { signal }
  const [sizes, runtime] = await Promise.all([readList(folder, fetching), readOrt(ort, fetching)])
  const data = dataNames(Object.keys(sizes))
  const total = downloadBytes(sizes, [MODEL_FILE, ...data]) + runtimeBytes(runtime, 'wasm')
  let loaded = 0
  const onBytes = (count: number) => progress((loaded += count), Math.max(total, loaded))
  const load = (name: string) => loadFile(folder, name, sizes, onBytes, fetching)
  const [model, onnx, files] = await Promise.all([
    load(MODEL_FILE),
    openOrt(runtime, 'wasm', onBytes, fetching),
    Promise.all(data.map(async (name) => [name, await load(name)] as const)),
  ])
  const byName = new Map(files)
  const session = await onnx.InferenceSession.create(model, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  })
  const voices = new Map<string, Promise<Float32Array>>()
  const speech: OpenedSpeech = {
    model: ortModel(onnx, session),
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
  if (event.data?.type === 'speak' || event.data?.type === 'cancel') void handle(event.data)
}
