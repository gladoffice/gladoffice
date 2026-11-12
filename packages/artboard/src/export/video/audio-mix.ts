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

/** a sample's level bent smoothly towards (never reaching) full scale above the knee */
export function softLimit(x: number): number {
  const a = Math.abs(x)
  if (a <= KNEE) return x
  const y = KNEE + (1 - KNEE) * Math.tanh((a - KNEE) / (1 - KNEE))
  // tanh reaches 1 in floating point far above the knee: stay just under full scale
  return Math.sign(x) * Math.min(y, 0.999)
}

/**
 * The mix's frames [`from`, `from + length`) of a video `total` frames long, as two
 * channels: each sound from its start for its duration (the source once when it has
 * none; a looped one repeats its source), from `offset` into its source, at its volume
 * with linear fades in and out, summed and soft-limited. Frames past `total` are silent.
 */
export function mixWindow(
  sounds: readonly PlannedSound[],
  sources: ReadonlyMap<string, Source>,
  from: number,
  length: number,
  total: number,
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
    const fadeIn = Math.min(played, framesIn(s.fadeIn))
    const fadeOut = Math.min(played, framesIn(s.fadeOut))
    const a = Math.max(from, start)
    const b = Math.min(to, start + played)
    for (let f = a; f < b; f++) {
      const i = f - start
      let g = s.volume
      if (i < fadeIn) g *= i / fadeIn
      if (played - i < fadeOut) g *= (played - i) / fadeOut
      const k = s.loop ? (offset + i) % n : offset + i
      left[f - from]! += l[k]! * g
      right[f - from]! += r[k]! * g
    }
  }
  for (let i = 0; i < length; i++) {
    left[i] = softLimit(left[i]!)
    right[i] = softLimit(right[i]!)
  }
  return [left, right]
}
