// SPDX-License-Identifier: Apache-2.0
// A music clip ducking under the voice (docs/spec/video.md, 4, Ducking): while a voice clip
// plays the music is `amount` dB down, ramping down over `attack` ms before the voice starts
// and back up over `release` ms after it ends. One envelope for the export's mix and the
// preview; and the range of the film's loudness target. Pure: it imports only types.
import type { AudioClip, AudioDuck } from '../types-video'

/** the ranges and defaults (dB down; ms) */
export const DUCK_AMOUNT = [1, 40, 12] as const
export const DUCK_ATTACK = [0, 2000, 150] as const
export const DUCK_RELEASE = [0, 2000, 400] as const

/** the film's loudness target's range, LUFS (`film.loudness`; video.md, 4, Loudness) */
export const LOUDNESS_MIN = -24
export const LOUDNESS_MAX = -10

/** an envelope: [ms on the video's clock, gain factor] points, linear between, 1 outside */
export type DuckPoints = [number, number][]

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const clampTo = (v: unknown, [lo, hi, rest]: readonly [number, number, number]): number =>
  finite(v) ? Math.min(hi, Math.max(lo, v)) : rest

/** a duck with every field in range (defaults filled in); undefined when `v` is not an object */
export function fitDuck(v: unknown): AudioDuck | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined
  const o = v as Record<string, unknown>
  return {
    amount: clampTo(o.amount, DUCK_AMOUNT),
    attack: Math.round(clampTo(o.attack, DUCK_ATTACK)),
    release: Math.round(clampTo(o.release, DUCK_RELEASE)),
  }
}

/**
 * The music clip's duck envelope under `clips`' voice clips (those with a volume above 0):
 * their spans merged where the gap is shorter than attack + release, each a dip of
 * `amount` dB from `attack` ms before its start to `release` ms after its end. Empty when the
 * clip does not duck or no voice plays.
 */
export function duckEnvelope(
  clip: Pick<AudioClip, 'track' | 'duck'>,
  clips: readonly Pick<AudioClip, 'track' | 'start' | 'duration' | 'volume'>[],
): DuckPoints {
  const duck = clip.track === 'music' ? fitDuck(clip.duck) : undefined
  if (!duck) return []
  const spans = clips
    .filter((c) => c.track === 'voice' && c.duration > 0 && (c.volume ?? 1) > 0)
    .map((c) => [c.start, c.start + c.duration] as [number, number])
    .sort((a, b) => a[0] - b[0])
  const merged: [number, number][] = []
  for (const s of spans) {
    const last = merged[merged.length - 1]
    if (last && s[0] - last[1] < duck.attack + duck.release) last[1] = Math.max(last[1], s[1])
    else merged.push([...s])
  }
  const low = 10 ** (-duck.amount / 20)
  const out: DuckPoints = []
  for (const [a, b] of merged) {
    out.push([a - duck.attack, 1], [a, low], [b, low], [b + duck.release, 1])
  }
  return out
}

/** the envelope's gain at `t` ms (1 outside every dip) */
export function duckGain(points: DuckPoints, t: number): number {
  if (!points.length || t <= points[0]![0] || t >= points[points.length - 1]![0]) return 1
  let i = 1
  while (i < points.length && points[i]![0] < t) i++
  const [t0, g0] = points[i - 1]!
  const [t1, g1] = points[i]!
  return t1 > t0 ? g0 + ((g1 - g0) * (t - t0)) / (t1 - t0) : g1
}
