// SPDX-License-Identifier: Apache-2.0
/**
 * What the animal sounds share: a source and a vocal tract (pulses with the roughness of real
 * vocal folds and breath noise, through formants that move as the mouth opens and closes),
 * whistled notes, the open air and the joins of loops.
 */
import type { Random } from '../../synth/prng'
import { buffer, lowpass, mix, noise, shape, svf, swell, tone, type Signal } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import type { Sfx1Info, Sfx1Recipe } from '../sfx1/types'

export interface Sfx2Sound {
  info: Sfx1Info
  recipe: Sfx1Recipe
}

export type Curve = (t: number) => number
/** seconds, value, seconds, value… */
export type Points = readonly number[]

export const TAU = 2 * Math.PI

/** a smooth line through the points, level before the first and after the last */
export function line(list: Points): Curve {
  const points = list.flatMap((t, i) => (i % 2 ? [] : [[t, list[i + 1]!] as const]))
  const steep = points.slice(1).map(([t, v], i) => (v - points[i]![1]) / (t - points[i]![0]))
  // the slope at a point: none at a turn, else between its neighbours' (no overshoot)
  const slope = points.map((_, i) => {
    const a = steep[i - 1] ?? 0
    const b = steep[i] ?? 0
    return a * b > 0 ? (2 * a * b) / (a + b) : 0
  })
  return (t) => {
    let i = 0
    while (i < points.length && points[i]![0] <= t) i++
    if (i === 0) return points[0]![1]
    if (i === points.length) return points[i - 1]![1]
    const [t0, a] = points[i - 1]!
    const [t1, b] = points[i]!
    const h = t1 - t0
    const u = (t - t0) / h
    const w = 1 - u
    return (
      a * w * w * (1 + 2 * u) +
      b * u * u * (3 - 2 * u) +
      h * u * w * (slope[i - 1]! * w - slope[i]! * u)
    )
  }
}

/** a smooth random curve in [−1, 1] with `count` turns, periodic over `seconds` */
export function wander(rng: Random, count: number, seconds: number): Curve {
  const v = Array.from({ length: count }, () => rng.next() * 2 - 1)
  return (t) => {
    const x = ((t / seconds) % 1) * count
    const i = Math.floor(x)
    const u = x - i
    const a = v[i % count]!
    return a + (v[(i + 1) % count]! - a) * u * u * (3 - 2 * u)
  }
}

/** centre (Hz), bandwidth (Hz), level */
export type Formant = readonly [number | Curve, number, number]

interface Voice {
  f0: Curve
  amp: Curve
  formants: readonly Formant[]
  /** harmonic k has the level k^−tilt */
  tilt?: number
  /** breath noise beside the pulses */
  breath?: number
  /** 0 a steady tone, 1 a torn one: the change of period and level from pulse to pulse */
  rough?: number
  /** every second pulse weaker by this: a voice breaking into its lower octave */
  sub?: number
}

/** x with its highest sample at 1 */
export function level(x: Signal): Signal {
  let top = 1e-12
  for (const v of x) top = Math.max(top, Math.abs(v))
  for (let i = 0; i < x.length; i++) x[i] = x[i]! / top
  return x
}

/** soft overload, as a strained throat has: thickens a sound of a few high peaks */
export function overload(x: Signal, drive: number): Signal {
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(drive * x[i]!)
  return x
}

/** `x` through parallel resonances, of alternating sign so that no gap opens between two */
export function throat(x: Signal, sr: number, formants: readonly Formant[]): Signal {
  const out = new Float64Array(x.length)
  formants.forEach(([f, width, gain], k) => {
    const centre = typeof f === 'number' ? f : f(x.length / sr / 2)
    if (centre > sr * 0.42) return
    mix(out, svf(x, sr, 'band', f, centre / width), sr, 0, k % 2 ? -gain : gain)
  })
  return out
}

/** one call of an animal with a larynx or a syrinx, its peak at 1 */
export function voice(sr: number, rng: Random, seconds: number, v: Voice): Signal {
  const { tilt = 1, breath = 0.1, rough = 0.1, sub = 0 } = v
  const x = buffer(seconds, sr)
  const top = Math.min(sr * 0.45, 11_000)
  const gains = Float64Array.from({ length: 400 }, (_, k) => (k + 1) ** -tilt)
  let phase = 0
  let pace = 1
  let loud = 1
  let odd = false
  for (let i = 0; i < x.length; i++) {
    const f = Math.max(20, v.f0(i / sr)) * pace
    const twoC = 2 * Math.cos(phase)
    let previous = 0
    let current = Math.sin(phase)
    let sum = 0
    const count = Math.min(gains.length, Math.floor(top / f))
    for (let k = 0; k < count; k++) {
      // the highest harmonics fade in and out as the pitch moves
      sum += gains[k]! * current * Math.min(1, (count - k) / 4)
      const next = twoC * current - previous
      previous = current
      current = next
    }
    const open = 0.35 + 0.65 * (0.5 + 0.5 * Math.cos(phase))
    x[i] = sum * loud + (rng.next() * 2 - 1) * breath * open * 2
    const before = phase
    phase += (TAU * f) / sr
    // between two pulses the source is at rest: the only place where a change makes no click
    if (before < Math.PI && phase >= Math.PI) {
      odd = !odd
      pace = 1 + 0.07 * rough * Math.max(-2, Math.min(2, rng.gaussian()))
      loud = (1 - 0.6 * rough * rng.next()) * (odd ? 1 - sub : 1)
    }
    if (phase >= TAU) phase -= TAU
  }
  // a little of the source passes unshaped, or nothing would be left above the last formant
  return level(shape(mix(throat(x, sr, v.formants), x, sr, 0, 0.025), sr, v.amp))
}

/** noise through resonances under an envelope, its peak at 1: breath, wings, hisses */
export const breathNoise = (
  sr: number,
  rng: Random,
  seconds: number,
  formants: readonly Formant[],
  amp: Curve,
): Signal => level(shape(throat(noise(Math.round(seconds * sr), rng), sr, formants), sr, amp))

/** the points with their times and values multiplied */
export const scaled = (points: Points, time: number, value: number): Points =>
  points.map((v, i) => v * (i % 2 ? value : time))

/** a whistled note through points of seconds and Hz */
export function whistle(
  sr: number,
  points: Points,
  amps: number[] = [1, 0.06],
  skew = 0.7,
): Signal {
  const seconds = points[points.length - 2]!
  return tone(Math.round(seconds * sr), sr, line(points), swell(seconds, skew), amps)
}

/** mixes into a loop: what passes the end goes on at the start */
export function around(out: Signal, src: Signal, sr: number, at: number, gain = 1): void {
  const start = Math.round(at * sr)
  for (let i = 0; i < src.length; i++) {
    const j = (start + i) % out.length
    out[j] = out[j]! + src[i]! * gain
  }
}

/** adds the open air's scattered echoes, softer and duller than the call; `wrap` for a loop */
export function outdoors(
  x: Signal,
  sr: number,
  rng: Random,
  seconds: number,
  gain: number,
  wrap = false,
) {
  const dull = lowpass(x, sr, 1800)
  const out = x.slice()
  const count = 48
  for (let k = 0; k < count; k++) {
    const u = (k + rng.next()) / count
    const g = (gain * Math.exp(-3.5 * u) * (rng.next() < 0.5 ? -1 : 1)) / Math.sqrt(count / 4)
    if (wrap) around(out, dull, sr, 0.03 + u * seconds, g)
    else mix(out, dull, sr, 0.03 + u * seconds, g)
  }
  return out
}

/**
 * A loop turned so that its join falls inside a sound, never on the edge of one: the place
 * where the quieter of the 50 ms before and after is the loudest.
 */
export function joined(x: Signal, sr: number): Signal {
  const hop = Math.round(0.01 * sr)
  const power = Array.from({ length: Math.floor(x.length / hop) }, (_, k) =>
    x.subarray(k * hop, (k + 1) * hop).reduce((sum, v) => sum + v * v, 0),
  )
  const five = (k: number) => {
    let sum = 0
    for (let j = 0; j < 5; j++) sum += power[(k + j + power.length) % power.length]!
    return sum
  }
  let best = 0
  let most = -1
  for (let k = 0; k < power.length; k++) {
    const least = Math.min(five(k - 5), five(k))
    if (least > most) [best, most] = [k, least]
  }
  const out = new Float64Array(x.length)
  out.set(x.subarray(best * hop))
  out.set(x.subarray(0, best * hop), x.length - best * hop)
  return out
}

/** quiet noise between two frequencies under a loop, so that its pauses are air, not silence */
export function air(sr: number, rng: Random, seconds: number, low: number, high: number): Signal {
  const x = noise(Math.round((seconds + LOOP_FADE) * sr), rng)
  return level(seamless(svf(svf(x, sr, 'low', high), sr, 'high', low), sr, seconds))
}

/** 1 with dips to 1 − depth, `rate` times a second */
export const pulsing =
  (rate: number, depth: number, turn = 0): Curve =>
  (t) =>
    1 - depth * (0.5 + 0.5 * Math.cos(TAU * (rate * t + turn)))

export const times =
  (...curves: Curve[]): Curve =>
  (t) =>
    curves.reduce((v, f) => v * f(t), 1)

export const animal = (
  id: string,
  label: string,
  file: string,
  seconds: number,
  tags: string[],
  recipe: Sfx1Recipe,
): Sfx2Sound => ({
  info: {
    id,
    category: 'nature',
    label,
    file: `${file}.wav`,
    seconds,
    loop: id.endsWith('-loop'),
    tags,
    author: 'Claude Opus 5.6 medium',
  },
  recipe,
})
