// SPDX-License-Identifier: Apache-2.0
/**
 * The whole speech with its WAV file (docs/spec/tts.md, 11), made where the model runs: in the
 * speech worker in the browser, in Node for the CLI. The WAV writer (`@gladoffice/audio-core/wav`)
 * stays out of the page's chunks this way: the Audio editor opens with it, and a second
 * importer on the page would cut it into a request of its own.
 */
import { writeWav } from '@gladoffice/audio-core/wav'
import type { SpeechChunk, SpeechResult } from './api'
import type { PhonemeWord } from './g2p/types'
import { collect, synthesize, type SpeechModel, type SynthOptions } from './synth'

/** all chunks joined, with the 16-bit mono WAV file of the audio */
export async function speakWhole(stream: AsyncIterable<SpeechChunk>): Promise<SpeechResult> {
  const result = await collect(stream)
  return { ...result, wav: writeWav([result.audio], result.sampleRate, 16) }
}

/** the whole result of a phoneme list: the chunks joined, every word's time, the WAV file */
export async function synthesizeAll(
  model: SpeechModel,
  words: readonly PhonemeWord[],
  voice: Float32Array,
  options?: SynthOptions,
): Promise<SpeechResult> {
  return speakWhole(synthesize(model, words, voice, options))
}
