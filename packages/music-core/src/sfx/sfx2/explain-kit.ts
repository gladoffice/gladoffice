// SPDX-License-Identifier: Apache-2.0
/**
 * What the sounds for explainer films share (explain.ts, explain-screen.ts): one render with
 * its events, bodies from a shape's mode ratios and a material's losses, friction as single
 * grains or as stick and slip, and a soft tuned bar for what moves on a screen. Pitches and
 * times come from the render's own generator, noise from forks of it (people-sport-kit.ts),
 * so a sound keeps its gestures at every sample rate.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, shape, svf, tone, type Signal } from '../dsp'
import type { Sfx1Category, Sfx1Module } from '../sfx1/types'
import {
  between,
  burst,
  level,
  ramp,
  room,
  soft,
  sound,
  struck,
  sweep,
  thump,
  type Curve,
  type Mode,
} from './people-sport-kit'

/** decay rate (1/s) = support + π f × loss factor */
type Material = readonly [support: number, loss: number]
export const WOOD: Material = [30, 0.018]
export const CARD: Material = [60, 0.05]
export const PLASTIC: Material = [50, 0.022]
export const STEEL: Material = [9, 0.0012]
export const CHINA: Material = [22, 0.0035]

export const BAR = [1, 2.756, 5.404, 8.933]
/** a flat piece, free at its edges */
export const DISC = [1, 1.73, 2.33, 3.91, 4.11, 6.3, 6.71]
/** a solid piece: close, uneven modes */
export const LUMP = [1, 1.37, 1.86, 2.61, 3.3, 4.6, 6.1]

export const body = (
  f: number,
  ratios: readonly number[],
  [support, loss]: Material,
  tilt = 0.5,
): Mode[] => ratios.map((r) => [f * r, r ** -tilt / 2, 1 / (support + Math.PI * f * r * loss)])

export const midi = (note: number) => 440 * 2 ** ((note - 69) / 12)

/** `[time, value]` points joined by cosine arcs */
export const path =
  (...points: (readonly [number, number])[]): Curve =>
  (t) => {
    let value = points[0]![1]
    for (let k = 1; k < points.length; k++) {
      const [from, to] = [points[k - 1]!, points[k]!]
      value += (to[1] - from[1]) * ramp(t, from[0], to[0])
    }
    return value
  }

/** on between two moments, with edges of `edge` seconds */
export const span =
  (from: number, to: number, edge: number): Curve =>
  (t) =>
    ramp(t, from, from + edge) * (1 - ramp(t, to - edge, to))

/** a resonance: Hz, Q, gain */
type Peak = readonly [number, number, number]

export class Scene {
  readonly out: Signal
  constructor(
    readonly sr: number,
    readonly rng: Random,
    readonly seconds: number,
  ) {
    this.out = buffer(seconds, sr)
  }

  pick(a: number, b: number) {
    return between(this.rng, a, b)
  }

  add(x: Signal, at: number, gain = 1) {
    mix(this.out, x, this.sr, at, gain)
  }

  /** a blow on a body: `contact` seconds of softness take its upper modes away */
  strike(at: number, gain: number, modes: Mode[], contact = 0.0003, pitch = 1) {
    this.add(struck(this.sr, modes, contact, pitch), at, gain)
  }

  puff(at: number, gain: number, f: number, q: number, tau: number, attack = 0.0008) {
    this.add(burst(this.sr, this.rng, f, q, attack, tau), at, gain)
  }

  /** a table or a floor that gives way under the blow */
  thud(at: number, gain: number, from: number, to: number, tau: number) {
    this.add(thump(this.sr, from, to, 0.002, tau), at, gain)
  }

  air(at: number, gain: number, seconds: number, f: number | Curve, q: number, amp: Curve) {
    this.add(sweep(this.sr, this.rng, seconds, f, q, amp), at, gain)
  }

  tone(at: number, gain: number, seconds: number, f: Curve, amp: Curve, amps = [1, 0.25, 0.08]) {
    this.add(tone(Math.round(seconds * this.sr), this.sr, f, amp, amps), at, gain)
  }

  /** a tuned bar under a soft mallet */
  note(at: number, gain: number, pitch: number, tau: number, contact = 0.0012) {
    const f = midi(pitch)
    const modes: Mode[] = [
      [f, 1, tau],
      [f * 2, 0.16, tau * 0.6],
      [f * 3.98, 0.2, tau * 0.25],
      [f * 9.6, 0.05, tau * 0.1],
    ]
    this.strike(at, gain, modes, contact)
  }

  /**
   * Single releases, `rate(t)` a second, through resonances, at an RMS of `gain` × `amp`:
   * `uneven` 1 gives the crumbs and fibres under a tip, near 0 the pitch of stick and slip.
   */
  rub(
    at: number,
    gain: number,
    seconds: number,
    rate: Curve,
    uneven: number,
    peaks: readonly Peak[],
    amp: Curve,
  ) {
    const { sr } = this
    const x = buffer(seconds, sr)
    const loose = uneven > 0.5
    let t = 0.001
    while (t < seconds - 0.001) {
      const i = Math.floor(t * sr)
      const part = t * sr - i
      const sign = loose && this.pick(0, 1) < 0.5 ? -1 : 1
      const force = sign * this.pick(1 - uneven, 1) ** 2
      x[i] = x[i]! + force * (1 - part)
      x[i + 1] = x[i + 1]! + force * part
      const gap = loose ? -Math.log(1 - this.pick(0, 0.999)) : 1 + uneven * this.pick(-1, 1)
      t += gap / rate(t)
    }
    const heard = buffer(seconds, sr)
    for (const [f, q, g] of peaks) mix(heard, level(svf(x, sr, 'band', f, q)), sr, 0, g)
    // rounded: a few strong releases would stand out of the stroke as knocks
    const even = level(heard).map((v) => Math.tanh(v / 1.5))
    this.add(shape(even, sr, amp), at, gain)
  }

  /** a room, rounded peaks (a dry knock is all peak and would come out too quiet), a clean end */
  close(decay: number, wet: number, drive: number, fade = 0.08): Signal {
    const { out, sr, seconds } = this
    room(out, sr, decay, wet)
    soft(out, drive)
    return shape(out, sr, (t) => 1 - ramp(t, seconds - fade, seconds))
  }
}

export const scene = (
  category: Sfx1Category,
  id: string,
  label: string,
  seconds: number,
  tags: string,
  play: (s: Scene) => Signal,
): Sfx1Module =>
  sound(category, id, label, seconds, tags.split(', '), (sr, rng, length) =>
    play(new Scene(sr, rng, length)),
  )
