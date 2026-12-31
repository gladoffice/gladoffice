// SPDX-License-Identifier: Apache-2.0
/**
 * The public API of offline speech (docs/spec/tts.md, 11. Public API), fixed by the lead
 * on 2026-11-18 so that the runtime, the editors and the agent op are built in parallel.
 * Change it only through the lead. Times here are seconds on the speech's own clock.
 */

export type TtsLang = 'zh' | 'en'

/** one of the shipped voices (docs/spec/tts.md, 1) */
export interface TtsVoice {
  /** the model's voice name, e.g. `zf_001` */
  id: string
  /** absent: it speaks both languages */
  lang?: TtsLang
  gender: 'female' | 'male'
}

/** a spoken word: its text as the user wrote it and its time, seconds */
export interface WordTime {
  t0: number
  t1: number
  text: string
}

export interface SpeakRequest {
  text: string
  /** a `TtsVoice.id`; absent: the first voice of the language */
  voice?: string
  /** 0.5 to 2, absent 1 */
  speed?: number
  /** absent: decided from the text (any Han character: zh) */
  lang?: TtsLang
}

/** one generated chunk (a sentence or a few), streamed as soon as it is ready */
export interface SpeechChunk {
  /** mono float PCM at `sampleRate` */
  audio: Float32Array
  sampleRate: number
  /** where this chunk starts in the whole result, seconds */
  start: number
  /** its words, on the whole result's clock */
  words: WordTime[]
}

/** the whole speech: trimmed chunks joined and loudness-normalised as one line */
export interface SpeechResult {
  audio: Float32Array
  sampleRate: number
  /** seconds */
  duration: number
  words: WordTime[]
  /** the audio as a 16-bit mono WAV file, written where the model runs (off the main thread) */
  wav: Uint8Array
}

/** the first-use download of the model, voices and data */
export interface DownloadProgress {
  loaded: number
  total: number
}

export interface SpeakOptions {
  signal?: AbortSignal
  /** download progress while the files are fetched (first use only) */
  onDownload?: (progress: DownloadProgress) => void
  /** `speakAll`: another chunk was made */
  onSpoken?: () => void
}

/**
 * Whether speech can run: `missing` (this build ships no speech files), `download` (it
 * must download `bytes` first), `ready` (stored, works offline).
 */
export type SpeechAvailability =
  { state: 'missing' } | { state: 'download'; bytes: number } | { state: 'ready'; bytes: number }

/** what the browser client (`@gladoffice/tts/client`) and the Node entry (`@gladoffice/tts/node`) offer */
export interface SpeechEngine {
  voices: readonly TtsVoice[]
  /** `missing` only for a build without speech files; a list that cannot be fetched rejects */
  availability(): Promise<SpeechAvailability>
  /** streams chunk after chunk; aborting the signal stops at once and rejects with an AbortError */
  speak(request: SpeakRequest, options?: SpeakOptions): AsyncIterable<SpeechChunk>
  /** the whole result (also downloads first when needed) */
  speakAll(request: SpeakRequest, options?: SpeakOptions): Promise<SpeechResult>
  /** in the browser: loads the robot voice's code and data, so that it speaks offline */
  prepareRobot?(): void
  /** the stored files' size and their removal (About › offline files) */
  storedBytes(): Promise<number>
  removeStored(): Promise<void>
}
