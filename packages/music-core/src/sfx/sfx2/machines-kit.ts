// SPDX-License-Identifier: Apache-2.0
/**
 * Vehicles, tools and machines (docs/spec/sound-effects.md): engines are trains of combustion
 * pulses through exhaust resonances, things that pass are heard through a moving delay (the
 * Doppler shift comes from the geometry), and struck parts ring at their own modes.
 * Horns and sirens are generic: no country's official signal.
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
import type { Sfx1Category, Sfx1Module } from '../sfx1/types'

export type Curve = (t: number) => number
type Value = number | Curve
/** a resonance: Hz, Q, gain */
export type Peak = [number, number, number]
/** a struck mode: Hz, gain, decay time constant */
export type Mode = [number, number, number]

const curve = (v: Value): Curve => (typeof v === 'number' ? () => v : v)

/** `v` times `k`; a plain number stays one, which is much cheaper than a curve */
const scaled = (v: Value, k: number): Value => (typeof v === 'number' ? v * k : (t) => k * v(t))

/** straight lines through `[time, value]` points */
export const line =
  (...points: [number, number][]): Curve =>
  (t) => {
    let k = 0
    while (k < points.length && t >= points[k]![0]) k++
    const a = points[Math.max(0, k - 1)]!
    const b = points[Math.min(points.length - 1, k)]!
    return b[0] > a[0] ? a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]) : b[1]
  }

/** `x` at an RMS of `level` */
export function unit(x: Signal, level = 1): Signal {
  let sum = 0
  for (const v of x) sum += v * v
  const gain = sum > 0 ? level / Math.sqrt(sum / x.length) : 0
  return x.map((v) => v * gain)
}

/** soft saturation: `x` at an RMS of `drive` into tanh */
export const press = (x: Signal, drive: number): Signal => unit(x, drive).map(Math.tanh)

/** a struck sound's peak brought down into its body: `x` at a peak of `drive` into tanh */
export function punch(x: Signal, drive = 2.5): Signal {
  let top = 0
  for (const v of x) top = Math.max(top, Math.abs(v))
  return x.map((v) => Math.tanh((v * drive) / top))
}

export const times = (x: Signal, y: Signal): Signal => x.map((v, i) => v * y[i]!)

/**
 * One render's length, seeded randomness and, for a loop, its period. A loop is rendered from
 * `lead` seconds early and that much cut off: everything in it repeats with its length, so once
 * the filters (and the room) have settled the join is exact and needs no crossfade.
 */
export class Take {
  readonly n: number
  constructor(
    readonly sr: number,
    readonly rng: Random,
    readonly seconds: number,
    readonly loop = false,
    lead = 0,
  ) {
    this.n = Math.round((seconds + lead) * sr)
  }

  rand(from: number, to: number): number {
    return from + (to - from) * this.rng.next()
  }

  /** another length with the same randomness */
  part(seconds: number): Take {
    return new Take(this.sr, this.rng, seconds)
  }

  silence(): Signal {
    return buffer(this.n / this.sr, this.sr)
  }

  private wrap(f: Curve): Curve {
    return this.loop ? (t) => f(t % this.seconds) : f
  }

  /** the cycles of `f` in the take, and what makes them a multiple of `per` in a loop */
  private cycles(freq: Value, per: number): { count: number; scale: number } {
    let sum = 0
    if (this.loop && typeof freq === 'number') sum = freq * this.seconds
    else {
      // a loop needs the exact number, a one-shot only enough
      const f = curve(freq)
      const step = this.loop ? 1 : 32
      const n = Math.round(this.seconds * this.sr)
      for (let i = 0; i < n; i += step) sum += f(i / this.sr)
      sum *= step / this.sr
    }
    const count = this.loop ? Math.max(1, Math.round(sum / per)) * per : Math.ceil(sum) + 8
    return { count, scale: this.loop ? count / sum : 1 }
  }

  /** filtered noise at an RMS of 1 */
  hiss(mode: 'low' | 'band' | 'high', cutoff: Value, q?: number): Signal {
    const once = noise(Math.round(this.seconds * this.sr), this.rng)
    const white = Float64Array.from({ length: this.n }, (_, i) => once[i % once.length]!)
    return unit(
      svf(white, this.sr, mode, typeof cutoff === 'number' ? cutoff : this.wrap(cutoff), q),
    )
  }

  tone(freq: Value, amps: number[] = [1], amp: Value = 1): Signal {
    const f = this.wrap(curve(freq))
    const { scale } = this.cycles(freq, 1)
    return tone(this.n, this.sr, (t) => f(t) * scale, this.wrap(curve(amp)), amps)
  }

  shape(x: Signal, f: Curve): Signal {
    return shape(x, this.sr, this.loop ? this.wrap(f) : f)
  }

  /** impulses at `freq`, their heights from `pattern`, uneven by `rough` and `jitter` (shares) */
  train(freq: Value, pattern = [1], rough = 0, jitter = 0): Signal {
    const f = this.wrap(curve(freq))
    const { count, scale } = this.cycles(freq, pattern.length)
    const height = Array.from(
      { length: count },
      (_, k) => pattern[k % pattern.length]! * (1 + rough * this.rand(-1, 1)),
    )
    const late = Array.from({ length: count }, () => jitter * this.rng.next())
    const out = this.silence()
    let phase = 0
    let k = 0
    for (let i = 0; i < this.n; i++) {
      const step = (f(i / this.sr) * scale) / this.sr
      phase += step
      if (phase < 1) continue
      phase -= 1
      const at = i - phase / step + late[k % count]! / step
      const j = Math.max(0, Math.floor(at))
      const share = Math.max(0, at - j)
      const h = (height[k % count]! * this.sr) / 1000
      if (j + 1 < this.n) {
        out[j] = out[j]! + h * (1 - share)
        out[j + 1] = out[j + 1]! + h * share
      }
      k++
    }
    return out
  }

  filter(x: Signal, mode: 'low' | 'band' | 'high', cutoff: Value, q?: number): Signal {
    return svf(x, this.sr, mode, typeof cutoff === 'number' ? cutoff : this.wrap(cutoff), q)
  }

  peaks(x: Signal, list: Peak[], dry = 0): Signal {
    const out = x.map((v) => v * dry)
    for (const [f, q, g] of list) mix(out, svf(x, this.sr, 'band', f, q), this.sr, 0, g)
    return out
  }

  /** a short burst of noise around `f` */
  burst(f: number, q: number, attack: number, tau: number): Signal {
    const x = noise(Math.round((attack + 7 * tau) * this.sr), this.rng)
    return shape(svf(x, this.sr, 'band', f, q), this.sr, hit(attack, tau))
  }

  /** a struck part: its modes, and the contact as a burst of `click` around `f` */
  strike(modes: Mode[], f: number, click: number, tau = 0.003): Signal {
    const longest = Math.max(...modes.map((m) => m[2]), tau)
    const out = partials(
      7 * longest,
      this.sr,
      1,
      modes.map(([hz, g, d]) => [hz * this.rand(0.99, 1.01), g, d]),
    )
    return mix(out, this.burst(f, 0.8, 0.0005, tau), this.sr, 0, click * 2)
  }

  /** adds an event at `at`; in a loop also a period earlier (for its tail) and later */
  put(out: Signal, x: Signal, at: number, gain = 1): Signal {
    mix(out, x, this.sr, at, gain)
    if (!this.loop) return out
    const cut = Math.round((this.seconds - at) * this.sr)
    if (cut < x.length) mix(out, x.subarray(cut), this.sr, 0, gain)
    return mix(out, x, this.sr, at + this.seconds, gain)
  }

  /** a room or a street: four damped combs and two all-passes, `rt` seconds to −60 dB */
  room(x: Signal, rt: number, wet: number, damp = 3000): Signal {
    const sum = new Float64Array(x.length)
    for (const d of [0.0297, 0.0371, 0.0411, 0.0437]) {
      const len = Math.round(d * this.sr)
      const g = 10 ** ((-3 * d) / rt)
      const a = 1 - Math.exp((-2 * Math.PI * damp) / this.sr)
      const line = new Float64Array(len)
      let y = 0
      for (let i = 0; i < x.length; i++) {
        const old = line[i % len]!
        y += a * (old - y)
        line[i % len] = x[i]! + g * y
        sum[i] = sum[i]! + old * 0.25
      }
    }
    for (const d of [0.005, 0.0017]) {
      const len = Math.round(d * this.sr)
      const line = new Float64Array(len)
      for (let i = 0; i < x.length; i++) {
        const old = line[i % len]!
        const v = sum[i]! + 0.7 * old
        sum[i] = old - 0.7 * v
        line[i % len] = v
      }
    }
    return mix(x.slice(), sum, this.sr, 0, wet)
  }

  /**
   * What stands `near` metres from a road hears of `source` going by at `speed` m/s, nearest
   * at `at` seconds: the delay, the level and the air's damping all follow the distance.
   */
  pass(speed: number, near: number, at: number, source: (c: Take) => Signal): Signal {
    const far = (t: number) => Math.hypot(near, speed * (t - at))
    const lead = Math.max(far(0), far(this.seconds)) / 343
    const x = source(this.part(this.seconds + lead + 0.01))
    const out = this.silence()
    for (let i = 0; i < this.n; i++) {
      const d = far(i / this.sr)
      const p = i + (lead - d / 343) * this.sr
      const j = Math.floor(p)
      out[i] = ((x[j]! + (x[j + 1]! - x[j]!) * (p - j)) * near) / d
    }
    return svf(out, this.sr, 'low', (t) => 15000 / (1 + (far(t) - near) / 25), 0.6)
  }
}

export interface Engine {
  /** the cylinders' heights in firing order */
  pattern: number[]
  rough: number
  /** the pulses' upper corner: a silencer lowers it */
  soft: number
  body: Peak[]
  /** exhaust noise and valve clatter beside the pulses */
  air: number
  clatter: number
}

/** a piston engine firing at `fire` Hz */
export function engine(c: Take, fire: Value, e: Engine): Signal {
  const pulses = c.train(fire, e.pattern, e.rough, 0.04)
  const low = lowpass(lowpass(pulses, c.sr, e.soft), c.sr, e.soft)
  const x = unit(svf(low, c.sr, 'high', 28))
  mix(x, unit(times(low, c.hiss('low', 1800))), c.sr, 0, e.air)
  const out = unit(c.peaks(x, e.body, 0.5))
  const valves = lowpass(c.train(scaled(fire, 2), [1, 0.6, 0.8, 0.5], 0.3, 0.1), c.sr, 300)
  mix(out, unit(times(valves, c.hiss('band', 3200, 0.8))), c.sr, 0, e.clatter)
  return press(out, 0.6)
}

/** a horn's diaphragm: short pulses at `freq` through the horn's own resonances */
export function blare(c: Take, freq: Value, corner: number, body: Peak[]): Signal {
  const x = lowpass(lowpass(c.train(freq), c.sr, corner), c.sr, corner)
  return unit(c.peaks(svf(x, c.sr, 'high', 60), body, 0.4))
}

/** an electric motor: the hum of its turns, the whine of its teeth or bars, brush noise */
export function motor(c: Take, turn: Value, bars: number, whine: number, brush: number): Signal {
  const out = unit(c.tone(turn, [1, 0.6, 0.35, 0.3, 0.15, 0.1]))
  const teeth = c.tone(scaled(turn, bars), [1, 0.35, 0.15])
  mix(
    out,
    unit(
      times(
        teeth,
        c.tone(turn, [0.25]).map((v) => 1 + v),
      ),
    ),
    c.sr,
    0,
    whine,
  )
  return mix(out, c.hiss('band', 4200, 0.6), c.sr, 0, brush)
}

/** a bubble closing or a drop falling in: a short sine that rises */
export function drip(c: Take, f: number, tau: number): Signal {
  const p = c.part(7 * tau)
  return p.shape(
    p.tone((t) => f * (1 + (0.12 * t) / tau)),
    hit(0.0015, tau),
  )
}

/** wood or rope under load: stick and slip at `rate` through the plank's resonances */
export function creak(c: Take, seconds: number, rate: Curve, base: number): Signal {
  const p = c.part(seconds)
  const x = p.peaks(p.train(rate, [1, 0.7], 0.5, 0.3), [
    [base, 9, 1],
    [base * 2.3, 11, 0.8],
    [base * 4.1, 9, 0.5],
  ])
  return p.shape(unit(x), swell(seconds, 0.8))
}

/** one key, switch or lever: a contact and the shell around it */
export const clack = (c: Take, f: number, tau: number, click = 0.7): Signal =>
  c.strike(
    [
      [f, 0.5, tau],
      [f * 1.62, 0.3, tau * 0.7],
      [f * 2.71, 0.2, tau * 0.5],
    ],
    f * 2.2,
    click,
  )

/** a stage of a machine: `x` between `from` and `to` with soft ends */
export const between =
  (from: number, to: number, soft = 0.03): Curve =>
  (t) =>
    Math.max(0, Math.min(1, (t - from) / soft, (to - t) / soft))

export const CAR: Engine = {
  pattern: [1, 0.86, 0.95, 0.82],
  rough: 0.1,
  soft: 260,
  body: [
    [85, 2, 1],
    [190, 2.5, 0.8],
    [430, 3, 0.6],
    [900, 2, 0.4],
  ],
  air: 0.35,
  clatter: 0.12,
}

/** a row and its recipe; a loop is cut at `from` seconds, where its level is even */
export function sound(
  id: string,
  label: string,
  file: string,
  seconds: number,
  tags: string,
  make: (c: Take) => Signal,
  category: Sfx1Category = 'objects',
  from = 0.5,
): Sfx1Module {
  const loop = id.endsWith('-loop')
  return {
    info: {
      id,
      category,
      label,
      file: `${file}.wav`,
      seconds,
      loop,
      tags: tags.split(', '),
      author: 'Claude Opus 5.6 medium',
    },
    recipe: (sr, rng, length) => {
      const x = make(new Take(sr, rng, length, loop, loop ? from : 0))
      const start = Math.round(from * sr)
      return loop ? x.slice(start, start + Math.round(length * sr)) : x
    },
  }
}
