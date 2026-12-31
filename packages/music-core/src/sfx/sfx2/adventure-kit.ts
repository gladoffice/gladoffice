// SPDX-License-Identifier: Apache-2.0
/**
 * The bench of the adventure sounds (adventure.ts): blows on bodies with modes, creaks by
 * stick and slip, grains, moving air. Pitches and times come from a random generator of
 * their own, so a sound keeps its gestures at every sample rate. In a loop whatever passes
 * the end goes on at the start, and filters and room hear the loop twice.
 */
import type { Random } from '../../synth/prng'
import { buffer, lowpass, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import type { Sfx1Category, Sfx1Module } from '../sfx1/types'
import {
  between,
  bubble,
  burst,
  fork,
  level,
  room,
  soft,
  sound,
  struck,
  sweep,
  thump,
  type Curve,
  type Mode,
} from './people-sport-kit'

const TAU = 2 * Math.PI

/** decay rate (1/s) = support + π f × loss factor */
type Material = readonly [support: number, loss: number]
export const WOOD: Material = [16, 0.016]
export const STEEL: Material = [5, 0.0009]
/** iron that is held, laid on or leant against something */
export const IRON: Material = [24, 0.002]
export const STONE: Material = [45, 0.009]

export const BAR = [1, 2.756, 5.404, 8.933]
export const LUMP = [1, 1.37, 1.72, 2.18, 2.61, 3.3, 4.1, 5.2]
export const PLATE = [1, 1.59, 2.14, 2.65, 3.3, 4.1, 5.2, 6.7]

export const body = (
  f: number,
  ratios: readonly number[],
  [support, loss]: Material,
  tilt = 0.5,
): Mode[] => ratios.map((r) => [f * r, r ** -tilt, 1 / (support + Math.PI * f * r * loss)])

/** straight lines through `[time, value]` points */
export const line =
  (...points: [number, number][]): Curve =>
  (t) => {
    let [t0, v0] = points[0]!
    for (const [t1, v1] of points) {
      if (t < t1) return t1 > t0 ? v0 + ((v1 - v0) * Math.max(0, t - t0)) / (t1 - t0) : v1
      t0 = t1
      v0 = v1
    }
    return v0
  }

/** one push: 0 → 1 → 0 over `long` seconds, flatter as `power` gets smaller */
export const push =
  (long: number, power = 0.6): Curve =>
  (t) =>
    Math.sin(Math.PI * Math.min(1, Math.max(0, t / long))) ** power

export class Stage {
  out: Signal
  readonly n: number
  private readonly events: Random

  constructor(
    readonly sr: number,
    readonly rng: Random,
    readonly seconds: number,
    readonly loop: boolean,
  ) {
    this.events = fork(rng)
    this.out = buffer(seconds, sr)
    this.n = this.out.length
  }

  rand(a: number, b: number): number {
    return between(this.events, a, b)
  }

  put(x: Signal, at: number, gain = 1): void {
    mix(this.out, x, this.sr, at, gain)
    if (!this.loop) return
    const start = Math.round(at * this.sr)
    for (let i = Math.max(0, this.n - start); i < x.length; i++) {
      const j = (start + i) % this.n
      this.out[j] = this.out[j]! + x[i]! * gain
    }
  }

  /** a blow: a contact of `contact` seconds reaches the modes below about 1 / (2 × contact) */
  blow(at: number, gain: number, modes: readonly Mode[], contact = 0.0002, pitch = 1): void {
    const reached = modes.map(([f, a, tau]): Mode => {
      const place = this.rand(0.5, 1)
      return [f, (a * place) / (1 + (2 * f * pitch * contact) ** 2), tau]
    })
    this.put(struck(this.sr, reached, contact, pitch), at, gain)
  }

  thump(at: number, gain: number, from: number, to: number, tau: number, attack = 0.002): void {
    this.put(thump(this.sr, from, to, attack, tau), at, gain)
  }

  /** a burst of noise: crushed surface, spray, a slap of air */
  puff(at: number, gain: number, f: number, q: number, tau: number, attack = 0.0006): void {
    this.put(burst(this.sr, this.rng, f, q, attack, tau), at, gain)
  }

  /** moving air or friction for `long` seconds; `amp` and `f` count from `at` */
  air(at: number, gain: number, long: number, f: number | Curve, q: number, amp: Curve): void {
    this.put(sweep(this.sr, this.rng, long, f, q, amp), at, gain)
  }

  /** noise over the whole length; in a loop `f` and `amp` must repeat with it */
  bed(gain: number, f: number | Curve, q: number, amp: Curve = () => 1): void {
    if (!this.loop) return this.air(0, gain, this.seconds, f, q, amp)
    const twice = this.twice(noise(this.n, fork(this.rng)))
    const around = typeof f === 'number' ? f : (t: number) => f(t % this.seconds)
    const x = svf(twice, this.sr, 'band', around, q).slice(this.n)
    mix(this.out, shape(level(x, 0.58), this.sr, amp), this.sr, 0, gain)
  }

  /** a tone for `long` seconds */
  tone(at: number, gain: number, long: number, f: Curve, amp: Curve, amps = [1]): void {
    this.put(tone(Math.round(long * this.sr), this.sr, f, amp, amps), at, gain)
  }

  bubble(at: number, gain: number, f: number, tau: number): void {
    this.put(bubble(this.sr, f, tau), at, gain)
  }

  /** calls `event` at random moments, `rate(t)` a second on average */
  scatter(from: number, to: number, rate: Curve, event: (t: number) => void): void {
    let t = from
    for (;;) {
      t -= Math.log(1 - this.events.next()) / Math.max(1, rate(t))
      if (t >= to) return
      event(t)
    }
  }

  /** a cloud of tiny ringing contacts between two pitches: most are weak, a few strong */
  grains(
    from: number,
    to: number,
    gain: Curve,
    rate: Curve,
    [low, high]: readonly [number, number],
    tau: number,
  ): void {
    this.scatter(from, to, rate, (t) => {
      const f = low * (high / low) ** this.rand(0, 1)
      const g = gain(t) * this.rand(0, 1) ** 3
      this.put(struck(this.sr, [[f, 1, tau * this.rand(0.5, 1.5)]], 0.0001), t, g)
    })
  }

  /** stick and slip: `rate(t)` releases a second, uneven in time and size, through `modes` */
  creak(
    at: number,
    gain: number,
    long: number,
    rate: Curve,
    uneven: number,
    modes: readonly Mode[],
    load: Curve,
  ): void {
    const { sr } = this
    const x = buffer(long, sr)
    let t = 0.002
    while (t < long - 0.001) {
      const i = Math.floor(t * sr)
      const part = t * sr - i
      const a = load(t) * this.rand(1 - uneven, 1)
      x[i] = x[i]! + a * (1 - part)
      if (i + 1 < x.length) x[i + 1] = x[i + 1]! + a * part
      t += (1 + uneven * this.rand(-0.6, 0.6)) / rate(t)
    }
    const sum = buffer(long, sr)
    for (const [f, a, tau] of modes)
      if (f < sr * 0.42) mix(sum, svf(x, sr, 'band', f, Math.max(1, Math.PI * f * tau)), sr, 0, a)
    this.put(
      shape(level(sum), sr, (u) => Math.min(1, (long - u) / 0.02)),
      at,
      gain,
    )
  }

  /** a level that wanders round 1 at about `rate` Hz and repeats with the sound's length */
  flutter(rate: number, depth: number): Curve {
    const parts = Array.from({ length: 6 }, () => {
      const turns = Math.max(1, Math.round(rate * this.seconds * this.rand(0.5, 1.6)))
      return [(TAU * turns) / this.seconds, this.rand(0, TAU)] as const
    })
    // read from a table: a sum of sines for every sample would cost more than the sound
    const n = Math.ceil(rate * this.seconds * 40)
    const table = Float64Array.from({ length: n }, (_, i) => {
      let sum = 0
      for (const [w, p] of parts) sum += Math.sin((w * i * this.seconds) / n + p)
      return Math.max(0, 1 + depth * 0.58 * sum)
    })
    return (t) => {
      const x = (t / this.seconds) * n
      const i = Math.floor(x)
      const a = table[i % n]!
      return a + (table[(i + 1) % n]! - a) * (x - i)
    }
  }

  /** what hills, walls or woods send back: `[late, gain]` each, duller than the sound */
  echo(cutoff: number, ...list: [late: number, gain: number][]): void {
    const far = lowpass(lowpass(this.out, this.sr, cutoff), this.sr, cutoff)
    for (const [late, gain] of list) this.put(far, late, gain)
  }

  room(decay: number, gain: number, damping = 0.5): void {
    if (!this.loop) room(this.out, this.sr, decay, gain, damping)
    else this.out = room(this.twice(this.out), this.sr, decay, gain, damping).slice(this.n)
  }

  private twice(x: Signal): Signal {
    const y = new Float64Array(2 * x.length)
    y.set(x)
    y.set(x, x.length)
    return y
  }
}

/**
 * A sound of the group; its peaks are rounded by `press` so that blows keep some body. A loop
 * is cut open `from` seconds after its first beat, where it is even: a blow at the join clicks.
 */
export const scene = (
  category: Sfx1Category,
  id: string,
  label: string,
  seconds: number,
  tags: string,
  press: number,
  play: (s: Stage) => void,
  from = 0,
): Sfx1Module =>
  sound(category, id, label, seconds, tags.split(', '), (sr, rng, long) => {
    const s = new Stage(sr, rng, long, id.endsWith('-loop'))
    play(s)
    const x = soft(s.out, press)
    const cut = Math.round(from * sr)
    return cut ? Float64Array.from(x, (_, i) => x[(i + cut) % x.length]!) : x
  })
