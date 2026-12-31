// SPDX-License-Identifier: Apache-2.0
// The ONNX graphs as models (docs/spec/stt.md, 3), for any onnxruntime build: Whisper's
// encoder and decoder as tools/stt/model/export.py writes them, and Silero VAD. The names
// are the exports'. Tensors stay the runtime's own between runs, never copied.
import type * as Ort from 'onnxruntime-web'
import { LARGE_MODEL, type SttModel } from './api'

/** the model folder's files (gzipped, `<name>.gz`, on disk); `<model>/` holds a Whisper model's graphs */
export const VOCAB_FILE = 'vocab.tiktoken'
export const VAD_FILE = 'vad.onnx'
export const modelFiles = (model: string) =>
  ['encoder.onnx', 'decoder.onnx', 'config.json'].map((name) => `${model}/${name}`)
/** every file transcribing with a model reads */
export const neededFiles = (model: string) => [VOCAB_FILE, VAD_FILE, ...modelFiles(model)]

/**
 * A model's file in the build's list of models downloaded on their own; its content is gzipped. The
 * larger model brings its own copies of the shared files, so that removing it leaves the others whole.
 */
export const listedName = (model: SttModel, name: string) =>
  model === LARGE_MODEL ? `larger/${model}/${name.split('/').at(-1)}.gzip` : `stt/${name}`

/** `<model>/config.json` */
export interface WhisperConfig {
  n_mels: number
  n_vocab: number
  n_text_ctx: number
  n_text_layer: number
  n_text_state: number
  alignment_heads: number
}

/** a window's encoding, the decoder's attention cache: opaque, owned by the runtime */
export type Encoded = unknown
export type Cache = unknown

export interface DecoderStep {
  /** the last token's logits, [n_vocab] */
  logits: Float32Array
  cache: Cache
}

/**
 * One window at a time: `encoded` is the last window's. A cache is good until another run gives
 * one as far into a sequence: a fresh sequence's, its second run's, or a later one's, so the
 * second run's can start several samplings one after another (native.ts keeps no more).
 */
export interface WhisperModel {
  config: WhisperConfig
  encode(mel: Float32Array): Promise<Encoded>
  /** `cache` null: a fresh sequence */
  decode(tokens: readonly number[], cache: Cache | null, encoded: Encoded): Promise<DecoderStep>
  /** the alignment heads' attention logits over a whole sequence, [heads, tokens, 1500] */
  align(tokens: readonly number[], encoded: Encoded): Promise<Float32Array>
}

/** Silero's speech probability of each 512-sample frame (with 64 samples of context) */
export interface VadModel {
  run(frame: Float32Array, state: Float32Array): Promise<{ p: number; state: Float32Array }>
}

type OrtModule = Pick<typeof Ort, 'Tensor'>
type Tensor = Ort.Tensor

export function ortWhisper(
  ort: OrtModule,
  encoder: Ort.InferenceSession,
  decoder: Ort.InferenceSession,
  config: WhisperConfig,
): WhisperModel {
  const empty = () =>
    new ort.Tensor('float32', new Float32Array(0), [config.n_text_layer, 1, 0, config.n_text_state])
  const run = (tokens: readonly number[], cache: Cache | null, encoded: Encoded) => {
    const cross = encoded as { k: Tensor; v: Tensor }
    const past = (cache as { k: Tensor; v: Tensor } | null) ?? { k: empty(), v: empty() }
    return decoder.run({
      tokens: new ort.Tensor('int64', BigInt64Array.from(tokens, BigInt), [1, tokens.length]),
      self_k: past.k,
      self_v: past.v,
      cross_k: cross.k,
      cross_v: cross.v,
    })
  }
  return {
    config,
    async encode(mel) {
      const out = await encoder.run({
        mel: new ort.Tensor('float32', mel, [1, config.n_mels, mel.length / config.n_mels]),
      })
      return { k: out.cross_k!, v: out.cross_v! }
    },
    async decode(tokens, cache, encoded) {
      const out = await run(tokens, cache, encoded)
      return {
        logits: out.logits!.data as Float32Array,
        cache: { k: out.new_self_k!, v: out.new_self_v! },
      }
    },
    async align(tokens, encoded) {
      return (await run(tokens, null, encoded)).alignment!.data as Float32Array
    },
  }
}

export function ortVad(ort: OrtModule, session: Ort.InferenceSession): VadModel {
  const sr = new ort.Tensor('int64', new BigInt64Array([16000n]), [])
  return {
    async run(frame, state) {
      const out = await session.run({
        input: new ort.Tensor('float32', frame, [1, frame.length]),
        state: new ort.Tensor('float32', state, [2, 1, 128]),
        sr,
      })
      return { p: (out.output!.data as Float32Array)[0]!, state: out.stateN!.data as Float32Array }
    },
  }
}
