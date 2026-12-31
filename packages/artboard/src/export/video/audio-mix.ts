// SPDX-License-Identifier: Apache-2.0
// The sound of a video export, mixed (docs/spec/video.md, 4. Sound in the preview and in
// the export): each planned sound's source, read once at 48 kHz (`audio-read.ts`), placed
// at its time with its volume, fades, loop and trim, summed, soft-limited below 0 dBFS and
// cut at the video's end. The maths is pure and runs a window at a time, so the encoder
// takes the mix in pieces and memory holds only the sources. It imports nothing that runs:
// the SVG editor's video export loads it with the encoder, and a shared helper here would
// split from Design's and Slides' first open (docs/spec/video.md, 2, Budgets).
import type { PlannedSound } from './audio-plan'
import type { AudioCodecId } from './encoder'

/** the mix's rate: 48 kHz, stereo */
export const RATE = 48_000

/** a source's channels at `RATE` (one or two) */
export type Source = Float32Array[]

/** the sound track an encoder writes: its codec, the sounds and their sources, its length */
export interface AudioJob {
  codec: AudioCodecId
  sounds: PlannedSound[]
  /** by `src` (an array: it crosses to the worker) */
  sources: [string, Source][]
  /** frames at `RATE`: the video's length */
  frames: number
  /** the limiter's ceiling (absent: full scale; Infinity: none); set by audio-master.ts */
  ceiling?: number
  /** a loudness-normalised mix's gain for each `ENVELOPE_BLOCK` frames (audio-master.ts) */
  envelope?: Float32Array
}

/** the frames one gain of an envelope covers: 5 ms */
export const ENVELOPE_BLOCK = 240

/**
 * the envelope's gain at frame `f`: each block's edges take the lower of the gains on
 * either side and the gain glides between them, so no frame gets more than its own
 * block's gain and the gain never steps
 */
function envelopeAt(envelope: Float32Array, f: number): number {
  const b = Math.min(envelope.length - 1, Math.floor(f / ENVELOPE_BLOCK))
  const own = envelope[b]!
  const start = Math.min(own, envelope[b - 1] ?? own)
  const end = Math.min(own, envelope[b + 1] ?? own)
  return start + ((end - start) * (f - b * ENVELOPE_BLOCK)) / ENVELOPE_BLOCK
}

/**
 * the key a sound's source is read under: its `src`, and its rate when it plays faster or
 * slower (docs/spec/video.md, 11: resampled, so the pitch follows the speed)
 */
export const sourceKey = (s: Pick<PlannedSound, 'src' | 'rate'>): string =>
  s.rate && s.rate !== 1 ? `${s.rate}x ${s.src}` : s.src

/** frames at `RATE` in `ms` */
export const framesIn = (ms: number) => Math.round((ms * RATE) / 1000)

/** the level the limiter starts to bend at */
const KNEE = 0.8

/**
 * a sample's level bent smoothly towards (never reaching) the ceiling (full scale when
 * absent) above the knee, 0.8 of the ceiling
 */
export function softLimit(x: number, ceiling = 1): number {
  const a = Math.abs(x)
  const knee = KNEE * ceiling
  if (a <= knee) return x
  const room = ceiling - knee
  const y = knee + room * Math.tanh((a - knee) / room)
  // tanh reaches 1 in floating point far above the knee: stay just under the ceiling
  return Math.sign(x) * Math.min(y, 0.999 * ceiling)
}

/** a ducked sound's gain at frame `f` of the mix, its cursor moved on (frames come in order) */
function duckAt(points: readonly (readonly [number, number])[], f: number, at: { i: number }) {
  const ms = (f * 1000) / RATE
  if (!points.length || ms <= points[0]![0] || ms >= points[points.length - 1]![0]) return 1
  while (at.i < points.length - 1 && points[at.i + 1]![0] < ms) at.i++
  const [t0, g0] = points[at.i]!
  const [t1, g1] = points[at.i + 1]!
  return t1 > t0 ? g0 + ((g1 - g0) * (ms - t0)) / (t1 - t0) : g1
}

/**
 * The mix's frames [`from`, `from + length`) of a video `total` frames long, as two
 * channels: each sound from its start for its duration (the source once when it has
 * none; a looped one repeats its source), from `offset` into its source, at its volume
 * with linear fades in and out and its duck envelope, summed, times `envelope` when given,
 * and soft-limited under `ceiling` (full scale when absent; `limit` false leaves the sum as
 * it is, for measuring). Frames past `total` are silent.
 */
export function mixWindow(
  sounds: readonly PlannedSound[],
  sources: ReadonlyMap<string, Source>,
  from: number,
  length: number,
  total: number,
  ceiling = 1,
  limit = true,
  envelope?: Float32Array,
): [Float32Array, Float32Array] {
  const left = new Float32Array(length)
  const right = new Float32Array(length)
  const to = Math.min(from + length, total)
  for (const s of sounds) {
    const src = sources.get(sourceKey(s))
    const l = src?.[0]
    if (!src || !l || !l.length || s.volume <= 0) continue
    const r = src[1] ?? l
    const n = l.length
    // the offset is in the source's ms: a faster source reaches it sooner
    const offset = framesIn(s.offset / (s.rate && s.rate > 0 ? s.rate : 1))
    const start = framesIn(s.start)
    // how long it plays: its duration, never past its source's end unless it loops
    const own = s.duration !== undefined ? framesIn(s.duration) : n - offset
    const played = s.loop ? own : Math.min(own, n - offset)
    if (played <= 0) continue
    // the fades are those of the whole sound, of which this may be one part
    const before = framesIn(s.before ?? 0)
    const rest = framesIn(s.after ?? 0)
    const after = s.loop ? rest : Math.min(rest, n - offset - played)
    const whole = before + played + after
    const fadeIn = Math.min(whole, framesIn(s.fadeIn))
    const fadeOut = Math.min(whole, framesIn(s.fadeOut))
    const a = Math.max(from, start)
    const b = Math.min(to, start + played)
    const cursor = { i: 0 }
    for (let f = a; f < b; f++) {
      const i = f - start
      let g = s.volume
      if (before + i < fadeIn) g *= (before + i) / fadeIn
      if (played - i + after < fadeOut) g *= (played - i + after) / fadeOut
      if (s.duck) g *= duckAt(s.duck, f, cursor)
      // an audio-row clip loops what follows its trim, as the preview plays it
      // (video/preview-audio.ts); a scene's media loop their whole source
      const k = !s.loop
        ? offset + i
        : s.role === 'track' && n > offset
          ? offset + (i % (n - offset))
          : (offset + i) % n
      left[f - from]! += l[k]! * g
      right[f - from]! += r[k]! * g
    }
  }
  if (envelope?.length)
    for (let i = 0; i < length; i++) {
      const g = envelopeAt(envelope, from + i)
      left[i]! *= g
      right[i]! *= g
    }
  if (limit)
    for (let i = 0; i < length; i++) {
      left[i] = softLimit(left[i]!, ceiling)
      right[i] = softLimit(right[i]!, ceiling)
    }
  return [left, right]
}
