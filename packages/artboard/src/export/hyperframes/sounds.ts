// SPDX-License-Identifier: Apache-2.0
// Every sound of a HyperFrames composition on the video's clock (docs/spec/video.md, 4 and
// 5): a video's audio clips, each page's background music, effect and transition sounds,
// and the clips media elements play from their Play commands. Pure.
// The list is the video export's (export/video/audio-plan.ts), so both exports agree on
// what sounds when; a video element's own sound stays on its clip (write.ts).
import type { Timeline } from '../../animation/timeline'
import type { ArtboardDocument, AudioSynth, MediaElement } from '../../types'
import type { DuckPoints } from '../../video/duck'
import { renderSynthClip } from '@gladoffice/audio-core/sound-clip'
import { writeWav } from '@gladoffice/audio-core/wav'
import { sfxWav } from '@gladoffice/music-core/sfx'
import { isSfxId } from '@gladoffice/music-core/sfx-ids'
import { decodeDataUrl } from '../html/assets'
import { planAudio } from '../video/audio-plan'
import type { VideoPlan } from '../video/plan'

interface CompositionSound {
  /** a built-in sound's id, audio bytes as a data URL, or a synthesized clip's sound key */
  src: string
  /** a synthesized clip's sound (docs/spec/video.md, 1) */
  synth?: AudioSynth
  name: string
  /** ms on the video's clock */
  start: number
  /** ms; absent: the source's own length */
  duration?: number
  /** ms into the source */
  offset?: number
  volume?: number
  fadeIn?: number
  fadeOut?: number
  /** one part of a paused sound: ms of it played before and after (`PlannedSound`) */
  before?: number
  after?: number
  loop?: boolean
  /** a video's clip played faster or slower (docs/spec/video.md, 11) */
  rate?: number
  /** a music clip's gain under the voice: ms on the video's clock (video/duck.ts) */
  duck?: DuckPoints
  /** the editor lane it shows on (1 music, 2 effects, 3 voice) */
  track: number
}

const LANES = { music: 1, sfx: 2, voice: 3 } as const

/** each step's start, ms on the page's clock, as the player chains them */
export function stepStarts(timeline: Timeline, clicks: number[]) {
  const out: { id: string; effect: string; at: number }[] = []
  const group = (steps: Timeline['auto'], at: number) => {
    let start = at
    for (const s of steps) {
      start += s.delay
      out.push({ id: s.id, effect: String(s.effect), at: start })
    }
  }
  group(timeline.auto, 0)
  timeline.clicks.forEach((steps, k) => {
    if (clicks[k] !== undefined) group(steps, clicks[k]!)
  })
  return out
}

/**
 * When a media element plays on a page: from its first Play command (background music:
 * from the page's start, or its own time's start) to its first Pause or Stop after it, else
 * to `end`. Null: it never plays.
 */
export function mediaWindow(
  el: MediaElement,
  starts: ReturnType<typeof stepStarts>,
  end: number,
  time?: { start?: number; end?: number },
): { start: number; end: number } | null {
  const own = starts.filter((s) => s.id === el.id)
  const play = el.music ? (time?.start ?? 0) : own.find((s) => s.effect === 'play')?.at
  if (play === undefined) return null
  const stop = own.find((s) => (s.effect === 'pause' || s.effect === 'stop') && s.at > play)?.at
  const until = Math.min(stop ?? Infinity, time?.end ?? Infinity, end)
  return until > play ? { start: play, end: until } : null
}

/** the composition's sounds, in time order */
export function compositionSounds(doc: ArtboardDocument, plan: VideoPlan): CompositionSound[] {
  const out: CompositionSound[] = []
  for (const s of planAudio(doc, plan)) {
    // a video element plays its own sound on its clip (write.ts)
    if (s.quiet) continue
    if (s.start >= plan.duration) continue
    const track = s.role === 'track' ? (LANES[s.lane ?? 'music'] ?? 1) : s.role === 'music' ? 1 : 2
    out.push({
      src: s.src,
      ...(s.synth ? { synth: s.synth } : {}),
      name: s.name,
      start: s.start,
      ...(s.duration !== undefined
        ? { duration: Math.min(s.duration, Math.max(0, plan.duration - s.start)) }
        : {}),
      ...(s.offset ? { offset: s.offset } : {}),
      ...(s.volume !== 1 ? { volume: s.volume } : {}),
      ...(s.fadeIn ? { fadeIn: s.fadeIn } : {}),
      ...(s.fadeOut ? { fadeOut: s.fadeOut } : {}),
      ...(s.before ? { before: s.before } : {}),
      ...(s.after ? { after: s.after } : {}),
      ...(s.loop ? { loop: true } : {}),
      ...(s.rate && s.rate !== 1 ? { rate: s.rate } : {}),
      ...(s.duck ? { duck: s.duck } : {}),
      track,
    })
  }
  return out.sort((a, b) => a.start - b.start)
}

/** the rate a synthesized clip's WAV is written at */
const SYNTH_RATE = 48_000

/**
 * The file each sound source is stored in (`media/…`), each source once: a built-in sound
 * as its WAV, a synthesized clip's sound (`synth`, by its key) as `media/synth-n.wav`, a
 * carried file as its path (`fileFor`), audio bytes as `media/sound-n.ext`; null for a
 * source that is none of these. Adds the files to `media`.
 */
export function soundFiles(
  media: Map<string, Uint8Array>,
  fileFor: (url: string) => string,
): (src: string, synth?: AudioSynth) => string | null {
  const bySrc = new Map<string, string>()
  let synths = 0
  return (src, synth) => {
    let path = bySrc.get(src)
    if (path) return path
    if (synth) {
      path = `media/synth-${++synths}.wav`
      media.set(path, writeWav(renderSynthClip(synth, SYNTH_RATE), SYNTH_RATE))
    } else if (isSfxId(src)) {
      path = `media/${src}.wav`
      media.set(path, sfxWav(src))
    } else {
      const fromAsset = fileFor(src)
      if (fromAsset !== src) path = fromAsset
      else {
        const data = decodeDataUrl(src)
        if (!data || !data.mime.startsWith('audio/')) return null
        const ext =
          /^audio\/(?:x-)?([a-z0-9]+)/i.exec(data.mime)?.[1]?.replace('mpeg', 'mp3') ?? 'bin'
        path = `media/sound-${bySrc.size + 1}.${ext}`
        media.set(path, data.bytes)
      }
    }
    bySrc.set(src, path)
    return path
  }
}
