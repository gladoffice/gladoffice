// SPDX-License-Identifier: Apache-2.0
/**
 * People, sport and school sounds (docs/spec/sound-effects.md): struck bodies are damped
 * modes with a soft contact, friction and breath are shaped noise, voices are a glottal
 * pulse with breath through vowel resonances and never say words. Every helper takes one
 * number from the sound's own randomness and draws its noise from a fork, so a sound keeps
 * its gestures at every sample rate.
 */
import { mulberry32, type Random } from '../../synth/prng'
import { reverbPlan, reverberate } from '../../synth/reverb'
import { renderClap } from '../clap'
import { CLAP_TYPES } from '../claps'
import { buffer, hit, mix, noise, partials, shape, svf, tone, type Signal } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import type { Sfx1Category, Sfx1Module, Sfx1Recipe } from '../sfx1/types'

export type Curve = (t: number) => number
/** a damped mode: Hz, amplitude, decay time in seconds */
export type Mode = [number, number, number]
/** a vocal tract resonance: Hz, bandwidth in Hz */
type Formant = [number, number]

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
/** from `a` to `b` over `length` seconds, on a logarithmic scale */
export const glide =
  (a: number, b: number, length: number): Curve =>
  (t) =>
    a * (b / a) ** Math.min(1, t / length)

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

/** adds a room of `decay` seconds, `gain` times as strong as what sounds in it */
export function room(x: Signal, sr: number, decay: number, gain: number, damping = 0.5): Signal {
  const left = new Float64Array(x.length)
  const right = new Float64Array(x.length)
  const plan = reverbPlan({ decay, preDelayMs: 4, damping, wet: 1 }, sr)
  reverberate(plan, x, x, left, right, 0, gain * 0.7)
  // the walls' first echoes: the network's own come only after some 25 ms
  const near = svf(x, sr, 'low', 4500)
  for (const [late, g] of FIRST_ECHOES) mix(x, near, sr, late, g * gain)
  for (let i = 0; i < x.length; i++) x[i] = x[i]! + (left[i]! + right[i]!) / 2
  return x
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

/** vowels and near-vowels of an adult man (Peterson & Barney's averages, rounded) */
export const AH: Formant[] = [[730, 90], [1090, 110], [2440, 170], [3400, 250]] // prettier-ignore
export const OH: Formant[] = [[520, 80], [860, 100], [2400, 170], [3300, 250]] // prettier-ignore
export const OO: Formant[] = [[310, 70], [800, 100], [2240, 170], [3200, 250]] // prettier-ignore
export const EH: Formant[] = [[560, 80], [1800, 120], [2480, 170], [3500, 250]] // prettier-ignore
export const UH: Formant[] = [[500, 100], [1450, 140], [2500, 200], [3500, 300]] // prettier-ignore

/** `x` through the resonances of a tract, `size` times as high as a man's */
export const tract = (x: Signal, sr: number, formants: Formant[], size = 1): Signal =>
  formants.reduce(
    (y, [f, width]) => (f * size < sr * 0.4 ? svf(y, sr, 'low', f * size, f / width) : y),
    x,
  )

/** breath: noise through a tract; the lips' radiation takes the lows away */
export const breath = (
  sr: number,
  rng: Random,
  seconds: number,
  formants: Formant[],
  amp: Curve,
  size = 1,
): Signal => {
  const air = svf(noise(Math.round(seconds * sr), fork(rng)), sr, 'high', 900)
  return shape(level(tract(air, sr, formants, size)), sr, amp)
}

/** one glottal cycle in 2048 steps: the air that flows, and how fast that changes */
const STEPS = 2048
const FLOW = Float64Array.from({ length: STEPS }, (_, i) => {
  const u = i / STEPS
  if (u < 0.4) return 0.5 - 0.5 * Math.cos((Math.PI * u) / 0.4)
  return u < 0.56 ? Math.cos((Math.PI * (u - 0.4)) / 0.32) : 0
})
const CHANGE = FLOW.map((v, i) => (v - FLOW[(i + STEPS - 1) % STEPS]!) * STEPS * 0.1)

/**
 * What leaves the throat: the derivative of Rosenberg's glottal pulse at `f0`, each cycle a
 * little early or late, plus `airy` of breath, the noise `air`.
 */
function glottis(
  sr: number,
  rng: Random,
  seconds: number,
  f0: Curve,
  amp: Curve,
  airy: Curve,
  air: Signal,
): Signal {
  const cycles = fork(rng)
  const out = buffer(seconds, sr)
  let phase = 0
  let pace = 1
  let force = 1
  let step = 0
  let loud = 0
  let windy = 0
  for (let i = 0; i < out.length; i++) {
    if ((i & 15) === 0) {
      const t = i / sr
      step = f0(t) / sr
      loud = amp(t)
      windy = airy(t)
    }
    const k = Math.floor(phase * STEPS)
    out[i] = loud * force * CHANGE[k]! + windy * air[i]! * (0.4 + 0.6 * FLOW[k]!)
    phase += step * pace
    if (phase >= 1) {
      phase -= 1
      pace = 1 + 0.012 * cycles.gaussian()
      force = 1 + 0.07 * cycles.gaussian()
    }
  }
  return out
}

/**
 * A throat's sound through a mouth. `effort` lifts what lies above 1.2 kHz: a shout closes
 * the cords faster than speech.
 */
const spoken = (x: Signal, sr: number, formants: Formant[], size: number, effort: number) =>
  tract(mix(x, svf(x, sr, 'high', 1200), sr, 0, effort), sr, formants, size)

/** a voice without words, at an RMS of 1 */
export const voice = (
  sr: number,
  rng: Random,
  seconds: number,
  f0: Curve,
  amp: Curve,
  formants: Formant[],
  size: number,
  airy: Curve,
  effort = 0.5,
): Signal => {
  const air = noise(Math.round(seconds * sr), fork(rng))
  return level(spoken(glottis(sr, rng, seconds, f0, amp, airy, air), sr, formants, size, effort))
}

function rms(x: Signal): number {
  let sum = 0
  for (let i = 0; i < x.length; i++) sum += x[i]! * x[i]!
  return Math.sqrt(sum / x.length)
}

/** one voice of a crowd: when, how long, its pitch, its swell, its breath against that, its strength */
export interface Call {
  at: number
  long: number
  f0: Curve
  amp: Curve
  airy: number | Curve
  gain: number
}

/**
 * `count` shouting voices that share a few mouths ([vowel, size]), voice `i` the mouth
 * `i % mouths.length`: a mouth's filters cost more than the voices, and in a crowd no one
 * hears that they are shared.
 */
export function crowd(
  sr: number,
  rng: Random,
  seconds: number,
  mouths: [Formant[], number][],
  count: number,
  call: (i: number) => Call,
): Signal {
  const out = buffer(seconds, sr)
  const throats = mouths.map(() => buffer(seconds, sr))
  // one breath for all, each voice in another part of it
  const breaths = noise(out.length * 2, fork(rng))
  for (let i = 0; i < count; i++) {
    const { at, long, f0, amp, airy, gain } = call(i)
    const windy = typeof airy === 'number' ? (t: number) => airy * amp(t) : airy
    const air = breaths.subarray(Math.floor((i / count) * out.length))
    const x = level(glottis(sr, rng, long, f0, amp, windy, air))
    mix(throats[i % mouths.length]!, x, sr, at, gain)
  }
  mouths.forEach(([formants, size], k) => {
    const before = rms(throats[k]!)
    const x = spoken(throats[k]!, sr, formants, size, 3)
    // the vowel changes the colour, not the strength
    mix(out, x, sr, 0, before / (rms(x) || 1))
  })
  return out
}

/** a vibrato and a slow drift of the pitch, as a factor */
export function waver(rng: Random, depth: number): Curve {
  const [a, b, rate] = [rng.next() * 6.3, rng.next() * 6.3, between(rng, 4.6, 6)]
  return (t) =>
    1 + depth * Math.sin(2 * Math.PI * rate * t + a) + depth * Math.sin(2 * Math.PI * 1.3 * t + b)
}

/** `count` claps a second of many hands, no one's beat heard */
export function clapField(
  sr: number,
  rng: Random,
  seconds: number,
  count: number,
  amp: Curve,
): Signal {
  const out = buffer(seconds, sr)
  const pool = Array.from({ length: 6 }, (_, i) => renderClap(CLAP_TYPES[i % 3]!, sr, rng))
  for (let t = 0; ;) {
    t -= Math.log(1 - rng.next()) / count
    if (t >= seconds) return out
    mix(out, pick(rng, pool), sr, t, amp(t) * between(rng, 0.2, 1) ** 2)
  }
}

/** one person's whistle: a nearly pure tone in a little breath */
export function whistle(
  sr: number,
  rng: Random,
  seconds: number,
  f: Curve,
  amp: Curve,
  airy: number,
) {
  const bend = waver(rng, 0.004)
  const x = tone(Math.round(seconds * sr), sr, (t) => f(t) * bend(t), amp, [1, 0.06, 0.02])
  return mix(x, sweep(sr, rng, seconds, f, 9, amp), sr, 0, airy)
}

/** a bubble in water: its pitch rises as it nears the surface */
export const bubble = (sr: number, f: number, tau: number) =>
  tone(Math.round(tau * 6 * sr), sr, (t) => f * (1 + (0.12 * t) / tau), hit(0.0015, tau))

/** the air inside a ball of `radius` metres: its first three modes */
export const ballAir = (radius: number, amp: number, tau: number): Mode[] =>
  [2.08, 3.34, 4.49].map((k, i) => [
    (k * 343) / (2 * Math.PI * radius),
    amp / (1 + i * 0.9),
    tau / (1 + i * 0.5),
  ])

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
    file: `${id.replaceAll('-', '')}.wav`,
    seconds,
    loop: id.endsWith('-loop'),
    tags,
    author: 'Claude Opus 5.6 medium',
  },
  recipe,
})
