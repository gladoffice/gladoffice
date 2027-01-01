// SPDX-License-Identifier: Apache-2.0
// The sound a video's speech is transcribed from (docs/spec/stt.md, 4): the Voice lane and
// the video clips' own sound, mixed as the export mixes them; the whole sound when the video
// has neither. Music and effect sounds stay out when there is speech to hear, since Whisper
// reads them as words. The host decodes (the browser in the app, the CLI's decoder in Node).
import { yieldToMain } from '@gladoffice/platform/yield-to-main'
import { MAX_SOUND, SpeechTooLong, toSpeechRate } from '@gladoffice/stt'
import type { ArtboardDocument } from '../../types'
import { mixWindow, RATE, sourceKey } from './audio-mix'
import { planAudio, type PlannedSound } from './audio-plan'
import { readSources, type Decoded } from './audio-read'
import { planVideo } from './plan'

/** ms a page without its own length plays, as the HyperFrames export plays it */
const PER_PAGE = 5000
/** Whisper's rate */
export const SPEECH_RATE = 16_000
/** frames mixed at a time */
const BLOCK = 30 * SPEECH_RATE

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

/** a sound's times on `mixWindow`'s clock of 48 kHz frames, so that it counts 16 kHz ones */
function atSpeechRate(s: PlannedSound): PlannedSound {
  const by = SPEECH_RATE / RATE
  return {
    ...s,
    start: s.start * by,
    offset: s.offset * by,
    fadeIn: s.fadeIn * by,
    fadeOut: s.fadeOut * by,
    before: (s.before ?? 0) * by,
    after: (s.after ?? 0) * by,
    ...(s.duration !== undefined ? { duration: s.duration * by } : {}),
    ...(s.duck ? { duck: s.duck.map(([t, gain]) => [t * by, gain] as [number, number]) } : {}),
  }
}

/**
 * the speech, mono at 16 kHz; null when none of its sounds can be read. A file is decoded
 * whole, so files longer than an hour together are refused (`SpeechTooLong`) before the first;
 * one whose container does not say its length (FLAC), once it is decoded.
 */
export async function speechSound(
  { sounds, duration }: SpeechPlan,
  decode: (src: string) => Promise<Decoded>,
  signal?: AbortSignal,
): Promise<Float32Array | null> {
  signal?.throwIfAborted()
  const { probeMedia, probeSoundStart } = await import('../../media/probe')
  let length = 0
  for (const src of new Set(sounds.map((s) => s.src)))
    if (/^(data|blob):/.test(src)) length += (await probeMedia(src))?.duration ?? 0
  signal?.throwIfAborted()
  if (length > MAX_SOUND) throw new SpeechTooLong()
  let refused: SpeechTooLong | undefined
  /** ms of each file: one played at two speeds is decoded for each */
  const decoded = new Map<string, number>()
  const { sfxSamples } = await import('@gladoffice/music-core/sfx')
  const { sources } = await readSources(sounds, {
    rate: SPEECH_RATE,
    async decode(src) {
      signal?.throwIfAborted()
      try {
        const { channels, sampleRate } = await decode(src)
        const mono = toSpeechRate(channels, sampleRate)
        decoded.set(src, (mono.length * 1000) / SPEECH_RATE)
        // a decoder may add padding to the length the header gave
        if ([...decoded.values()].reduce((a, b) => a + b) > MAX_SOUND + 1000)
          throw new SpeechTooLong()
        return { channels: [mono], sampleRate: SPEECH_RATE }
      } catch (error) {
        if (error instanceof SpeechTooLong) refused = error
        throw error
      }
    },
    // the cues stand where the video plays the words
    soundStart: probeSoundStart,
    sfx: sfxSamples,
    synth: async (s, rate) =>
      (await import('@gladoffice/audio-core/sound-clip')).renderSynthClip(s, rate),
  })
  // readSources leaves out a sound whose decoding threw, for these two reasons too
  signal?.throwIfAborted()
  if (refused) throw refused
  const playing = sounds.filter((s) => sources.has(sourceKey(s))).map(atSpeechRate)
  if (!playing.length) return null
  const out = new Float32Array(Math.round((duration * SPEECH_RATE) / 1000))
  for (let from = 0; from < out.length; from += BLOCK) {
    signal?.throwIfAborted()
    const [left, right] = mixWindow(
      playing,
      sources,
      from,
      Math.min(BLOCK, out.length - from),
      out.length,
    )
    for (let i = 0; i < left.length; i++) out[from + i] = (left[i]! + right[i]!) / 2
    // the page stays responsive, and Cancel is heard between blocks
    await yieldToMain()
  }
  signal?.throwIfAborted()
  return out
}
