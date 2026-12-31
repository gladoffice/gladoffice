// SPDX-License-Identifier: Apache-2.0
/**
 * What several groups of later sounds share (docs/spec/sound-effects.md, Adding sounds): curves
 * over time, struck bodies, bands of noise, a room, levels, and a sound's row.
 * Every helper that needs noise takes one number from the sound's own randomness and draws
 * from a fork, so a sound keeps its gestures at every sample rate.
 */
import { mulberry32, type Random } from '../../synth/prng'
import { reverbPlan, reverberate } from '../../synth/reverb'
import { hit, mix, noise, partials, shape, svf, tone, type Signal } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import type { Sfx1Category, Sfx1Module, Sfx1Recipe } from '../sfx1/types'

export const TAU = 2 * Math.PI
/** the frequency of a MIDI note */
export const midi = (note: number) => 440 * 2 ** ((note - 69) / 12)
/** the mode ratios of a free bar */
export const BAR = [1, 2.756, 5.404, 8.933]

export type Curve = (t: number) => number

/** a damped mode: Hz, amplitude, decay time in seconds */
export type Mode = [number, number, number]

export const fork = (rng: Random) => mulberry32(Math.floor(rng.next() * 2 ** 32))

export const between = (rng: Random, a: number, b: number) => a + (b - a) * rng.next()

export const pick = <T>(rng: Random, list: readonly T[]): T =>
  list[Math.floor(rng.next() * list.length)]!

/** 0 before `a`, 1 after `b`, a cosine between */
export const ramp = (t: number, a: number, b: number) =>
  t <= a ? 0 : t >= b ? 1 : 0.5 - 0.5 * Math.cos((Math.PI * (t - a)) / (b - a))

/** up over `rise`, held, down over `fall` before `end` */
export const hold =
  (end: number, rise: number, fall: number): Curve =>
  (t) =>
    ramp(t, 0, rise) * (1 - ramp(t, end - fall, end))

/** straight lines through `[time, value]` points, held before the first and after the last */
export const line =
  (...points: (readonly [number, number])[]): Curve =>
  (t) => {
    let [t0, v0] = points[0]!
    for (const [t1, v1] of points) {
      if (t < t1) return t1 > t0 ? v0 + ((v1 - v0) * Math.max(0, t - t0)) / (t1 - t0) : v1
      t0 = t1
      v0 = v1
    }
    return v0
  }

/** from `a` to `b` over `length` seconds, on a logarithmic scale */
export const glide =
  (a: number, b: number, length: number): Curve =>
  (t) =>
    a * (b / a) ** Math.min(1, Math.max(0, t / length))

/** one push: 0 → 1 → 0 over `long` seconds, flatter as `power` gets smaller */
export const push =
  (long: number, power = 0.6): Curve =>
  (t) =>
    Math.sin(Math.PI * Math.min(1, Math.max(0, t / long))) ** power

/** a band of noise about as loud as uniform noise, whatever its width and the rate */
export function sweep(
  sr: number,
  rng: Random,
  seconds: number,
  f: number | Curve,
  q: number,
  amp: Curve,
): Signal {
  const x = noise(Math.round(seconds * sr), fork(rng))
  const width = (typeof f === 'number' ? f : f(seconds / 2)) / q
  const gain = Math.sqrt(sr / (Math.PI * width))
  for (let i = 0; i < x.length; i++) x[i] = x[i]! * gain
  return shape(svf(x, sr, 'band', f, q), sr, amp)
}

export const burst = (sr: number, rng: Random, f: number, q: number, attack: number, tau: number) =>
  sweep(sr, rng, attack + tau * 7, f, q, hit(attack, tau))

/** decay rate (1/s) = support + π f × loss factor */
export type Material = readonly [support: number, loss: number]

/** a body's modes: from its shape's ratios and its material */
export const body = (
  f: number,
  ratios: readonly number[],
  [support, loss]: Material,
  tilt = 0.5,
): Mode[] => ratios.map((r) => [f * r, r ** -tilt, 1 / (support + Math.PI * f * r * loss)])

/** a pulse between two samples is shared by them, so that a fast even train keeps its pitch */
export function pulse(x: Signal, place: number, force: number): void {
  const i = Math.floor(place)
  if (i + 1 >= x.length) return
  x[i] = x[i]! + force * (1 - (place - i))
  x[i + 1] = x[i + 1]! + force * (place - i)
}

/** a struck body: its modes, rounded by a contact of `contact` seconds */
export function struck(sr: number, modes: Mode[], contact: number, pitch = 1): Signal {
  const longest = Math.max(...modes.map((m) => m[2]))
  return shape(partials(longest * 7, sr, pitch, modes), sr, (t) => 1 - Math.exp(-t / contact))
}

/** a low body that gives way as it is hit: a tone falling from `from` to `to` Hz */
export const thump = (sr: number, from: number, to: number, attack: number, tau: number) =>
  tone(
    Math.round((attack + tau * 7) * sr),
    sr,
    (t) => to + (from - to) * Math.exp(-t / (tau * 0.4)),
    hit(attack, tau),
    [1, 0.25, 0.1],
  )

const FIRST_ECHOES = [
  [0.0061, 0.3],
  [0.0103, -0.26],
  [0.0157, 0.24],
  [0.0211, 0.2],
  [0.0274, -0.18],
  [0.0342, 0.14],
] as const

/** what a room of `decay` seconds gives back of `x`, without `x` itself */
export function echo(
  x: Signal,
  sr: number,
  decay: number,
  preDelayMs: number,
  damping: number,
  gain: number,
): Signal {
  const left = new Float64Array(x.length)
  const right = new Float64Array(x.length)
  reverberate(reverbPlan({ decay, preDelayMs, damping, wet: 1 }, sr), x, x, left, right, 0, gain)
  return left.map((v, i) => (v + right[i]!) / 2)
}

/** adds a room of `decay` seconds, `gain` times as strong as what sounds in it */
export function room(x: Signal, sr: number, decay: number, gain: number, damping = 0.5): Signal {
  const back = echo(x, sr, decay, 4, damping, gain * 0.7)
  // the walls' first echoes: the network's own come only after some 25 ms
  const near = svf(x, sr, 'low', 4500)
  for (const [late, g] of FIRST_ECHOES) mix(x, near, sr, late, g * gain)
  for (let i = 0; i < x.length; i++) x[i] = x[i]! + back[i]!
  return x
}

export function rms(x: Signal): number {
  let sum = 0
  for (let i = 0; i < x.length; i++) sum += x[i]! * x[i]!
  return Math.sqrt(sum / x.length)
}

/** `x` at an RMS of `target` */
export function level(x: Signal, target = 1): Signal {
  const gain = target / (rms(x) || 1)
  for (let i = 0; i < x.length; i++) x[i] = x[i]! * gain
  return x
}

/** the peaks rounded off as a microphone close by does, so that a dry crack has some body */
export function soft(x: Signal, drive: number): Signal {
  let peak = 0
  for (const v of x) peak = Math.max(peak, Math.abs(v))
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh((x[i]! / (peak || 1)) * drive)
  return x
}

type Put = (src: Signal, at: number, gain?: number) => void

/**
 * A loop whose events run round its end into its start, over a bed of noise. The room hears
 * it twice and the second pass is kept, so its tail runs round too.
 */
export function cycle(
  sr: number,
  rng: Random,
  seconds: number,
  bed: { f: number; q: number; gain: number },
  decay: number,
  wet: number,
  draw: (put: Put) => void,
): Signal {
  const long = seconds + LOOP_FADE
  const one = seamless(
    sweep(sr, rng, long, bed.f, bed.q, () => bed.gain),
    sr,
    seconds,
  )
  const n = one.length
  draw((src, at, gain = 1) => {
    const start = Math.round(at * sr) + n
    for (let i = 0; i < src.length; i++) {
      const k = (start + i) % n
      one[k] = one[k]! + src[i]! * gain
    }
  })
  if (!wet) return one
  const two = new Float64Array(2 * n)
  two.set(one)
  two.set(one, n)
  return room(two, sr, decay, wet).slice(n)
}

/** a vibrato and a slow drift of the pitch, as a factor */
export function waver(rng: Random, depth: number): Curve {
  const [a, b, rate] = [rng.next() * 6.3, rng.next() * 6.3, between(rng, 4.6, 6)]
  return (t) =>
    1 + depth * Math.sin(2 * Math.PI * rate * t + a) + depth * Math.sin(2 * Math.PI * 1.3 * t + b)
}

/** a bubble in water: its pitch rises as it nears the surface */
export const bubble = (sr: number, f: number, tau: number) =>
  tone(Math.round(tau * 6 * sr), sr, (t) => f * (1 + (0.12 * t) / tau), hit(0.0015, tau))

/** a hard thing dropped: the times and strengths of its bounces, from `gap` seconds down */
export function bounces(rng: Random, gap: number, keep: number, count: number): [number, number][] {
  const out: [number, number][] = []
  let at = 0.004
  let force = 1
  for (let i = 0; i < count; i++) {
    out.push([at, force])
    at += gap
    gap *= keep * between(rng, 0.85, 1.1)
    force *= keep * between(rng, 0.8, 1.1)
  }
  return out
}

export const sound = (
  category: Sfx1Category,
  id: string,
  label: string,
  seconds: number,
  tags: string[],
  recipe: Sfx1Recipe,
): Sfx1Module => ({
  info: {
    id,
    category,
    label,
    seconds,
    loop: id.endsWith('-loop'),
    tags,
    author: 'Claude Opus 5.6 medium',
  },
  recipe,
})
