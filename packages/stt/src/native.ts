// SPDX-License-Identifier: Apache-2.0
// Whisper on the desktop app's native ONNX Runtime (docs/spec/stt.md, 6). Each token's run
// reads the window's cross-attention (37 MB in base, 110 MB in small) and the growing
// self-attention cache: they stay with the native sessions, and only tokens, logits and the
// alignment cross to the app.
import type { nativeOrt } from '@gladoffice/heavy-files/ort'
import type { WhisperConfig, WhisperModel } from './model'

export type NativeOrt = ReturnType<typeof nativeOrt>
type NativeSession = Awaited<ReturnType<NativeOrt['InferenceSession']['create']>>

/**
 * The names a cache is kept under, by the runs behind it: a fresh sequence, its second run (what
 * every temperature starts from) and the sampled tokens, whose cache each run replaces. So a
 * recording of any length keeps three, and nothing has to be released.
 */
const CACHES = ['fresh', 'start', 'sampled'] as const

export function nativeWhisper(
  { Tensor }: Pick<NativeOrt, 'Tensor'>,
  encoder: NativeSession,
  decoder: NativeSession,
  config: WhisperConfig,
): WhisperModel {
  const { n_mels, n_text_layer, n_text_state } = config
  const empty = new Tensor('float32', new Float32Array(0), [n_text_layer, 1, 0, n_text_state])
  const cross = () => ({ cross_k: encoder.kept('k'), cross_v: encoder.kept('v') })
  const input = (tokens: readonly number[]) =>
    new Tensor('int64', BigInt64Array.from(tokens, BigInt), [1, tokens.length])
  return {
    config,
    async encode(mel) {
      await encoder.run(
        { mel: new Tensor('float32', mel, [1, n_mels, mel.length / n_mels]) },
        { keep: { cross_k: 'k', cross_v: 'v' }, outputs: [] },
      )
      return null
    },
    async decode(tokens, cache) {
      const past = cache as (typeof CACHES)[number] | null
      const next = past === null ? 'fresh' : past === 'fresh' ? 'start' : 'sampled'
      const out = await decoder.run(
        {
          tokens: input(tokens),
          self_k: past ? decoder.kept(`${past}_k`) : empty,
          self_v: past ? decoder.kept(`${past}_v`) : empty,
          ...cross(),
        },
        { keep: { new_self_k: `${next}_k`, new_self_v: `${next}_v` }, outputs: ['logits'] },
      )
      return { logits: out.logits!.data as Float32Array, cache: next }
    },
    async align(tokens) {
      const out = await decoder.run(
        { tokens: input(tokens), self_k: empty, self_v: empty, ...cross() },
        { outputs: ['alignment'] },
      )
      return out.alignment!.data as Float32Array
    },
  }
}
