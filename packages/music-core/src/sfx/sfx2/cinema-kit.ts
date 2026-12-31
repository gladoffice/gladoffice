// SPDX-License-Identifier: Apache-2.0
/**
 * The building blocks of the film sounds (cinema.ts). A loop here is periodic by construction
 * instead of crossfaded: every frequency in it is a whole number of cycles per loop (`grid`),
 * its events wrap round the end (`mixRound`), and its filters and room run over two rounds
 * and keep the second (`around`).
 */
import type { Random } from '../../synth/prng'
import { hit, lowpass, mix, noise, partials, shape, svf, tone, type Signal } from '../dsp'

export const TAU = 2 * Math.PI
export type Curve = (t: number) => number

export const SAW = Array.from({ length: 70 }, (_, k) => 1 / (k + 1))
/** a dull, hollow wave: a saw already low-passed near its fourth harmonic */
export const DULL = [1, 0.5, 0.3, 0.16, 0.08, 0.04]

export const clamp01 = (u: number) => Math.min(1, Math.max(0, u))
/** 0 → 1 between `from` and `to`, with level ends */
export const ramp = (t: number, from: number, to: number) => {
  const u = clamp01((t - from) / (to - from))
  return u * u * (3 - 2 * u)
}
export const between = (rng: Random, low: number, high: number) => low + (high - low) * rng.next()

export function drive(x: Signal, gain: number): Signal {
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(gain * x[i]!)
  return x
}

/** lets the last `length` seconds die away */
export function release(x: Signal, sr: number, length: number): Signal {
  const end = x.length / sr
  return shape(x, sr, (t) => 1 - ramp(t, end - length, end))
}

/** a random control signal of unit RMS that moves at about `rate` Hz */
export function drift(n: number, sr: number, rng: Random, rate: number): Signal {
  const x = lowpass(lowpass(noise(n, rng), sr, rate), sr, rate)
  let sum = 0
  for (const v of x) sum += v * v
  const k = 1 / Math.sqrt(sum / n)
  return x.map((v) => v * k)
}

/** noise in one band, with a level that follows `amp` */
export const air = (
  n: number,
  sr: number,
  rng: Random,
  centre: number | Curve,
  q: number,
  amp: Curve,
) => shape(svf(noise(n, rng), sr, 'band', centre, q), sr, amp)

/** a short burst of noise around `f` */
export const burst = (sr: number, rng: Random, f: number, tau: number, q = 0.8) =>
  air(Math.round(tau * 8 * sr), sr, rng, f, q, hit(0.0006, tau))

/** two solid parts meeting: a few inharmonic modes over `f` and the noise of the contact */
export function clunk(sr: number, rng: Random, f: number, tau: number, contact = 0.6): Signal {
  const out = partials(tau * 7, sr, f, [
    [1, 0.8, tau],
    [2.32, 0.5, tau * 0.7],
    [4.9, 0.3, tau * 0.45],
    [8.1, 0.18, tau * 0.3],
  ])
  mix(out, burst(sr, rng, Math.min(5200, f * 8), Math.min(0.008, tau * 0.3)), sr, 0, contact)
  return out
}

/** a struck low body: its pitch falls from `f + bend` to `f` */
export const boom = (
  seconds: number,
  sr: number,
  f: number,
  bend: number,
  bendTau: number,
  tau: number,
  amps = DULL,
) =>
  tone(
    Math.round(seconds * sr),
    sr,
    (t) => f + bend * Math.exp(-t / bendTau),
    hit(0.004, tau),
    amps,
  )

/** `x` in a room: two all-passes, then eight damped delay lines fed back through each other */
export function room(x: Signal, sr: number, seconds: number, damp: number, wet: number): Signal {
  let sent = x
  for (const ms of [5.3, 8.9]) {
    const d = Math.round((ms / 1000) * sr)
    const from = sent
    const y = new Float64Array(x.length)
    for (let i = 0; i < y.length; i++)
      y[i] = -0.6 * from[i]! + (i >= d ? from[i - d]! + 0.6 * y[i - d]! : 0)
    sent = y
  }
  const lines = [23.4, 30.1, 34.5, 42.4, 46.6, 52.4, 61.5, 68.9].map(
    (ms) => new Float64Array(Math.round((ms / 1000) * sr)),
  )
  const gains = lines.map((line) => 10 ** ((-3 * line.length) / sr / seconds))
  const a = 1 - Math.exp((-TAU * damp) / sr)
  const low = new Float64Array(8)
  const out = new Float64Array(x.length)
  for (let i = 0; i < x.length; i++) {
    let sum = 0
    let heard = 0
    for (let k = 0; k < 8; k++) {
      const v = lines[k]![i % lines[k]!.length]!
      low[k] = low[k]! + a * (v - low[k]!)
      sum += low[k]!
      heard += k % 2 ? -v : v
    }
    for (let k = 0; k < 8; k++)
      lines[k]![i % lines[k]!.length] = sent[i]! + gains[k]! * (low[k]! - sum / 4)
    out[i] = x[i]! + wet * 0.35 * heard
  }
  return out
}

/** the nearest frequency with a whole number of cycles in the loop */
export const grid = (f: number, seconds: number) => Math.round(f * seconds) / seconds

/** what a filter makes of a loop that has been running for ever */
export function around(x: Signal, run: (twice: Signal) => Signal): Signal {
  const twice = new Float64Array(x.length * 2)
  twice.set(x)
  twice.set(x, x.length)
  return run(twice).slice(x.length)
}

/** `around` for a filter that settles within `lead` seconds and has no clock of its own */
export function settled(x: Signal, sr: number, lead: number, run: (led: Signal) => Signal): Signal {
  const n = Math.round(lead * sr)
  const led = new Float64Array(n + x.length)
  led.set(x.subarray(x.length - n))
  led.set(x, n)
  return run(led).slice(n)
}

/** a slow curve worked out every 32 samples and drawn straight in between */
export function slow(n: number, sr: number, f: Curve): Curve {
  const points = Array.from({ length: Math.ceil(n / 32) + 2 }, (_, k) => f((k * 32) / sr))
  return (t) => {
    const at = (t * sr) / 32
    const k = Math.floor(at)
    return points[k]! + (at - k) * (points[k + 1]! - points[k]!)
  }
}

export function mixRound(out: Signal, src: Signal, sr: number, at: number, gain: number): void {
  const start = Math.round(at * sr)
  for (let i = 0; i < src.length; i++) {
    const j = (start + i) % out.length
    out[j] = out[j]! + src[i]! * gain
  }
}

export const loopAir = (
  n: number,
  sr: number,
  rng: Random,
  mode: 'low' | 'band' | 'high',
  f: number | Curve,
  q: number,
) => around(noise(n, rng), (x) => svf(x, sr, mode, f, q))
