// SPDX-License-Identifier: Apache-2.0
/**
 * Speech from phoneme words (docs/spec/tts.md, 2), on any runtime: the model is a function
 * `run(ids, style, speed)`, so the same code drives onnxruntime-web in a worker and in Node.
 * Chunk after chunk is read and yielded as soon as it is ready (streaming); an aborted
 * signal stops at once. Each chunk is levelled on its own: silence at either end longer than
 * 150 ms is trimmed, then it is peak-normalised to −1 dBFS; its word times move with the trim.
 */
import { writeWav } from '@gladoffice/audio-core/wav'
import { chunkWords } from './chunk'
import type { PhonemeWord } from './g2p/types'
import type { SpeechChunk, SpeechResult } from './api'
import { SAMPLE_RATE, wordTimes } from './timing'
import { tokenizeWords } from './tokenize'

/** an opened model */
export interface SpeechModel {
  /** padded token ids, the voice's style row, the speed: audio at 24 kHz and frames per token */
  run(
    ids: readonly number[],
    style: Float32Array,
    speed: number,
  ): Promise<{ audio: Float32Array; durations: ArrayLike<number | bigint> }>
}

/** the size of a voice's style vector */
export const STYLE_SIZE = 256

/** a voice file: little-endian float32 rows of 256, one per input length (510 rows) */
export function readVoice(bytes: Uint8Array): Float32Array {
  if (!bytes.length || bytes.length % (STYLE_SIZE * 4)) throw new Error('This is not a voice file.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return Float32Array.from({ length: bytes.length / 4 }, (_, i) => view.getFloat32(i * 4, true))
}

/** the voice's style for an input of `tokens` tokens (pads not counted) */
export function styleFor(voice: Float32Array, tokens: number): Float32Array {
  const row = Math.min(tokens, voice.length / STYLE_SIZE - 1)
  return voice.subarray(row * STYLE_SIZE, (row + 1) * STYLE_SIZE)
}

/** silence kept at either end, samples (150 ms) */
const KEEP = Math.round(0.15 * SAMPLE_RATE)
/** −1 dBFS */
const PEAK = 10 ** (-1 / 20)
/** what counts as sound: 40 dB below the chunk's peak */
const QUIET = 0.01

/** a chunk with long silence trimmed and its peak at −1 dBFS; `trimmed` samples cut at the start */
export function level(audio: Float32Array): { audio: Float32Array; trimmed: number } {
  let peak = 0
  for (const s of audio) peak = Math.max(peak, Math.abs(s))
  if (!peak) return { audio: new Float32Array(0), trimmed: audio.length }
  let first = 0
  while (Math.abs(audio[first]!) < peak * QUIET) first++
  let last = audio.length - 1
  while (Math.abs(audio[last]!) < peak * QUIET) last--
  const trimmed = Math.max(0, first - KEEP)
  const out = audio.slice(trimmed, Math.min(audio.length, last + 1 + KEEP))
  const gain = PEAK / peak
  for (let i = 0; i < out.length; i++) out[i]! *= gain
  return { audio: out, trimmed }
}

export interface SynthOptions {
  /** 0.5 to 2, absent 1 */
  speed?: number
  signal?: AbortSignal
}

/** `work`, or the signal's reason as soon as it aborts */
function unlessAborted<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work
  signal.throwIfAborted()
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

/** the words read chunk after chunk, each yielded as soon as it is ready */
export async function* synthesize(
  model: SpeechModel,
  words: readonly PhonemeWord[],
  voice: Float32Array,
  { speed = 1, signal }: SynthOptions = {},
): AsyncGenerator<SpeechChunk> {
  let start = 0
  for (const chunk of chunkWords(words)) {
    const { ids, spans } = tokenizeWords(chunk)
    const style = styleFor(voice, ids.length - 2)
    const { audio, durations } = await unlessAborted(model.run(ids, style, speed), signal)
    const kept = level(audio)
    const times = wordTimes(spans, durations, {
      trimmed: kept.trimmed,
      length: kept.audio.length,
      offset: start,
    })
    yield { audio: kept.audio, sampleRate: SAMPLE_RATE, words: times, start }
    start += kept.audio.length / SAMPLE_RATE
  }
}

/** the whole result: the chunks joined, and every word's time */
export async function synthesizeAll(
  model: SpeechModel,
  words: readonly PhonemeWord[],
  voice: Float32Array,
  options?: SynthOptions,
): Promise<SpeechResult> {
  return collect(synthesize(model, words, voice, options))
}

/** a stream of chunks as one result */
export async function collect(stream: AsyncIterable<SpeechChunk>): Promise<SpeechResult> {
  const chunks: SpeechChunk[] = []
  for await (const chunk of stream) chunks.push(chunk)
  return joinChunks(chunks)
}

/** chunks as one result */
export function joinChunks(chunks: readonly SpeechChunk[]): SpeechResult {
  const audio = new Float32Array(chunks.reduce((n, c) => n + c.audio.length, 0))
  let at = 0
  for (const c of chunks) {
    audio.set(c.audio, at)
    at += c.audio.length
  }
  return {
    audio,
    sampleRate: SAMPLE_RATE,
    duration: audio.length / SAMPLE_RATE,
    words: chunks.flatMap((c) => c.words),
  }
}

/** the result as a 16-bit mono WAV file at 24 kHz */
export const speechWav = (audio: Float32Array): Uint8Array => writeWav([audio], SAMPLE_RATE, 16)
