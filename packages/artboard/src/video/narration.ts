// SPDX-License-Identifier: Apache-2.0
// Narration from text on a video's Voice lane (docs/spec/tts.md, 7): generated speech as one
// Voice clip at the playhead and its word-timed captions, replacing the captions that
// overlap the clip's span. Pure: the caller applies the result as one undo step.
import type { ArtboardDocument, AudioClip, CaptionCue } from '../types'
import { addClip, audioDataUrl, clipFromAudio, type ClipRefusal } from './clips'
import { replaceCues } from './captions'

/** a caption made from speech (`wordsToCues` of @gladoffice/platform/subtitles): ms on the video's clock */
export type NarrationCue = Omit<CaptionCue, 'id'>

/** what narration needs of the speech (`SpeechResult` of `@gladoffice/tts`) */
export interface NarrationSpeech {
  /** mono float PCM */
  audio: Float32Array
  sampleRate: number
  /** seconds */
  duration: number
  /** the audio as a WAV file, written by the speech engine (off the main thread) */
  wav: Uint8Array
}

export interface NarrationInput {
  speech: NarrationSpeech
  /** the playhead, ms on the video's clock */
  at: number
  /** the clip's name */
  name: string
  cues: readonly NarrationCue[]
}

/** the cues of `doc` that overlap `[at, at + ms)` */
export function overlappingCues(
  doc: Pick<ArtboardDocument, 'captions'>,
  at: number,
  ms: number,
): CaptionCue[] {
  return (doc.captions?.cues ?? []).filter((c) => c.start < at + ms && c.end > at)
}

/**
 * `doc` with the speech as a Voice clip at `at` (its WAV file as a data URL, as long as the
 * speech) and `cues` in place of the captions that overlap the clip; or why the clip
 * cannot be added (then nothing changes).
 */
export function addNarration<D extends ArtboardDocument>(
  doc: D,
  { speech, at, name, cues }: NarrationInput,
): { doc: D; clip: AudioClip } | { refusal: ClipRefusal } {
  const src = audioDataUrl(speech.wav, 'audio/wav')
  const made = clipFromAudio(doc, { lane: 'voice', name, src, seconds: speech.duration, at })
  if (!made.ok) return { refusal: made.reason }
  const clip = made.clip
  const withClip = addClip(doc, clip)
  const gone = new Set(overlappingCues(doc, clip.start, clip.duration).map((c) => c.id))
  const kept = (doc.captions?.cues ?? []).filter((c) => !gone.has(c.id))
  return { doc: replaceCues(withClip, [...kept, ...cues]), clip }
}
