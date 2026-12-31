// SPDX-License-Identifier: Apache-2.0
/**
 * What the nature and place sounds are built from: loops made as one period, drops, bubbles,
 * grains, things struck, rooms and wordless voices. In a loop, events wrap round the end, and
 * filters and rooms start in the state in which they end, so it joins itself without a crossfade.
 */
import type { Random } from '../../synth/prng'
import {
  buffer,
  hit,
  lowpass,
  mix,
  noise,
  partials,
  shape,
  svf,
  swell,
  tone,
  type Signal,
} from '../dsp'
import type { Sfx1Category, Sfx1Module, Sfx1Recipe } from '../sfx1/types'

export type Curve = (t: number) => number
type Mode = [hz: number, q: number, gain: number]

export const TAU = 2 * Math.PI

export function sound(
  id: string,
  category: Sfx1Category,
  label: string,
  file: string,
  seconds: number,
  tags: string[],
  recipe: Sfx1Recipe,
): Sfx1Module {
  const loop = id.endsWith('-loop')
  const info = {
    id,
    category,
    label,
    file: `${file}.wav`,
    seconds,
    tags,
    loop,
    author: 'Claude Opus 5.6 medium',
  }
  return { info, recipe: loop ? (sr, rng, s) => turned(tame(recipe(sr, rng, s), 17), sr) : recipe }
}

const rmsOf = (x: Signal) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length)

/** peaks rounded off `db` over the RMS, so that a few hard drops do not hold the whole sound down */
export function tame(x: Signal, db: number): Signal {
  const top = rmsOf(x) * 10 ** (db / 20)
  return x.map((v) => top * Math.tanh(v / top))
}

/**
 * The period begun where a start and an end are least heard: a quiet moment whose 50 ms before
 * and after are alike in level and brightness, not in the middle of an event, nor so quiet that
 * the loop seems to stop.
 */
function turned(x: Signal, sr: number): Signal {
  const w = Math.round(0.05 * sr)
  const count = Math.floor(x.length / w)
  const level = new Float64Array(count)
  const bright = new Float64Array(count)
  for (let k = 0; k < count; k++) {
    const part = x.subarray(k * w, (k + 1) * w)
    level[k] = 20 * Math.log10(rmsOf(part) + 1e-9)
    bright[k] = 20 * Math.log10(rmsOf(part.map((v, i) => v - (part[i - 1] ?? v))) + 1e-9)
  }
  const floor = 20 * Math.log10(rmsOf(x) + 1e-9) - 10
  let best = 1
  let least = Infinity
  for (let k = 1; k < count; k++) {
    if (Math.min(level[k]!, level[k - 1]!) < floor) continue
    const jump = Math.abs(level[k]! - level[k - 1]!) + Math.abs(bright[k]! - bright[k - 1]!)
    const cost = jump + 0.3 * (level[k]! + level[k - 1]!)
    if (cost < least) [best, least] = [k, cost]
  }
  const out = new Float64Array(x.length)
  out.set(x.subarray(best * w))
  out.set(x.subarray(0, best * w), x.length - best * w)
  return out
}

/** the end of a one-shot let down over its last `length` seconds */
export const letDown = (x: Signal, sr: number, length: number): Signal =>
  shape(x, sr, (t) => Math.min(1, (x.length / sr - t) / length))

export const between = (rng: Random, a: number, b: number) => a + (b - a) * rng.next()

/**
 * `f` over the period `x` with its last `lead` samples played before it, so that it starts as
 * it ends: the whole period, unless `f` settles sooner and does not count the time.
 */
export function around(x: Signal, f: (longer: Signal) => Signal, lead = x.length): Signal {
  const from = Math.min(x.length, Math.round(lead))
  const longer = new Float64Array(x.length + from)
  longer.set(x.subarray(x.length - from))
  longer.set(x, from)
  return f(longer).slice(from)
}

/** adds `src` into the period `out` from `at` on; what passes the end goes on at the start */
export function ring(out: Signal, src: Signal, sr: number, at: number, gain = 1): void {
  const n = out.length
  let i = ((Math.round(at * sr) % n) + n) % n
  for (let j = 0; j < src.length; j++) {
    out[i] = out[i]! + src[j]! * gain
    if (++i === n) i = 0
  }
}

/** a slow random curve in about [0, 1] that repeats every `seconds` */
export function drift(rng: Random, seconds: number, parts = 4): Curve {
  const waves = Array.from({ length: parts }, (_, j) => [j + 1, TAU * rng.next()] as const)
  const scale = 0.5 / Math.sqrt(parts)
  const n = 32 * parts
  const table = Float64Array.from({ length: n + 1 }, (_, i) => {
    const v = waves.reduce((sum, [k, p]) => sum + scale * Math.sin((TAU * k * i) / n + p), 0.5)
    return Math.min(1, Math.max(0, v))
  })
  return (t) => {
    const u = ((t / seconds) % 1) * n
    const i = Math.floor(u)
    return table[i]! + (table[i + 1]! - table[i]!) * (u - i)
  }
}

/** the layers summed, each brought to its level in dB of RMS */
export function blend(...layers: [x: Signal, db: number][]): Signal {
  const out = new Float64Array(layers[0]![0].length)
  for (const [x, db] of layers) mix(out, x, 1, 0, 10 ** (db / 20) / (rmsOf(x) || 1))
  return out
}

/** resonances side by side over a period */
export const through = (x: Signal, sr: number, modes: Mode[]): Signal =>
  around(
    x,
    (longer) => {
      const out = new Float64Array(longer.length)
      for (const [hz, q, gain] of modes) mix(out, svf(longer, sr, 'band', hz, q), sr, 0, gain)
      return out
    },
    sr / 2,
  )

/** steady noise with these resonances */
export const bed = (sr: number, rng: Random, seconds: number, modes: Mode[]): Signal =>
  through(noise(Math.round(seconds * sr), rng), sr, modes)

/** noise in one band whose centre moves */
export const moving = (sr: number, rng: Random, seconds: number, hz: Curve, q: number): Signal =>
  around(noise(Math.round(seconds * sr), rng), (longer) => svf(longer, sr, 'band', hz, q))

export const dull = (x: Signal, sr: number, hz: number): Signal =>
  around(x, (longer) => lowpass(lowpass(longer, sr, hz), sr, hz), sr / 2)

/**
 * Random impulses, `rate` a second where `density` is 1. Few are strong: their size is
 * u^`heavy`, as drop, grain and fracture energies are spread.
 */
export function dust(
  sr: number,
  rng: Random,
  seconds: number,
  rate: number,
  heavy: number,
  density?: Curve,
): Signal {
  const out = buffer(seconds, sr)
  for (let t = 0; ;) {
    t -= Math.log(1 - rng.next()) / rate
    const i = Math.round(t * sr)
    if (i >= out.length) return out
    const size = rng.next() ** heavy * (rng.next() < 0.5 ? -1 : 1)
    if (!density || rng.next() < density(t)) out[i] = out[i]! + size
  }
}

/** a burst of band noise */
export function puff(
  sr: number,
  rng: Random,
  hz: number,
  q: number,
  attack: number,
  tau: number,
): Signal {
  const x = noise(Math.round((attack + 6 * tau) * sr), rng)
  return shape(svf(x, sr, 'band', hz, q), sr, hit(attack, tau))
}

/**
 * An air bubble of radius `mm` in water: Minnaert's pitch, 3.26 m/s over the radius, damped by
 * heat and sound (van den Doel's fit), and rising by `rise` as it nears the surface.
 */
export function bubble(sr: number, mm: number, rise = 0.1): Signal {
  const r = mm / 1000
  const damp = 0.13 / r + 0.0072 * r ** -1.5
  const f = 3.26 / r
  return tone(
    Math.round((6 / damp) * sr),
    sr,
    (t) => f * (1 + rise * damp * t),
    hit(0.0008, 1 / damp),
  )
}

export function bubbles(
  sr: number,
  rng: Random,
  seconds: number,
  rate: number,
  [small, large]: [number, number],
  density?: Curve,
): Signal {
  const out = buffer(seconds, sr)
  for (let t = 0; ;) {
    t -= Math.log(1 - rng.next()) / rate
    if (t >= seconds) return out
    const mm = small * (large / small) ** (rng.next() ** 1.6)
    const gain = (0.15 + rng.next() ** 3) * (mm / large) ** 0.6
    const rise = rng.next() < 0.3 ? 0.18 : 0.03
    if (!density || rng.next() < density(t)) ring(out, bubble(sr, mm, rise), sr, t, gain)
  }
}

/** a room: eight damped delays that feed one another; `rt` seconds to fall by 60 dB */
export function room(
  x: Signal,
  sr: number,
  rt: number,
  damp: number,
  wet: number,
  size = 1,
): Signal {
  const lines = [0.0297, 0.0371, 0.0411, 0.0437, 0.0533, 0.0611, 0.0679, 0.0731].map((d) => ({
    delay: new Float64Array(Math.round(d * size * sr)),
    at: 0,
    low: 0,
    back: 10 ** ((-3 * d * size) / rt),
  }))
  const a = 1 - Math.exp((-TAU * Math.min(damp, sr * 0.45)) / sr)
  const out = new Float64Array(x.length)
  for (let i = 0; i < x.length; i++) {
    let sum = 0
    let tail = 0
    for (let j = 0; j < 8; j++) {
      const l = lines[j]!
      l.low += a * (l.delay[l.at]! * l.back - l.low)
      sum += l.low
      tail += j & 1 ? -l.low : l.low
    }
    for (let j = 0; j < 8; j++) {
      const l = lines[j]!
      l.delay[l.at] = x[i]! + l.low - sum / 4
      if (++l.at === l.delay.length) l.at = 0
    }
    out[i] = x[i]! + wet * tail
  }
  return out
}

/** `room` for a loop */
export const hall = (
  x: Signal,
  sr: number,
  rt: number,
  damp: number,
  wet: number,
  size = 1,
): Signal => around(x, (longer) => room(longer, sr, rt, damp, wet, size), 1.2 * rt * sr)

/** something struck: its modes and the short noise of the contact */
export function knock(
  sr: number,
  rng: Random,
  hz: number,
  tau: number,
  ratios: number[],
  click: number,
): Signal {
  const modes = ratios.map((r, j): [number, number, number] => [r, 0.8 ** j, tau / (1 + 0.5 * j)])
  const out = shape(partials(tau * 7, sr, hz, modes), sr, (t) => 1 - Math.exp(-t / 0.0006))
  return mix(out, puff(sr, rng, Math.min(9000, hz * 3), 0.7, 0.0005, 0.003), sr, 0, click)
}

export const STONE = [1, 1.72, 2.63, 3.91]
export const WOOD = [1, 1.62, 2.41, 3.3]
export const CHINA = [1, 1.63, 2.69, 4.1]
export const STEEL = [1, 1.51, 2.37, 3.62, 5.2]

/** a whistled note gliding through `hz` */
export function whistle(
  sr: number,
  seconds: number,
  hz: number[],
  amps = [1, 0.07],
  trill = 0,
  rate = 0,
): Signal {
  const last = hz.length - 1
  const pitch: Curve = (t) => {
    const p = Math.min(0.9999, t / seconds) * last
    const i = Math.floor(p)
    const u = p - i
    const glide = hz[i]! + (hz[i + 1]! - hz[i]!) * u * u * (3 - 2 * u)
    return glide * (1 + trill * Math.sin(TAU * rate * t))
  }
  return tone(Math.round(seconds * sr), sr, pitch, swell(seconds, 0.7), amps)
}

// ── voices ─────────────────────────────────────────────────────────────

export interface Voice {
  /** the middle of the speaking pitch, Hz */
  pitch: number
  /** formants × this: about 1 for men, 1.15 for women, 1.35 for children */
  tract: number
  /** the part of the time it speaks */
  busy: number
  /** syllables × this long, and the reach of their pitch: calls and shouts */
  stretch?: number
  swing?: number
}

const VOWELS = [
  [300, 2250],
  [480, 1950],
  [730, 1200],
  [500, 900],
  [340, 1000],
  [530, 1480],
  [660, 1700],
]

/**
 * One wordless talker: random vowels at speech rhythm, in phrases with pauses. A glottal pulse
 * (the derivative of Rosenberg's) goes through four formants; some syllables begin with a hiss.
 */
export function talker(sr: number, rng: Random, seconds: number, v: Voice): Signal {
  const { stretch = 1, swing = 0.2 } = v
  const rate = 200
  const n = Math.ceil(seconds * rate) + 2
  const line = (value: number) => new Float64Array(n).fill(value)
  const loud = line(0)
  const hiss = line(0)
  const hz = line(v.pitch)
  const low = line(520)
  const high = line(1500)
  let t = 0.05
  phrases: for (;;) {
    const count = 2 + Math.floor((9 * rng.next()) / stretch)
    const strength = between(rng, 0.6, 1)
    const from = t
    for (let s = 0; s < count; s++) {
      const length = between(rng, 0.1, 0.24) * stretch
      if (t + length + 0.2 > seconds) break phrases
      if (rng.next() < 0.3) {
        const edge = Math.round((t + 0.07) * rate)
        hiss.fill(between(rng, 0.3, 1) * strength, Math.round(t * rate), edge)
        t += 0.075
      }
      const [f1, f2] = VOWELS[Math.floor(rng.next() * VOWELS.length)]!
      const pitch = v.pitch * (1.1 - (0.2 * s) / count) * (1 + swing * (rng.next() * 2 - 0.8))
      const start = Math.round(t * rate)
      const end = Math.round((t + length) * rate)
      low.fill(f1!, start)
      high.fill(f2!, start)
      hz.fill(pitch, start)
      const level = strength * between(rng, 0.55, 1)
      const bend = between(rng, -0.28, 0.16)
      for (let i = start; i < end; i++) {
        const u = (i - start + 0.5) / (end - start)
        const arch = stretch > 1.5 ? swing * Math.sin(Math.PI * u) : 0
        loud[i] = level * Math.min(1, u / 0.2, (1 - u) / 0.35)
        hz[i] = pitch * (1 + bend * (u - 0.5) + arch)
      }
      t += length + (rng.next() < 0.3 ? 0.06 : 0.015)
    }
    t += ((t - from) * (1 - v.busy) * between(rng, 0.4, 1.6)) / v.busy + 0.12
  }
  const smooth = (x: Signal, a: number): Curve => {
    let y = x[0]!
    for (let i = 0; i < n; i++) x[i] = y += a * (x[i]! - y)
    return (at) => {
      const i = Math.floor(at * rate)
      return x[i]! + (x[i + 1]! - x[i]!) * (at * rate - i)
    }
  }
  const level = smooth(loud, 0.5)
  const pitch = smooth(hz, 0.2)
  const f1 = smooth(low, 0.25)
  const f2 = smooth(high, 0.25)
  const source = noise(Math.round(seconds * sr), rng)
  const sibilant = svf(source, sr, 'band', 4900 * Math.sqrt(v.tract), 1.3)
  let phase = 0
  for (let i = 0; i < source.length; i++) {
    const at = i / sr
    const u = phase / 0.62
    source[i] = level(at) * (u < 1 ? 2 * u - 3 * u * u + 0.05 * source[i]! : 0.01 * source[i]!)
    phase += pitch(at) / sr
    if (phase >= 1) phase -= 1
  }
  const out = svf(source, sr, 'band', (at) => f1(at) * v.tract, 5)
  mix(
    out,
    svf(source, sr, 'band', (at) => f2(at) * v.tract, 8),
    sr,
    0,
    1.2,
  )
  mix(out, svf(source, sr, 'band', 2650 * v.tract, 9), sr, 0, 0.9)
  mix(out, svf(source, sr, 'band', 3600 * v.tract, 9), sr, 0, 0.6)
  return mix(out, shape(sibilant, sr, smooth(hiss, 0.6)), sr, 0, 0.12)
}

/**
 * `count` talkers at different distances, and the same again further off and duller. Each voice
 * is heard at two places and times: its filters cost far more than the mixing, and among many
 * no one hears that they share a throat.
 */
export function babble(
  sr: number,
  rng: Random,
  seconds: number,
  count: number,
  pick: (j: number) => Voice,
): Signal {
  const near = buffer(seconds, sr)
  for (let j = 0; j < count / 2; j++) {
    const voice = talker(sr, rng, seconds, pick(j))
    const at = seconds * rng.next()
    ring(near, voice, sr, at, between(rng, 0.3, 1))
    ring(near, voice, sr, at + seconds * between(rng, 0.3, 0.7), between(rng, 0.3, 1))
  }
  const far = buffer(seconds, sr)
  for (const turn of [0.29, 0.53, 0.77]) ring(far, near, sr, seconds * turn)
  return mix(near, dull(far, sr, 1600), sr, 0, 0.4)
}

export const adults =
  (rng: Random, busy = 0.6) =>
  (j: number): Voice =>
    j % 2
      ? { pitch: between(rng, 175, 240), tract: 1.15, busy }
      : { pitch: between(rng, 95, 145), tract: 1, busy }

export const children =
  (rng: Random, busy: number, stretch = 1, swing = 0.3) =>
  (): Voice => ({
    pitch: between(rng, 260, 390),
    tract: between(rng, 1.25, 1.42),
    busy,
    stretch,
    swing,
  })
