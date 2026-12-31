// SPDX-License-Identifier: Apache-2.0
/**
 * What the stings share: struck, plucked, blown and bowed sources, noise grains, resonances and
 * a small room, all from one render's rate, length and seeded randomness.
 */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, partials, shape, svf, swell, tone, type Signal } from '../dsp'
import type { Sfx1Category, Sfx1Module } from '../sfx1/types'
import { fork } from './ui-games-kit'

export type Curve = (t: number) => number
/** ratio, level, decay (seconds) */
export type Mode = [number, number, number]

export const TAU = 2 * Math.PI
export const midi = (note: number) => 440 * 2 ** ((note - 69) / 12)
/** a glide from a to b over `length` seconds, equal steps in pitch */
export const glide =
  (a: number, b: number, length: number, bend = 1): Curve =>
  (t) =>
    a * (b / a) ** (Math.min(1, t / length) ** bend)
/** on for `length` seconds with rounded ends: `a` in, `r` out */
export const held =
  (length: number, a: number, r: number): Curve =>
  (t) =>
    t >= length
      ? 0
      : Math.sin((Math.PI / 2) * Math.min(1, t / a)) *
        Math.sin((Math.PI / 2) * Math.min(1, (length - t) / r))
/** n harmonics falling as k^−roll; `pos` is where a string is plucked, as a part of its length */
export const harmonics = (n: number, roll: number, pos = 0) =>
  Array.from(
    { length: n },
    (_, i) => (i + 1) ** -roll * (pos ? Math.sin(Math.PI * pos * (i + 1)) : 1),
  )

/** a free bar: glockenspiel, chime tube, small metal */
const BAR: Mode[] = [
  [1, 1, 0.5],
  [2.756, 0.35, 0.22],
  [5.404, 0.16, 0.1],
  [8.933, 0.06, 0.05],
]

/** one render: the rate, the seeded randomness and the length, with the shared sources */
export class Kit {
  constructor(
    readonly sr: number,
    readonly rng: Random,
    readonly s: number,
  ) {}

  /**
   * The same render with a generator of its own, for noise: how much noise is drawn depends on
   * the sample rate, and events drawn after it would fall differently at each rate.
   */
  apart() {
    return new Kit(this.sr, fork(this.rng), this.s)
  }

  between(a: number, b: number) {
    return a + (b - a) * this.rng.next()
  }

  buf(s = this.s) {
    return buffer(s, this.sr)
  }

  add(out: Signal, x: Signal, at = 0, gain = 1) {
    return mix(out, x, this.sr, at, gain)
  }

  /** `add` for a loop: what passes the end goes on at the start */
  around(out: Signal, x: Signal, at: number, gain = 1) {
    const from = Math.round(at * this.sr)
    for (let i = 0; i < x.length; i++) {
      const j = (from + i) % out.length
      out[j] = out[j]! + x[i]! * gain
    }
    return out
  }

  /** a note cut off before it has died away would click: its last moment is faded */
  private close(x: Signal) {
    const n = x.length
    const fade = Math.min(Math.round(0.05 * this.sr), n >> 2)
    if (n < Math.round(this.s * this.sr))
      for (let i = 1; i <= fade; i++) x[n - i] = (x[n - i]! * i) / fade
    return x
  }

  /** a drawn envelope, worked out every 8 samples; `hit` keeps its own exact one */
  private envelope(x: Signal, amp: Curve) {
    if ('tau' in amp) return shape(x, this.sr, amp)
    let from = amp(0)
    for (let i = 0; i < x.length; i += 8) {
      const to = amp((i + 8) / this.sr)
      for (let j = 0; j < 8 && i + j < x.length; j++)
        x[i + j] = x[i + j]! * (from + ((to - from) * j) / 8)
      from = to
    }
    return x
  }

  tone(s: number, f: number | Curve, amp: Curve, amps?: number[]) {
    const x = tone(
      Math.round(s * this.sr),
      this.sr,
      typeof f === 'number' ? () => f : f,
      hit(0, 1e9),
      amps,
    )
    return this.close(this.envelope(x, amp))
  }

  hiss(s: number, mode: 'low' | 'band' | 'high', fc: number | Curve, q: number, amp: Curve) {
    const x = svf(noise(Math.round(s * this.sr), this.rng), this.sr, mode, fc, q)
    return this.close(this.envelope(x, amp))
  }

  modes(s: number, f: number, list: Mode[], slower = 1) {
    const slowed = list.map(([ratio, amp, tau]): Mode => [ratio, amp, tau * slower])
    return this.close(partials(s, this.sr, f, slowed))
  }

  /** `n` inharmonic modes between two frequencies, the higher ones dying first: plate metal */
  metal(s: number, lo: number, hi: number, n: number, tau: number) {
    return this.modes(
      s,
      lo,
      Array.from({ length: n }, (_, i): Mode => {
        const ratio = (hi / lo) ** ((i + this.rng.next()) / n)
        return [ratio, this.between(0.3, 1) / Math.sqrt(n), tau * ratio ** -0.45]
      }),
    )
  }

  pluck(s: number, f: number, tau: number, pos = 0.2, roll = 1.2) {
    const list = harmonics(14, roll, pos).map((amp, i): Mode => [i + 1, amp, tau / (i + 1) ** 0.7])
    return this.modes(s, f, list)
  }

  /** noise grains: impulses at `rate(t)` per second, each dying with `tau` */
  grains(s: number, rate: Curve, tau: number) {
    const out = this.buf(s)
    const k = Math.exp(-1 / (tau * this.sr))
    let level = 0
    for (let i = 0; i < out.length; i++) {
      if (this.rng.next() < rate(i / this.sr) / this.sr) level += this.rng.next() ** 2
      out[i] = level * (this.rng.next() * 2 - 1)
      level *= k
    }
    return out
  }

  /** stick and slip: single impulses at `rate(t)` per second, unevenly spaced by `jitter` */
  slips(s: number, rate: Curve, jitter: number) {
    const out = this.buf(s)
    let t = 0
    while (t < s) {
      const i = Math.floor(t * this.sr)
      if (i < out.length) out[i] = this.between(0.5, 1)
      t += (1 + jitter * this.between(-1, 1)) / rate(t)
    }
    return out
  }

  /** parallel resonances: frequency, Q, level */
  resonate(x: Signal, list: [number, number, number][]) {
    const out = new Float64Array(x.length)
    for (const [f, q, g] of list) mix(out, svf(x, this.sr, 'band', f, q), this.sr, 0, g)
    return out
  }

  /** a slow random curve around 0, at most about ±1; whole cycles in the sound, so it loops */
  wander(from: number, to: number): Curve {
    const parts = [0, 1, 2, 3].map(() => {
      const cycles = Math.max(1, Math.round(this.between(from, to) * this.s))
      return [(TAU * cycles) / this.s, this.between(0, TAU)] as const
    })
    // read from a table: envelopes and filters ask for it at every step
    const rate = 1000
    const table = Float64Array.from(
      { length: Math.ceil(this.s * rate) + 1 },
      (_, i) => parts.reduce((sum, [w, p]) => sum + Math.sin((w * i) / rate + p), 0) / 2.6,
    )
    return (t) => {
      const x = (t % this.s) * rate
      const i = Math.floor(x)
      return table[i]! + (table[i + 1]! - table[i]!) * (x - i)
    }
  }

  /** a room: four damped combs and two all-passes (Schroeder); a loop's tail wraps round */
  room(x: Signal, wet: number, t60: number, dark = 4000, loop = false) {
    const n = x.length
    const sum = new Float64Array(n)
    const a = 1 - Math.exp((-TAU * dark) / this.sr)
    const passes = loop ? 2 : 1
    for (const d of [0.0297, 0.0371, 0.0411, 0.0437]) {
      const line = new Float64Array(Math.round(d * this.sr))
      const g = 10 ** ((-3 * d) / t60)
      let damp = 0
      for (let i = 0; i < n * passes; i++) {
        const j = i % line.length
        const y = line[j]!
        damp += a * (y - damp)
        line[j] = x[i % n]! + g * damp
        if (i >= n * (passes - 1)) sum[i % n] = sum[i % n]! + y * 0.35
      }
    }
    let y = sum
    for (const d of [0.005, 0.0017]) {
      const line = new Float64Array(Math.round(d * this.sr))
      const next = new Float64Array(n)
      // a loop's all-pass first runs over the end of the sound, until its state has settled
      const before = loop ? 10 * line.length : 0
      for (let i = -before; i < n; i++) {
        const j = (i + before) % line.length
        const v = line[j]!
        const u = y[(i + n) % n]! - 0.6 * v
        line[j] = u
        if (i >= 0) next[i] = v + 0.6 * u
      }
      y = next
    }
    return mix(x.slice(), y, this.sr, 0, wet)
  }

  /** soft saturation, for sounds that overload the ear or the skin of a drum */
  drive(x: Signal, amount: number) {
    let peak = 1e-9
    for (const v of x) peak = Math.max(peak, Math.abs(v))
    return x.map((v) => Math.tanh((amount * v) / peak))
  }

  /** a lip-blown note: it scoops into pitch and its spectrum opens with the breath */
  brass(s: number, f: number, bright = 1, vibrato = 0.004) {
    const phase = this.between(0, TAU)
    const x = this.tone(
      s,
      (t) =>
        f *
        (1 - 0.02 * Math.exp(-t / 0.018)) *
        (1 + vibrato * Math.min(1, t / 0.4) * Math.sin(TAU * 5.3 * t + phase)),
      (t) => held(s, 0.022, Math.min(0.12, s * 0.4))(t) * (0.75 + 0.25 * Math.exp(-t / 0.09)),
      harmonics(18, 0.75),
    )
    const open = (t: number) =>
      f * 1.2 + 2600 * bright * (1 - Math.exp(-t / 0.03)) * (0.55 + 0.45 * Math.exp(-t / 0.2))
    return svf(x, this.sr, 'low', open, 0.8)
  }

  /** a bowed or synthesizer section: detuned saws */
  saws(s: number, f: number, amp: Curve, voices = 3, spread = 0.004, n = 22) {
    const out = this.buf(s)
    for (let v = 0; v < voices; v++) {
      const detuned = f * (1 + spread * (voices > 1 ? (2 * v) / (voices - 1) - 1 : 0))
      const phase = this.between(0, TAU)
      const f1 = (t: number) => detuned * (1 + 0.002 * Math.sin(TAU * 5 * t + phase))
      this.add(out, this.tone(s, f1, amp, harmonics(n, 1)), 0, 1 / voices)
    }
    return out
  }

  /** a stiff string struck by felt: stretched partials, a fast and a slow decay */
  piano(s: number, f: number) {
    const list: Mode[] = []
    for (let k = 1; k <= 14; k++) {
      const ratio = k * Math.sqrt(1 + 0.0004 * k * k)
      const amp = k ** -1.25 * Math.abs(Math.sin((Math.PI * k) / 7.6))
      list.push([ratio, amp, (0.45 * (260 / f) ** 0.5) / k ** 0.6])
      list.push([ratio * 1.0006, amp * 0.45, (1.9 * (260 / f) ** 0.5) / k ** 0.8])
    }
    const out = this.modes(s, f, list)
    this.add(out, this.hiss(0.05, 'band', 900, 0.8, hit(0.001, 0.008)), 0, 0.25)
    return shape(out, this.sr, (t) => Math.min(1, t / 0.003))
  }

  kick() {
    const out = this.tone(0.4, (t) => 50 + 110 * Math.exp(-t / 0.028), hit(0.001, 0.11), [1, 0.2])
    return this.add(out, this.hiss(0.03, 'band', 2600, 0.8, hit(0.0005, 0.004)), 0, 0.5)
  }

  snare() {
    const out = this.tone(0.3, (t) => 185 + 60 * Math.exp(-t / 0.012), hit(0.001, 0.045), [1, 0.4])
    return this.add(out, this.hiss(0.3, 'high', 1500, 0.8, hit(0.001, 0.065)), 0, 0.75)
  }

  /** a drum skin: the pitch falls as the tension relaxes; 1.59 and 2.14 are a membrane's modes */
  drum(f: number, tau: number, slap = 0.35) {
    const s = tau * 5
    const bend = (t: number) => 1 + 0.25 * Math.exp(-t / 0.03)
    const out = this.tone(s, (t) => f * bend(t), hit(0.0015, tau))
    this.add(
      out,
      this.tone(s, (t) => f * 1.59 * bend(t), hit(0.001, tau * 0.45)),
      0,
      0.45,
    )
    this.add(
      out,
      this.tone(s, (t) => f * 2.14 * bend(t), hit(0.001, tau * 0.3)),
      0,
      0.3,
    )
    return this.add(out, this.hiss(0.06, 'band', f * 9, 0.7, hit(0.0008, 0.01)), 0, slap)
  }

  crash(s: number, tau: number, lo = 420) {
    const out = this.metal(s, lo, 11_000, 44, tau)
    const wash = (t: number) =>
      (1 - Math.exp(-t / 0.004)) *
      (0.6 * Math.exp(-t / (tau * 0.7)) + 0.6 * Math.exp(-t / (tau * 0.15)))
    return this.add(out, this.hiss(s, 'high', 3800, 0.7, wash), 0, 0.55)
  }

  /** an air bubble in liquid: a sine that rises as the bubble nears the surface (Minnaert) */
  bubble(f: number, rise = 0.6) {
    const tau = 9 / f
    return this.tone(
      tau * 6,
      (t) => f * (1 + (rise * t) / (tau * 3)),
      hit(tau * 0.15, tau),
      [1, 0.06],
    )
  }

  bell(s: number, f: number, slower = 1) {
    return this.modes(s, f, BAR, slower)
  }
}

export function sound(
  id: string,
  label: string,
  file: string,
  category: Sfx1Category,
  seconds: number,
  tags: string,
  play: (k: Kit) => Signal,
): Sfx1Module {
  return {
    info: {
      id,
      category,
      label,
      file: `${file}.wav`,
      seconds,
      loop: id.endsWith('-loop'),
      tags: tags.split(', '),
      author: 'Claude Opus 5.6 medium',
    },
    recipe: (sr, rng, s) => play(new Kit(sr, rng, s)),
  }
}
