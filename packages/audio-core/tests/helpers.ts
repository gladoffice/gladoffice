// SPDX-License-Identifier: Apache-2.0
/** Test signals and measures, built in code (no fixtures). */

export function sine(freq: number, seconds: number, rate: number, amp = 0.5): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate))
  for (let i = 0; i < out.length; i++) out[i] = amp * Math.sin((2 * Math.PI * freq * i) / rate)
  return out
}

/** deterministic white noise (mulberry32) */
export function noise(length: number, amp: number, seed = 1): Float32Array {
  const out = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    out[i] = amp * (((t ^ (t >>> 14)) >>> 0) / 2 ** 31 - 1)
  }
  return out
}

export const ramp = (length: number) => Float32Array.from({ length }, (_, i) => i / length)

export function peak(x: Float32Array, from = 0, to = x.length): number {
  let m = 0
  for (let i = from; i < to; i++) m = Math.max(m, Math.abs(x[i]!))
  return m
}

export function rms(x: Float32Array, from = 0, to = x.length): number {
  let s = 0
  for (let i = from; i < to; i++) s += x[i]! * x[i]!
  return Math.sqrt(s / Math.max(1, to - from))
}

/** the strength of one frequency (Goertzel), as an amplitude */
export function tone(x: Float32Array, freq: number, rate: number, from = 0, to = x.length): number {
  const w = (2 * Math.PI * freq) / rate
  let re = 0,
    im = 0
  for (let i = from; i < to; i++) {
    re += x[i]! * Math.cos(w * i)
    im -= x[i]! * Math.sin(w * i)
  }
  return (2 * Math.hypot(re, im)) / (to - from)
}

/** the frequency of a sine from its rising zero crossings */
export function frequency(x: Float32Array, rate: number, from = 0, to = x.length): number {
  const crossings: number[] = []
  for (let i = from + 1; i < to; i++)
    if (x[i - 1]! < 0 && x[i]! >= 0) crossings.push(i - 1 + x[i - 1]! / (x[i - 1]! - x[i]!))
  return ((crossings.length - 1) * rate) / (crossings.at(-1)! - crossings[0]!)
}
