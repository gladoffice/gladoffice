// SPDX-License-Identifier: Apache-2.0
// The sound a video's speech is transcribed from (docs/spec/stt.md, 4): the Voice lane and
// the video clips' own sound, mixed as the export mixes them; the whole sound when the video
// has neither. Music and effect sounds stay out when there is speech to hear, since Whisper
// reads them as words. The host decodes (the browser in the app, the CLI's decoder in Node).
import { resample } from '@gladoffice/audio-core'
import { yieldToMain } from '@gladoffice/platform/yield-to-main'
import type { ArtboardDocument } from '../../types'
import { framesIn, mixWindow, RATE, sourceKey } from './audio-mix'
import { planAudio } from './audio-plan'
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

/** the speech, mono at 16 kHz; null when the video makes no sound */
export async function speechSound(
  doc: ArtboardDocument,
  decode: (src: string) => Promise<Decoded>,
  signal?: AbortSignal,
): Promise<Float32Array | null> {
  signal?.throwIfAborted()
  const plan = planVideo(doc, { pages: doc.pages.map((_, i) => i), perPage: PER_PAGE })
  const all = planAudio(doc, plan)
  const speech = all.filter((s) => s.lane === 'voice' || s.role === 'media')
  const sounds = speech.length ? speech : all
  if (!sounds.length) return null
  const { renderSfx } = await import('@gladoffice/music-core/sfx')
  const { sources } = await readSources(sounds, {
    decode,
    sfx: (id, rate) => renderSfx(id, rate),
    synth: async (s, rate) =>
      (await import('@gladoffice/audio-core/sound-clip')).renderSynthClip(s, rate),
  })
  const playing = sounds.filter((s) => sources.has(sourceKey(s)))
  if (!playing.length) return null
  const total = framesIn(plan.duration)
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
