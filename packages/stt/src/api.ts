// SPDX-License-Identifier: Apache-2.0
// The public types of speech to text (docs/spec/stt.md, 2). Times are ms on the audio's clock.

/** the models a build may carry, smallest first (docs/spec/stt.md, 1) */
export const STT_MODELS = ['base', 'small'] as const
/** the desktop app's larger model, Whisper large-v3-turbo; `missing` elsewhere (docs/spec/stt.md, 11) */
export const LARGE_MODEL = 'turbo'
export type SttModel = (typeof STT_MODELS)[number] | typeof LARGE_MODEL

/** a recognised word; `p` is the model's mean token probability, 0 to 1 */
export interface SttWord {
  t0: number
  t1: number
  text: string
  p: number
}

export interface SttSegment {
  start: number
  end: number
  text: string
  words: SttWord[]
}

export interface Transcript {
  /** Whisper's language code, e.g. `en`, `zh` */
  language: string
  /** the audio's length */
  duration: number
  segments: SttSegment[]
  /** the smaller model that did the work, when the larger one asked for could not */
  instead?: SttModel
}

/** the longest sound a host decodes for one transcript, ms (docs/spec/stt.md, 4) */
export const MAX_SOUND = 3_600_000

/** a sound, or a video's sounds together, longer than `MAX_SOUND` */
export class SpeechTooLong extends RangeError {
  constructor() {
    super('the sound to transcribe is longer than an hour')
  }
}

export interface TranscribeRequest {
  /** mono samples at 16 kHz (`toSpeechRate`); the browser client takes their buffer over */
  audio: Float32Array
  /** a Whisper language code; absent: detected */
  language?: string
  /** absent: `base` */
  model?: SttModel
  /** Chinese results in traditional characters (the UI is zh-TW); else simplified */
  traditional?: boolean
}

/** the first-use download, then the work done (0 to 1) */
export type SttProgress =
  { stage: 'download'; loaded: number; total: number } | { stage: 'transcribe'; done: number }

export interface TranscribeOptions {
  signal?: AbortSignal
  onProgress?: (progress: SttProgress) => void
}

/**
 * `missing` (this build or install has no such model), `download` (`bytes` still to download
 * first), `ready` (stored, works offline; `unfit`: not with the memory that is free now)
 */
export type SttAvailability =
  | { state: 'missing' }
  | { state: 'download'; bytes: number }
  | { state: 'ready'; bytes: number; unfit?: true }

/** what the browser client (`./client`) and the Node entry (`./node`) offer */
export interface Transcriber {
  availability(model?: SttModel): Promise<SttAvailability>
  transcribe(request: TranscribeRequest, options?: TranscribeOptions): Promise<Transcript>
}
