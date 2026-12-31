// SPDX-License-Identifier: Apache-2.0
/**
 * What the interface and game sounds are built from (docs/spec/sound-effects.md): gated
 * tones, struck parts, soft mallets, puffs of noise, a room, and the voices of an 8-bit
 * console's sound chip: pulses of 12.5, 25 and 50 %, a stepped triangle, held noise.
 */
import { mulberry32, type Random } from '../../synth/prng'
import { reverbPlan, reverberate } from '../../synth/reverb'
import { hit, lowpass, mix, noise, partials, shape, svf, tone, type Signal } from '../dsp'
import type { Sfx1Category, Sfx1Info, Sfx1Module, Sfx1Recipe } from '../sfx1/types'

export type Curve = (t: number) => number

export const TAU = 2 * Math.PI

export const midi = (note: number) => 440 * 2 ** ((note - 69) / 12)

/** `from` to `to` in equal ratios over `length` seconds, then held */
export const glide =
  (from: number, to: number, length: number): Curve =>
  (t) =>
    from * (to / from) ** Math.min(1, Math.max(0, t / length))

/** full level with raised-cosine edges, as a gated oscillator behind a small speaker */
export const gate =
  (length: number, edge = 0.003): Curve =>
  (t) => {
    const u = Math.min(1, t / edge, (length - t) / edge)
    return u <= 0 ? 0 : 0.5 - 0.5 * Math.cos(Math.PI * u)
  }

/** harmonics of a pulse wave that is high for `duty` of its period */
export const pulse = (duty: number, count = 28) =>
  Array.from({ length: count }, (_, k) => Math.sin(Math.PI * duty * (k + 1)) / (k + 1))

export const HALF = pulse(0.5)
export const QUARTER = pulse(0.25)
export const EIGHTH = pulse(0.125)
export const TRIANGLE = Array.from({ length: 15 }, (_, k) =>
  k % 2 ? 0 : (k % 4 ? -1 : 1) / (k + 1) ** 2,
)
/** a piezo disc driven by a square wave near its resonance: hardly any overtones */
export const PIEZO = [1, 0.04, 0.2, 0, 0.05]

/** a curve that a console updates once a video frame (60 Hz) */
export const frames =
  (f: Curve): Curve =>
  (t) =>
    f(Math.floor(t * 60) / 60)

/** noise held between steps at `rate(t)` Hz: a sound chip's noise channel */
export function heldNoise(n: number, sr: number, rate: Curve, rng: Random): Signal {
  const out = new Float64Array(n)
  let phase = 1
  let value = 0
  for (let i = 0; i < n; i++) {
    if (phase >= 1) {
      phase -= Math.floor(phase)
      value = rng.next() < 0.5 ? -1 : 1
    }
    out[i] = value
    phase += rate(i / sr) / sr
  }
  return lowpass(out, sr, 9000)
}

/** a tone of `length` seconds mixed in at `at` */
export function play(
  out: Signal,
  sr: number,
  at: number,
  length: number,
  freq: number | Curve,
  amp: Curve,
  amps: number[],
  gain = 1,
): Signal {
  const f = typeof freq === 'number' ? () => freq : freq
  return mix(out, tone(Math.round(length * sr), sr, f, amp, amps), sr, at, gain)
}

/** a band of noise that dies away: the contact part of a click, a brush or a puff */
export function puff(
  out: Signal,
  sr: number,
  rng: Random,
  at: number,
  hz: number,
  q: number,
  attack: number,
  tau: number,
  gain: number,
): Signal {
  const n = Math.round((attack + 8 * tau) * sr)
  const band = svf(noise(n, rng), sr, 'band', hz, q)
  return mix(out, shape(band, sr, hit(attack, tau)), sr, at, gain * Math.sqrt(q))
}

/** a struck part: modes `[Hz, level, τ]` */
export const strike = (
  out: Signal,
  sr: number,
  at: number,
  modes: [number, number, number][],
  gain = 1,
): Signal => mix(out, partials(Math.max(...modes.map((m) => m[2])) * 8, sr, 1, modes), sr, at, gain)

/** a soft mallet on a tuned bar: the octave-and-a-half partials of a bar cut for them */
export function mallet(
  out: Signal,
  sr: number,
  at: number,
  hz: number,
  tau: number,
  gain = 1,
  bright = 1,
): Signal {
  const bar = partials(tau * 7, sr, hz, [
    [1, 1, tau],
    [3.98, 0.22 * bright, tau * 0.28],
    [9.6, 0.07 * bright, tau * 0.09],
  ])
  const n = Math.round(0.003 * sr)
  for (let i = 0; i < n; i++) bar[i] = bar[i]! * (i / n)
  return mix(out, bar, sr, at, gain)
}

/** `x` with a room of `decay` seconds behind it */
export function room(x: Signal, sr: number, decay: number, wet: number, damping = 0.4): Signal {
  const plan = reverbPlan({ decay, preDelayMs: 8, damping, wet }, sr)
  const left = new Float64Array(x.length)
  const right = new Float64Array(x.length)
  reverberate(plan, x, x, left, right, 0, wet)
  const out = Float64Array.from(x)
  for (let i = 0; i < out.length; i++) out[i] = out[i]! + (left[i]! + right[i]!) / 2
  return out
}

/**
 * A generator of its own for pitches and times: noise draws one number a sample, so what is
 * drawn after it would differ between the sample rates.
 */
export const fork = (rng: Random) => mulberry32(Math.floor(rng.next() * 2 ** 32))

/** rounds the highest peaks, which a short knock needs to be as loud as its neighbours */
export function soften(x: Signal, drive: number): Signal {
  let peak = 0
  for (const v of x) peak = Math.max(peak, Math.abs(v))
  return x.map((v) => Math.tanh((v * drive) / (peak || 1)))
}

/** folds what rings past the loop's end into its start: a loop of notes needs no crossfade */
export function wrap(x: Signal, sr: number, seconds: number): Signal {
  const n = Math.round(seconds * sr)
  const out = x.slice(0, n)
  for (let i = n; i < x.length; i++) out[i % n] = out[i % n]! + x[i]!
  return out
}

export function sound(
  id: string,
  category: Sfx1Category,
  label: string,
  seconds: number,
  tags: string[],
  recipe: Sfx1Recipe,
  file = id.replaceAll('-', ''),
): Sfx1Module {
  const info: Sfx1Info = {
    id,
    category,
    label,
    file: `${file}.wav`,
    seconds,
    loop: id.endsWith('-loop'),
    tags,
    author: 'Claude Opus 5.6 medium',
  }
  return { info, recipe }
}
