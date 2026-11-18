// SPDX-License-Identifier: Apache-2.0
/**
 * Kokoro's ONNX graph as a `SpeechModel` (docs/spec/tts.md, 2), for any onnxruntime build
 * (onnxruntime-web in a worker, its WebAssembly build in Node). The names are the export's.
 */
import type * as Ort from 'onnxruntime-web'
import type { SpeechModel } from './synth'

/** the model file in the speech files' folder */
export const MODEL_FILE = 'model.onnx'
/** a voice's file there */
export const voiceFile = (id: string) => `voices/${id}.bin`

/** the graph's inputs and outputs */
export const MODEL_IO = {
  ids: 'input_ids',
  style: 'style',
  speed: 'speed',
  audio: 'waveform',
  /** int64 frames of 600 samples per input token, pads included */
  durations: 'duration',
} as const

type OrtModule = Pick<typeof Ort, 'Tensor'>

/** the opened session as a model */
export function ortModel(ort: OrtModule, session: Ort.InferenceSession): SpeechModel {
  return {
    async run(ids, style, speed) {
      const out = await session.run({
        [MODEL_IO.ids]: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
        [MODEL_IO.style]: new ort.Tensor('float32', Float32Array.from(style), [1, style.length]),
        [MODEL_IO.speed]: new ort.Tensor('float32', new Float32Array([speed]), [1]),
      })
      return {
        audio: out[MODEL_IO.audio]!.data as Float32Array,
        durations: out[MODEL_IO.durations]!.data as BigInt64Array,
      }
    },
  }
}
