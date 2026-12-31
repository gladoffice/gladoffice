// SPDX-License-Identifier: Apache-2.0
/**
 * What the sounds of devices, telephones and office tools share: a `Desk` is a machine's take
 * (machines-kit.ts) that collects its events in `out` and draws their pitches and times from a
 * generator of their own, so that they are the same at every sample rate.
 */
import { mulberry32, type Random } from '../../synth/prng'
import { hit, mix, noise, partials, shape, svf, type Signal } from '../dsp'
import type { Sfx1Category, Sfx1Module } from '../sfx1/types'
import {
  Take,
  line,
  motor,
  punch,
  sound,
  unit,
  type Curve,
  type Mode,
  type Peak,
} from './machines-kit'
import { room } from './percussion-kit'

/** 0 → 1 in `up` seconds, 1 → 0 in the last `down` of `length` */
export const arc = (length: number, up: number, down: number): Curve =>
  line([0, 0], [up, 1], [length - down, 1], [length, 0])

const modes =
  (...ratios: Mode[]) =>
  (f: number, tau: number): Mode[] =>
    ratios.map(([ratio, gain, share]) => [f * ratio, gain, tau * share])

/** a small moulded shell or lever: well damped */
export const plastic = modes([1, 0.8, 1], [1.58, 0.6, 0.75], [2.67, 0.45, 0.5], [4.3, 0.25, 0.35])

/** a steel strip, clip or lever held at one end */
export const steel = modes(
  [1, 0.5, 1],
  [1.83, 0.7, 0.8],
  [2.76, 0.6, 0.6],
  [4.41, 0.45, 0.45],
  [5.4, 0.3, 0.35],
)

/** a desk top, a panel or a stack of paper that takes a blow */
export const board = modes([1, 1, 1], [1.71, 0.7, 0.8], [2.93, 0.4, 0.55], [4.6, 0.2, 0.35])

export class Desk extends Take {
  readonly out: Signal
  private readonly events: Random

  constructor(c: Take) {
    super(c.sr, c.rng, c.seconds, c.loop, c.n / c.sr - c.seconds)
    this.events = mulberry32(Math.floor(c.rng.next() * 2 ** 32))
    this.out = this.silence()
  }

  override rand(from: number, to: number): number {
    return from + (to - from) * this.events.next()
  }

  add(x: Signal, at = 0, gain = 1) {
    this.put(this.out, x, at, gain)
  }

  /** a layer as long as the take itself */
  under(x: Signal, gain: number) {
    mix(this.out, x, this.sr, 0, gain)
  }

  /** noise through bands, RMS 1 */
  air(seconds: number, bands: Peak[]): Signal {
    return unit(this.peaks(noise(Math.max(8, Math.round(seconds * this.sr)), this.rng), bands))
  }

  /** something rubbed, blown or dragged for `seconds` */
  rub(at: number, seconds: number, gain: number, bands: Peak[], envelope: Curve) {
    this.add(shape(this.air(seconds, bands), this.sr, envelope), at, gain)
  }

  /** one band of noise that moves with `f` */
  sweep(at: number, seconds: number, gain: number, f: Curve, q: number, envelope: Curve) {
    const x = noise(Math.round(seconds * this.sr), this.rng)
    this.add(shape(unit(svf(x, this.sr, 'band', f, q)), this.sr, envelope), at, gain)
  }

  /** a contact or a crack: noise around `f` that dies in `tau` */
  snap(at: number, gain: number, f: number, q: number, tau: number, attack = 0.0005) {
    const x = this.air(attack + 7 * tau, [[f, q, 1]])
    this.add(shape(x, this.sr, hit(attack, tau)), at, gain)
  }

  ring(at: number, gain: number, list: Mode[], pitch = 1) {
    for (const mode of list) this.add(partials(8 * mode[2], this.sr, pitch, [mode]), at, gain)
  }

  /** a part struck: its modes and the noise of the contact, `click` strong around `f` */
  knock(at: number, gain: number, list: Mode[], f: number, click: number, tau = 0.0025) {
    this.ring(at, gain, list, this.rand(0.985, 1.015))
    this.snap(at, gain * click, f, 0.8, tau)
  }

  /** calls `at` at random moments, `rate(t)` a second on average */
  scatter(from: number, to: number, rate: Curve, at: (t: number) => void) {
    let t = from
    for (;;) {
      t -= Math.log(1 - this.events.next()) / Math.max(0.5, rate(t))
      if (t >= to) return
      at(t)
    }
  }

  /** stick and slip, or teeth meeting: uneven pulses, `rate(t)` a second, ringing in `bands` */
  slip(
    at: number,
    seconds: number,
    gain: number,
    rate: Curve,
    uneven: number,
    bands: Peak[],
    envelope: Curve,
  ) {
    const x = this.part(seconds).silence()
    for (let t = 0.001; t < seconds;) {
      // a pulse between two samples is shared by them, or an even rate would whistle
      const place = t * this.sr
      const i = Math.floor(place)
      const force = this.rand(1 - uneven, 1)
      if (i + 1 < x.length) {
        x[i] = x[i]! + force * (1 - (place - i))
        x[i + 1] = x[i + 1]! + force * (place - i)
      }
      t += (1 + uneven * this.rand(-0.5, 0.5)) / rate(t)
    }
    this.add(shape(unit(this.peaks(x, bands)), this.sr, envelope), at, gain)
  }

  /** fibres giving way: grains, `rate(t)` a second, around `f(t)` */
  tear(at: number, seconds: number, gain: number, rate: Curve, f: Curve) {
    this.scatter(0, seconds, rate, (t) => {
      const size = this.rand(0, 1) ** 3
      const centre = f(t) * this.rand(0.6, 1.6)
      this.snap(at + t, gain * (0.35 + size), centre, 1.3, 0.0008 + 0.0022 * size, 0.0002)
    })
  }

  /** an electric motor running for `seconds`: its turns, the whine of `bars` teeth, brushes */
  run(
    at: number,
    seconds: number,
    gain: number,
    turn: Curve,
    [bars, whine, brush]: Peak,
    envelope: Curve,
  ) {
    const x = unit(motor(this.part(seconds), turn, bars, whine, brush))
    this.add(shape(x, this.sr, envelope), at, gain)
  }

  /** the peaks rounded into the body, a room of `decay` seconds, and the end let die */
  done(drive: number, wet = 0.2, decay = 0.25, fade = 0.06): Signal {
    const x = room(this, punch(this.out, drive), decay, wet)
    if (this.loop) return x
    return shape(x, this.sr, (t) => Math.min(1, Math.max(0, (this.seconds - t) / fade)))
  }
}

export const device = (
  id: string,
  label: string,
  file: string,
  seconds: number,
  tags: string,
  make: (d: Desk) => Signal,
  category: Sfx1Category = 'objects',
): Sfx1Module => sound(id, label, file, seconds, tags, (c) => make(new Desk(c)), category)
