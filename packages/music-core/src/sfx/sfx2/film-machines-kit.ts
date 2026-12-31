// SPDX-License-Identifier: Apache-2.0
/** What the machines and vehicles of the films share, beside machines-kit.ts. */
import { hit, lowpass, mix, svf, type Signal } from '../dsp'
import type { Random } from '../../synth/prng'
import { between as draw, type Curve } from './kit'
import { times, unit, type Engine, type Peak, type Take } from './machines-kit'

/** adds `x × gain` from the start */
export const add = (out: Signal, x: Signal, gain = 1): Signal => mix(out, x, 1, 0, gain)

/** heard from inside a car: the shell keeps the treble out and answers in the low middle */
export function cabin(c: Take, x: Signal, corner: number): Signal {
  const y = lowpass(x, c.sr, corner)
  add(y, svf(x, c.sr, 'band', 105, 1.5), 0.5)
  add(y, svf(x, c.sr, 'band', 240, 2), 0.35)
  return c.room(y, 0.12, 0.25, 2000)
}

/** a level that wanders at up to `rate` Hz, `depth` of it */
export const unsteady = (c: Take, rate: number, depth: number): Signal =>
  c.hiss('low', rate).map((v) => Math.max(0.1, 1 + depth * v))

/** thin sheet metal giving way: a snap, and the sheet's own close, uneven modes */
export function buckle(c: Take, g: Random, f: number, tau: number, snap = 0.8): Signal {
  const ratios = [1, 1.47, 2.09, 2.56, 3.41, 4.8]
  return c.strike(
    ratios.map((r, k) => [
      f * r * draw(g, 0.94, 1.06),
      0.55 * draw(g, 0.5, 1),
      tau / (1 + k * 0.4),
    ]),
    f * 3.2,
    snap,
    0.003,
  )
}

/** a puff of gas or a wet slap: `peaks` name what it comes out of */
export function puff(c: Take, peaks: Peak[], attack: number, tau: number): Signal {
  const p = c.part(attack + 7 * tau)
  return p.shape(unit(p.peaks(p.hiss('low', 2400), peaks)), hit(attack, tau))
}

/** noise that beats with a train of pulses, as air does behind blades */
export const chopped = (c: Take, rate: number | Curve, air: Signal, corner: number): Signal =>
  unit(times(lowpass(c.train(rate, [1, 0.85, 0.95], 0.1, 0.05), c.sr, corner), air))

/** six cylinders that knock at every injection */
export const DIESEL: Engine = {
  pattern: [1, 0.78, 0.92, 0.82, 0.96, 0.74],
  rough: 0.12,
  soft: 340,
  body: [
    [72, 2, 1],
    [150, 2.5, 0.9],
    [330, 3, 0.8],
    [720, 2.5, 0.6],
    [1500, 2, 0.4],
  ],
  air: 0.3,
  clatter: 0.4,
}
