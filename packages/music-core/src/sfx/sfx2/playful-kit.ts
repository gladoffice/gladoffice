// SPDX-License-Identifier: Apache-2.0
/**
 * A small stage for the playful sounds (docs/spec/sound-effects.md): strikes, puffs of air,
 * tones and stick-slip trains put on a time line. Every helper takes one number from the
 * sound's own randomness, so the gestures are the same at every sample rate. In a loop,
 * what passes the end goes on at the start.
 */
import type { Random } from '../../synth/prng'
import { mix, shape, svf, tone, type Signal } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import type { Sfx1Category, Sfx1Module } from '../sfx1/types'
import {
  between,
  bounces,
  burst,
  fork,
  room,
  soft,
  struck,
  sweep,
  thump,
  type Curve,
  type Mode,
} from './people-sport-kit'

export const TAU = 2 * Math.PI
export const midi = (note: number) => 440 * 2 ** ((note - 69) / 12)

/** straight lines through the points [time, value] */
export const line =
  (...points: [number, number][]): Curve =>
  (t) => {
    let i = 1
    while (i < points.length - 1 && t > points[i]![0]) i++
    const [t0, v0] = points[i - 1]!
    const [t1, v1] = points[i]!
    return v0 + (v1 - v0) * Math.min(1, Math.max(0, (t - t0) / (t1 - t0)))
  }

/** modes on `ratios` of `f`: the higher ones weaker and dying sooner */
export const body = (f: number, ratios: number[], tau: number, fall = 0.6, tilt = 0.5): Mode[] =>
  ratios.map((r) => [f * r, r ** -tilt, tau * r ** -fall])

/** a free bar */
export const BAR = [1, 2.756, 5.404, 8.933]
/** a rod held at one end */
export const ROD = [1, 6.267, 17.55]
/** a chunky wooden block */
export const BLOCK = [1, 1.62, 2.35, 3.7, 5.2]
/** a thin plate or shell */
export const SHELL = [1, 1.47, 2.09, 2.56, 3.39, 4.2, 5.6]
/** a wooden floor or table top */
export const BOARD = body(105, [1, 1.7, 2.6, 4.1], 0.028)

export const harmonics = (n: number, roll: number) =>
  Array.from({ length: n }, (_, i) => (i + 1) ** -roll)

export class Stage {
  out: Signal

  constructor(
    readonly sr: number,
    readonly rng: Random,
    readonly s: number,
    readonly loop: boolean,
  ) {
    this.out = new Float64Array(Math.round(s * sr))
  }

  between(a: number, b: number) {
    return between(this.rng, a, b)
  }

  add(x: Signal, at: number, gain = 1) {
    if (!this.loop) return void mix(this.out, x, this.sr, at, gain)
    const n = this.out.length
    const from = Math.round(at * this.sr) + n
    for (let i = 0; i < x.length; i++) {
      const j = (from + i) % n
      this.out[j] = this.out[j]! + x[i]! * gain
    }
  }

  strike(at: number, gain: number, modes: Mode[], contact = 0.0002, pitch = 1) {
    this.add(struck(this.sr, modes, contact, pitch), at, gain)
  }

  puff(at: number, gain: number, f: number, q: number, tau: number, attack = 0.0005) {
    this.add(burst(this.sr, this.rng, f, q, attack, tau), at, gain * 0.35)
  }

  thump(at: number, gain: number, from: number, to: number, tau: number, attack = 0.002) {
    this.add(thump(this.sr, from, to, attack, tau), at, gain)
  }

  air(at: number, gain: number, s: number, f: number | Curve, q: number, amp: Curve) {
    this.add(sweep(this.sr, this.rng, s, f, q, amp), at, gain * 0.35)
  }

  /** a loop's steady bed of noise; `amp` repeats with the loop */
  bed(gain: number, f: number, q: number, amp: Curve = () => 1) {
    const x = sweep(this.sr, this.rng, this.s + LOOP_FADE, f, q, () => 1)
    this.add(shape(seamless(x, this.sr, this.s), this.sr, amp), 0, gain * 0.35)
  }

  sing(at: number, gain: number, s: number, f: Curve, amp: Curve, parts: number[] = [1]) {
    this.add(tone(Math.round(s * this.sr), this.sr, f, amp, parts), at, gain)
  }

  /** impulses `rate` times a second, their gaps uneven by `jitter`: gears, stick and slip */
  slips(s: number, rate: Curve, jitter: number, amp: Curve = () => 1) {
    const rng = fork(this.rng)
    const x = new Float64Array(Math.round(s * this.sr))
    for (let t = 0; t < s; t += (1 + jitter * between(rng, -1, 1)) / rate(t))
      this.impulse(x, t, amp(t) * between(rng, 0.7, 1))
    return x
  }

  /** impulses at random moments, `rate` a second on average: grit, beads, crumbs */
  grit(s: number, rate: Curve, amp: Curve = () => 1) {
    const rng = fork(this.rng)
    const x = new Float64Array(Math.round(s * this.sr))
    for (let t = 0; ; ) {
      t -= Math.log(1 - rng.next()) / Math.max(1, rate(t))
      if (t >= s) return x
      this.impulse(x, t, amp(t) * between(rng, 0.15, 1) ** 2 * (rng.next() < 0.5 ? -1 : 1))
    }
  }

  /** shared between two samples, so that a fast train keeps its pitch */
  private impulse(x: Signal, t: number, v: number) {
    const at = t * this.sr
    const i = Math.floor(at)
    if (i + 1 >= x.length) return
    x[i] = x[i]! + v * (1 - at + i)
    x[i + 1] = x[i + 1]! + v * (at - i)
  }

  /** a body driven by impulses: each one sets its modes ringing */
  drive(at: number, gain: number, x: Signal, modes: Mode[]) {
    const long = Math.max(...modes.map((m) => m[2])) * 7
    const out = new Float64Array(x.length + Math.round(long * this.sr))
    for (const [f, amp, tau] of modes) {
      if (f > this.sr * 0.45) continue
      const r = Math.exp(-1 / (tau * this.sr))
      const w = (TAU * f) / this.sr
      const [b, a1, a2] = [amp * r * Math.sin(w), 2 * r * Math.cos(w), -r * r]
      let y1 = 0
      let y2 = 0
      for (let i = 1; i < out.length; i++) {
        const y = a1 * y1 + a2 * y2 + b * (x[i - 1] ?? 0)
        out[i] = out[i]! + y
        y2 = y1
        y1 = y
      }
    }
    this.add(out, at, gain)
  }

  /** a dropped thing: `land` at every bounce with its strength */
  drop(at: number, gap: number, keep: number, count: number, land: (t: number, v: number) => void) {
    for (const [t, v] of bounces(this.rng, gap, keep, count)) land(at + t, v)
  }

  /** the vowel of all that has sounded so far: a resonance that moves */
  mouth(f: Curve, q: number, dry = 0.3) {
    const x = this.out
    this.out = svf(x, this.sr, 'band', f, q)
    mix(this.out, svf(x, this.sr, 'low', 500), this.sr, 0, dry)
  }

  /** the room, then the peaks rounded by `press` so that short sounds keep their loudness */
  end(decay: number, wet: number, press = 1.6): Signal {
    const n = this.out.length
    if (!this.loop) return soft(room(this.out, this.sr, decay, wet), press)
    // the room hears a loop twice and the second pass is kept: its tail runs round
    const two = new Float64Array(2 * n)
    two.set(this.out)
    two.set(this.out, n)
    return soft(room(two, this.sr, decay, wet).slice(n), press)
  }
}

export const sound = (
  category: Sfx1Category,
  id: string,
  label: string,
  file: string,
  seconds: number,
  tags: string,
  play: (b: Stage) => Signal,
): Sfx1Module => {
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
    recipe: (sr, rng, s) => play(new Stage(sr, rng, s, loop)),
  }
}
