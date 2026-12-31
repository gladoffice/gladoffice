// SPDX-License-Identifier: Apache-2.0
/**
 * Places as loops (docs/spec/sound-effects.md): a quiet bed, and over it the few events that
 * name the place. Beds and events both repeat with the loop's length, and the room is heard
 * from before the start, so a loop joins itself without a crossfade.
 */
import type { Random } from '../../synth/prng'
import { lowpass, mix, shape, type Signal } from '../dsp'
import type { Sfx1Category, Sfx1Module } from '../sfx1/types'
import { level, wander } from './animals-kit'
import { Take, unit, type Curve, type Mode } from './machines-kit'
import { between, burst, fork, pick, room } from './people-sport-kit'
import { STONE, adults, talker } from './places-kit'

/** where the filters of a Take have settled (seconds) */
const SETTLED = 0.5

/** a hall: seconds to die away, its strength, how much the walls swallow the highs */
export type Hall = [decay: number, wet: number, damping?: number]

/** a drinking glass's modes, as ratios of its lowest */
export const GLASS = [1, 2.32, 4.25, 6.63]

/** one loop: `near` is dry, `far` is heard through the hall */
export class Place extends Take {
  /** times and pitches come from here, noise from `rng`: the same events at every rate */
  readonly ev: Random
  private readonly dry: Signal
  private readonly sent: Signal

  constructor(sr: number, rng: Random, seconds: number) {
    super(sr, fork(rng), seconds, true, SETTLED)
    this.ev = fork(rng)
    this.dry = this.silence()
    this.sent = this.silence()
  }

  override part(seconds: number): Take {
    return new Take(this.sr, fork(this.ev), seconds)
  }

  some(a: number, b: number): number {
    return between(this.ev, a, b)
  }

  /** `count` times spread over the loop, each off its even place by up to `loose` of a step */
  spread(count: number, loose = 1): number[] {
    const step = this.seconds / count
    return Array.from({ length: count }, (_, k) => (k + loose * this.ev.next()) * step)
  }

  /** a slow random curve in [0, 1] that repeats with the loop */
  drift(turns: number): Curve {
    const f = wander(this.ev, turns, this.seconds)
    // read at every sample, so from a table
    const n = 32 * turns
    const table = Float64Array.from(
      { length: n + 1 },
      (_, i) => 0.5 + 0.5 * f((i * this.seconds) / n),
    )
    return (t) => {
      const u = ((t / this.seconds) % 1) * n
      const i = Math.floor(u)
      return table[i]! + (table[i + 1]! - table[i]!) * (u - i)
    }
  }

  /** an event with its highest sample at `gain` */
  near(x: Signal, at: number, gain: number): void {
    this.put(this.dry, level(x), at, gain)
  }

  far(x: Signal, at: number, gain: number): void {
    this.put(this.sent, level(x), at, gain)
  }

  /** a layer as long as the loop at an RMS of `rms`, then under `amp` */
  under(x: Signal, rms: number, amp?: Curve, hall = false): void {
    const y = unit(x, rms)
    mix(hall ? this.sent : this.dry, amp ? this.shape(y, amp) : y, this.sr)
  }

  bed(hz: number | Curve, q: number, rms: number, amp?: Curve): void {
    this.under(this.hiss('band', hz, q), rms, amp)
  }

  /** the loop, begun `from` seconds in */
  close(from: number, hall?: Hall): Signal {
    const n = Math.round(this.seconds * this.sr)
    const start = Math.round(from * this.sr)
    const lead = hall ? Math.round(hall[0] * this.sr) : 0
    const settled = Math.round(SETTLED * this.sr)
    const turn = (i: number) => settled + ((((i - settled) % n) + n) % n)
    const long = new Float64Array(lead + n)
    for (let i = 0; i < long.length; i++) long[i] = this.sent[turn(start + i - lead)]!
    if (hall) room(long, this.sr, ...hall)
    const out = long.slice(lead)
    for (let i = 0; i < n; i++) out[i] = out[i]! + this.dry[turn(start + i)]!
    // peaks rounded off, so that one knock does not hold the whole place down
    return unit(out).map((v) => 7 * Math.tanh(v / 7))
  }
}

export const dull = (c: Take, x: Signal, hz: number): Signal =>
  lowpass(lowpass(x, c.sr, hz), c.sr, hz)

/** a solid thing touched: `click` is the hardness of the contact */
export function knock(c: Place, hz: number, tau: number, ratios: number[], click = 0.6): Signal {
  const modes = ratios.map((r, k): Mode => [hz * r, 0.75 ** k, tau / (1 + 0.5 * k)])
  return c.part(1).strike(modes, Math.min(9000, hz * 3), click)
}

/** a sound of the library, played inside a place; its end let down */
export function borrow(c: Place, list: readonly Sfx1Module[], id: string): Signal {
  const sound = list.find((s) => s.info.id === id)
  if (!sound) throw new Error(`no sound ${id}`)
  const { seconds } = sound.info
  const x = sound.recipe(c.sr, fork(c.ev), seconds)
  return shape(x, c.sr, (t) => Math.min(1, (seconds - t) / 0.04))
}

interface Walk {
  from: number
  count: number
  pace: number
  hz: number
  gain: number
  click?: number
  /** how near each step is, 0 to 1 */
  near?: (k: number) => number
}

/** shoes on a hard floor: heel, then ball */
export function steps(c: Place, w: Walk): void {
  for (let k = 0; k < w.count; k++) {
    const at = w.from + w.pace * (k + 0.05 * c.ev.next())
    const gain = w.gain * (w.near?.(k) ?? 1) * c.some(0.8, 1)
    c.far(knock(c, w.hz * c.some(0.94, 1.06), 0.014, STONE, w.click ?? 1), at, gain)
    c.far(burst(c.sr, c.ev, w.hz * 7, 0.8, 0.005, 0.013), at + 0.11, 0.3 * gain)
  }
}

/** coming nearer and going again over `count` steps */
export const passing =
  (count: number) =>
  (k: number): number =>
    0.2 + 0.8 * Math.sin((Math.PI * (k + 0.5)) / count) ** 2

/** people talking too far off to be understood, each for `busy` of the time */
export function murmur(c: Place, people: number, busy: number): Signal {
  const out = c.silence()
  const who = adults(c.ev, busy)
  for (let j = 0; j < people; j++)
    c.put(out, talker(c.sr, fork(c.ev), c.seconds, who(j)), c.some(0, c.seconds), c.some(0.3, 1))
  return out
}

/** many short sounds from a few takes: `rate` a second, their sizes u^`heavy` */
export function scatter(
  c: Place,
  pool: Signal[],
  rate: number,
  heavy: number,
  density: Curve = () => 1,
): Signal {
  const out = c.silence()
  for (const x of pool) level(x)
  for (let t = 0; ;) {
    t -= Math.log(1 - c.ev.next()) / rate
    if (t >= c.seconds) return out
    const x = pick(c.ev, pool)
    const gain = c.ev.next() ** heavy
    if (c.ev.next() < density(t)) c.put(out, x, t, gain)
  }
}

export const takes = (count: number, make: (k: number) => Signal): Signal[] =>
  Array.from({ length: count }, (_, k) => make(k))

/** a note with `amps` as its harmonics */
export const note = (
  c: Place,
  seconds: number,
  hz: number | Curve,
  amps: number[],
  amp: Curve,
): Signal => c.part(seconds).tone(hz, amps, amp)

/**
 * One place. `from` is where the loop begins: a moment between two events, found by
 * measuring, so that the start of a film never cuts one.
 */
export const place = (
  id: string,
  label: string,
  file: string,
  seconds: number,
  tags: string,
  from: number,
  make: (c: Place) => Hall | undefined,
  category: Sfx1Category = 'ambience',
): Sfx1Module => ({
  info: {
    id,
    category,
    label,
    file: `${file}.wav`,
    seconds,
    loop: true,
    tags: [...tags.split(', '), 'loop'],
    author: 'Claude Opus 5.6 medium',
  },
  recipe: (sr, rng, length) => {
    const c = new Place(sr, rng, length)
    return c.close(from, make(c))
  },
})
