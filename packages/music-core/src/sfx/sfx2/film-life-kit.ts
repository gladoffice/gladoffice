// SPDX-License-Identifier: Apache-2.0
/** What the films' living sounds share: friction that is made of grains, and scattered events. */
import type { Random } from '../../synth/prng'
import { hit, mix, noise, shape, svf, type Signal } from '../dsp'
import { fork, level, struck, sweep, type Curve, type Mode } from './kit'

/** a level that moves about `rate` times a second between 1 − depth and 1 */
export function grain(rng: Random, seconds: number, rate: number, depth: number): Curve {
  const own = fork(rng)
  const steps = Float64Array.from({ length: Math.ceil(seconds * rate) + 2 }, () => own.next())
  return (t) => {
    const x = Math.max(0, t * rate)
    const i = Math.min(steps.length - 2, Math.floor(x))
    return 1 - depth * (steps[i]! + (steps[i + 1]! - steps[i]!) * Math.min(1, x - i))
  }
}

/** one stroke of something rough: a moving band of noise, broken into grains */
export function rub(
  sr: number,
  rng: Random,
  seconds: number,
  f: number | Curve,
  q: number,
  amp: Curve,
  rate: number,
  depth: number,
): Signal {
  const rough = grain(rng, seconds, rate, depth)
  return sweep(sr, rng, seconds, f, q, (t) => amp(t) * rough(t))
}

/** events at random times, `rate(t)` a second on average and never more than `most` */
export function scatter(
  rng: Random,
  from: number,
  to: number,
  most: number,
  rate: Curve,
  put: (t: number, rng: Random) => void,
): void {
  const own = fork(rng)
  for (let t = from; ;) {
    t -= Math.log(1 - own.next()) / most
    if (t >= to) return
    if (own.next() * most < rate(t)) put(t, own)
  }
}

/** a grain of noise: a bristle, a snow crystal, a drop of foam */
export function speck(sr: number, rng: Random, f: number, q: number, tau: number): Signal {
  const x = svf(noise(Math.round(tau * 7 * sr), fork(rng)), sr, 'band', f, q)
  return shape(level(x), sr, hit(Math.min(0.0008, tau / 4), tau))
}

/** a hoof, a heel or a nail on something hard: its modes and the grit under it */
export function step(
  sr: number,
  rng: Random,
  modes: Mode[],
  contact: number,
  pitch: number,
  grit: readonly [hz: number, tau: number, gain: number],
): Signal {
  const body = struck(sr, modes, contact, pitch)
  const out = new Float64Array(Math.max(body.length, Math.round(0.12 * sr)))
  mix(out, body, sr)
  return mix(out, speck(sr, rng, grit[0], 0.8, grit[1]), sr, 0, grit[2])
}
