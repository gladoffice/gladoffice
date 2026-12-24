// SPDX-License-Identifier: Apache-2.0
// The sound a video's speech is transcribed from (docs/spec/stt.md, 4): the Voice lane and
// the video clips' own sound, mixed as the export mixes them; the whole sound when the video
// has neither. Music and effect sounds stay out when there is speech to hear, since Whisper
// reads them as words. The host decodes (the browser in the app, the CLI's decoder in Node).
import { resample } from '@gladoffice/audio-core'
import { yieldToMain } from '@gladoffice/platform/yield-to-main'
import type { ArtboardDocument } from '../../types'
import { framesIn, mixWindow, RATE, sourceKey } from './audio-mix'
import { planAudio, type PlannedSound } from './audio-plan'
import { readSources, type Decoded } from './audio-read'
import { planVideo } from './plan'

/** ms a page without its own length plays, as the HyperFrames export plays it */
const PER_PAGE = 5000
/** Whisper's rate */
export const SPEECH_RATE = 16_000
/**
 * Mixed a block at a time straight into the 16 kHz result: an hour at 48 kHz stereo would
 * hold gigabytes on the page at once. 30 s at 48 kHz is a whole number of 16 kHz samples.
 */
const BLOCK = 30 * RATE
/** frames mixed past each block's edges, then dropped: the resampler's taps (32 × 3) read them */
const MARGIN = 96

const planned = (doc: ArtboardDocument) => {
  const plan = planVideo(doc, { pages: doc.pages.map((_, i) => i), perPage: PER_PAGE })
  const all = planAudio(doc, plan)
  return { all, duration: plan.duration }
}
const isVoice = (s: PlannedSound) => s.lane === 'voice'
const isSpeech = (s: PlannedSound) => isVoice(s) || s.role === 'media'

/** the sounds a transcript is made from */
export interface SpeechPlan {
  sounds: PlannedSound[]
  /** the video's length, ms */
  duration: number
  /** where one clip plays, ms: its transcript replaces only the captions there */
  within?: { start: number; end: number }
}

/**
 * `from`: `voice` (the Voice lane), or the id of one audio clip or media element; absent: all
 * speech. Null when that makes no sound.
 */
export function speechPlan(doc: ArtboardDocument, from?: string): SpeechPlan | null {
  const { all, duration } = planned(doc)
  if (from !== undefined && from !== 'voice') {
    const sounds = all.filter((s) => s.id === from)
    if (!sounds.length) return null
    const start = Math.min(...sounds.map((s) => s.start))
    const end = Math.max(...sounds.map((s) => s.start + (s.duration ?? 0)))
    return { sounds, duration, within: { start, end } }
  }
  const speech = all.filter(from === 'voice' ? isVoice : isSpeech)
  const sounds = speech.length || from ? speech : all
  return sounds.length ? { sounds, duration } : null
}

/** what `speechPlan` can be asked for: whether `voice` is less than all, and each clip */
export function speechChoices(doc: ArtboardDocument): {
  voice: boolean
  clips: { id: string; name: string }[]
} {
  const speech = planned(doc).all.filter(isSpeech)
  const clips = new Map(speech.map((s) => [s.id!, { id: s.id!, name: s.name }]))
  return {
    voice: speech.some(isVoice) && !speech.every(isVoice),
    clips: clips.size > 1 ? [...clips.values()] : [],
  }
}

/** whether both plans sound the same at the same times */
export function sameSpeech(a: SpeechPlan | null, b: SpeechPlan | null): boolean {
  if (!a || !b) return a === b
  // the sources, megabytes each, are compared on their own
  const times = ({ duration, sounds }: SpeechPlan) =>
    JSON.stringify([duration, sounds.map((s) => ({ ...s, src: '', name: '' }))])
  return times(a) === times(b) && a.sounds.every((s, i) => s.src === b.sounds[i]!.src)
}

/** the speech, mono at 16 kHz; null when none of its sounds can be read */
export async function speechSound(
  { sounds, duration }: SpeechPlan,
  decode: (src: string) => Promise<Decoded>,
  signal?: AbortSignal,
): Promise<Float32Array | null> {
  signal?.throwIfAborted()
  const { renderSfx } = await import('@gladoffice/music-core/sfx')
  const { sources } = await readSources(sounds, {
    decode,
    sfx: (id, rate) => renderSfx(id, rate),
    synth: async (s, rate) =>
      (await import('@gladoffice/audio-core/sound-clip')).renderSynthClip(s, rate),
  })
  const playing = sounds.filter((s) => sources.has(sourceKey(s)))
  if (!playing.length) return null
  const total = framesIn(duration)
  const out = new Float32Array(Math.round((total * SPEECH_RATE) / RATE))
  for (let from = 0; from < total; from += BLOCK) {
    signal?.throwIfAborted()
    const length = Math.min(BLOCK, total - from)
    const before = Math.min(MARGIN, from)
    const span = length + before + Math.min(MARGIN, total - from - length)
    const [left, right] = mixWindow(playing, sources, from - before, span, total)
    for (let i = 0; i < span; i++) left[i] = (left[i]! + right[i]!) / 2
    const at = (n: number) => Math.round((n * SPEECH_RATE) / RATE)
    const mono = resample([left], RATE, SPEECH_RATE)[0]!
    out.set(mono.subarray(at(before), at(before) + at(length)), at(from))
    // the page stays responsive, and Cancel is heard between blocks
    await yieldToMain()
  }
  signal?.throwIfAborted()
  return out
}
