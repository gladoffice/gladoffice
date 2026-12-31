// SPDX-License-Identifier: Apache-2.0
/**
 * What the percussion sounds share. The music library's instruments need data files loaded
 * beforehand, which a sound effect cannot wait for, so these are small models of their own: a
 * struck body is a list of decaying modes, a skin is a tone that sinks as its tension settles,
 * wires, brushes and plates are noise bands that each decay at their own rate.
 */
import type { Random } from '../../synth/prng'
import { reverbPlan, reverberate } from '../../synth/reverb'
import { buffer, hit, lowpass, mix, noise, partials, shape, svf, tone, type Signal } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'

export interface Room {
  sr: number
  rng: Random
}
/** modes in a row: Hz (or a ratio), strength, time constant (s), and so on */
export type Modes = number[]
/** noise bands in a row: Hz, Q, level (RMS), rise (s), time constant (s), and so on */
export type Bands = number[]
export type Hit = [at: number, stroke: Signal, gain: number]

export const midi = (note: number) => 440 * 2 ** ((note - 69) / 12)
export const near = (c: Room, spread: number) => 1 + spread * (2 * c.rng.next() - 1)

function rows(list: number[], width: number): number[][] {
  const out: number[][] = []
  for (let i = 0; i < list.length; i += width) out.push(list.slice(i, i + width))
  return out
}

/** the loudest sample at 1 */
export function unit(x: Signal): Signal {
  let peak = 0
  for (const v of x) peak = Math.max(peak, Math.abs(v))
  if (peak) for (let i = 0; i < x.length; i++) x[i] = x[i]! / peak
  return x
}

/** rounds the peak of a very short stroke, which otherwise keeps the whole sound quiet */
export function press(x: Signal, drive: number): Signal {
  unit(x)
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(drive * x[i]!)
  return x
}

interface Struck {
  /** what the modes' first numbers are ratios of */
  hz?: number
  /** the modes build up (1 − e^{−t/rise}) instead of starting at once */
  rise?: number
  /** doubles each mode a little higher, as an uneven casting does: the pair beats */
  split?: number
}

/** a struck solid */
export function ring(
  c: Room,
  seconds: number,
  modes: Modes,
  { hz = 1, rise = 0, split = 0 }: Struck = {},
): Signal {
  const out = buffer(seconds, c.sr)
  // only as long as it is heard: further on it would fade into numbers that are slow to compute
  const add = (f: number, amp: number, tau: number) =>
    mix(out, partials(Math.min(seconds, 14 * tau), c.sr, f, [[1, amp, tau]]), c.sr)
  const strike = (f: number, amp: number, tau: number) => {
    add(f, amp, tau)
    if (rise) add(f, -amp, (tau * rise) / (tau + rise))
  }
  for (const [ratio, amp, tau] of rows(modes, 3)) {
    strike(ratio! * hz, amp!, tau!)
    if (split) strike(ratio! * hz * (1 + split), amp! * 0.6, tau!)
  }
  return out
}

/** noise bands, each of its own noise */
export function hiss(c: Room, seconds: number, bands: Bands): Signal {
  const out = buffer(seconds, c.sr)
  for (const [hz, q, level, rise, tau] of rows(bands, 5)) {
    const length = Math.min(out.length, Math.round((rise! + 14 * tau!) * c.sr))
    const band = svf(noise(length, c.rng), c.sr, 'band', hz!, q!)
    let power = 0
    for (const v of band) power += v * v
    const gain = level! / Math.sqrt(power / band.length || 1)
    mix(out, shape(band, c.sr, hit(rise!, tau!)), c.sr, 0, gain)
  }
  return out
}

/** a skin's main mode: `hz` once settled, `bend` higher (a share of it) at the stroke */
export function skin(
  c: Room,
  seconds: number,
  hz: number,
  bend: number,
  settle: number,
  tau: number,
  harmonics = [1],
): Signal {
  const pitch = (t: number) => hz * (1 + bend * Math.exp(-t / settle))
  return tone(Math.round(seconds * c.sr), c.sr, pitch, hit(0.0012, tau), harmonics)
}

/** the closely packed modes of a thin plate between `low` and `high` Hz, equal in every octave */
export function plate(
  c: Room,
  seconds: number,
  low: number,
  high: number,
  count: number,
  tau: (hz: number) => number,
  rise = 0,
): Signal {
  const modes: Modes = []
  for (let i = 0; i < count; i++) {
    const hz = low * (high / low) ** ((i + c.rng.next()) / count)
    modes.push(hz, 0.3 + 0.7 * c.rng.next(), tau(hz) * near(c, 0.3))
  }
  return unit(ring(c, seconds, modes, { rise }))
}

/** signals with their gain and, when not at once, their time */
export function blend(c: Room, ...parts: [Signal, number, number?][]): Signal {
  const out = new Float64Array(Math.max(...parts.map(([x]) => x.length)))
  for (const [x, gain, at] of parts) mix(out, x, c.sr, at ?? 0, gain)
  return out
}

export function place(c: Room, seconds: number, hits: Hit[]): Signal {
  const out = buffer(seconds, c.sr)
  for (const [at, stroke, gain] of hits) mix(out, stroke, c.sr, at, gain)
  return out
}

/** `x` in a room whose echo dies away in `decay` seconds */
export function room(c: Room, x: Signal, decay: number, wet: number, damping = 0.45): Signal {
  const plan = reverbPlan({ decay, preDelayMs: 6, damping, wet: 1 }, c.sr)
  const left = Float64Array.from(x)
  const right = Float64Array.from(x)
  reverberate(plan, x, x, left, right, 0, wet)
  for (let i = 0; i < x.length; i++) left[i] = (left[i]! + right[i]!) / 2
  return left
}

/** a voice of a pattern: a few takes, so no two strokes are the same, its gain and its steps */
type Line = [takes: Signal[], gain: number, steps: string]

/** `count` takes of one stroke */
export const takes = (count: number, stroke: () => Signal) => Array.from({ length: count }, stroke)

/**
 * Steps of `step` seconds: `.` rests, 1 to 9 is how hard. Soft strokes are duller too. Each
 * second step comes `swing` steps late, and a player is never exact by a millisecond or two.
 */
export function pattern(c: Room, seconds: number, step: number, lines: Line[], swing = 0): Signal {
  const out = buffer(seconds, c.sr)
  for (const [strokes, gain, steps] of lines) {
    let turn = 0
    for (const [i, char] of [...steps.replaceAll(' ', '')].entries()) {
      if (char === '.') continue
      const force = Number(char) / 9
      const stroke = strokes[turn++ % strokes.length]!
      const x = force < 0.5 ? lowpass(stroke, c.sr, 3800) : stroke
      const late = i % 2 ? swing * step : 0
      const at = i ? i * step + late + 0.0025 * c.rng.next() : 0
      mix(out, x, c.sr, at, gain * force ** 1.4)
    }
  }
  return out
}

/**
 * What rings past the end sounds at the start again, so the loop has no seam: it opens on its
 * downbeat, which is louder than what comes before it. A soft limit then rounds the peaks.
 */
export function around(c: Room, x: Signal, seconds: number): Signal {
  const n = Math.round(seconds * c.sr)
  const out = x.slice(0, n)
  for (let i = n; i < x.length; i++) out[i % n] = out[i % n]! + x[i]!
  for (let i = 0; i < n; i++) out[i] = Math.tanh(1.9 * out[i]!)
  return out
}

/** strokes that alternate at `rate(t)` a second from `from` to `to`, `force(t)` strong */
export function roll(
  c: Room,
  from: number,
  to: number,
  rate: (t: number) => number,
  strokes: Signal[],
  force: (t: number) => number,
): Hit[] {
  const out: Hit[] = []
  let t = from
  for (let i = 0; t < to; i++) {
    out.push([t, strokes[i % strokes.length]!, force(t) * near(c, 0.12) * (i % 2 ? 0.92 : 1)])
    t += near(c, 0.07) / rate(t)
  }
  return out
}

export function sound(
  id: string,
  label: string,
  file: string,
  seconds: number,
  tags: string,
  make: (c: Room, seconds: number) => Signal,
): Sfx1Module {
  const loop = id.endsWith('-loop')
  return {
    info: {
      id,
      category: 'music',
      label,
      file: `${file}.wav`,
      seconds,
      loop,
      tags: tags.split(', '),
      author: 'Claude Opus 5.6 medium',
    },
    recipe(sr, rng) {
      const made = make({ sr, rng }, seconds)
      if (loop) return made
      const out = mix(buffer(seconds, sr), made, sr)
      // what still rings is damped over the last quarter
      const damp = (t: number) => Math.max(0, (t / seconds - 0.75) * 4)
      return shape(out, sr, (t) => Math.cos((Math.PI / 2) * damp(t)) ** 2)
    },
  }
}
