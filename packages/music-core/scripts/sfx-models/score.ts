// SPDX-License-Identifier: Apache-2.0
/**
 * How close a synthesized sound effect is to its recording (docs/spec/sound-effects.md,
 * Synthesis trial), by the instrument tools' measure: after both are scaled to the same
 * RMS, the loudness-weighted mean over frames of the RMS difference of their log-mel spectra
 * (dB) and of the distance of their MFCCs 1-12, frames floored 60 dB below the recording's
 * loudest. A stochastic texture (applause, paper) cannot match frame by frame, so `texture`
 * adds the RMS difference of the two mean log-mel spectra (dB): the timbre without timing.
 * Lower is closer; equal signals score 0.
 */

import { svf } from '../../src/sfx/dsp'

/** claps a second, by ear: peaks of the 2 ms level above 1 kHz standing 6 dB over the 20 ms around */
export function onsetsPerSecond(x: ArrayLike<number>, sr: number): number {
  const hp = svf(Float64Array.from(x), sr, 'high', 1000)
  const w = Math.round(0.002 * sr)
  const level: number[] = []
  for (let i = 0; i + w <= hp.length; i += w) {
    let s = 0
    for (let j = i; j < i + w; j++) s += hp[j]! * hp[j]!
    level.push(10 * Math.log10(s / w + 1e-20))
  }
  let count = 0
  for (let i = 5; i < level.length - 5; i++) {
    const around = [...level.slice(i - 5, i), ...level.slice(i + 1, i + 6)].sort((a, b) => a - b)
    if (level[i]! >= level[i - 1]! && level[i]! > level[i + 1]! && level[i]! - around[5]! > 6)
      count++
  }
  return count / (x.length / sr)
}

/** In-place radix-2 complex FFT */
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j]!, re[i]!]
      ;[im[i], im[j]] = [im[j]!, im[i]!]
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const step = (-2 * Math.PI) / size
    const wr = Math.cos(step)
    const wi = Math.sin(step)
    for (let start = 0; start < n; start += size) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < size / 2; k++) {
        const a = start + k
        const b = a + size / 2
        const tr = re[b]! * cr - im[b]! * ci
        const ti = re[b]! * ci + im[b]! * cr
        re[b] = re[a]! - tr
        im[b] = im[a]! - ti
        re[a] = re[a]! + tr
        im[a] = im[a]! + ti
        const nr = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = nr
      }
    }
  }
}

const SIZE = 1024
const HOP = 256
const BANDS = 40
const COEFFICIENTS = 13
const FLOOR_DB = 60

const hzToMel = (f: number) => 2595 * Math.log10(1 + f / 700)
const melToHz = (m: number) => 700 * (10 ** (m / 2595) - 1)

function melFilters(sr: number, low = 30, high = 0.49 * sr): Float64Array[] {
  const edges = Array.from({ length: BANDS + 2 }, (_, i) =>
    melToHz(hzToMel(low) + ((hzToMel(high) - hzToMel(low)) * i) / (BANDS + 1)),
  )
  return Array.from({ length: BANDS }, (_, b) => {
    const f = new Float64Array(SIZE / 2 + 1)
    const [lo, mid, hi] = [edges[b]!, edges[b + 1]!, edges[b + 2]!]
    for (let k = 0; k <= SIZE / 2; k++) {
      const hz = (k * sr) / SIZE
      f[k] = hz <= lo || hz >= hi ? 0 : hz <= mid ? (hz - lo) / (mid - lo) : (hi - hz) / (hi - mid)
    }
    return f
  })
}

function melDb(x: Float64Array, frames: number, sr: number): Float64Array[] {
  const filters = melFilters(sr)
  const window = Float64Array.from(
    { length: SIZE },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE),
  )
  const out: Float64Array[] = []
  const re = new Float64Array(SIZE)
  const im = new Float64Array(SIZE)
  for (let t = 0; t < frames; t++) {
    for (let i = 0; i < SIZE; i++) {
      re[i] = (x[t * HOP + i] ?? 0) * window[i]!
      im[i] = 0
    }
    fft(re, im)
    const power = Float64Array.from({ length: SIZE / 2 + 1 }, (_, k) => re[k]! ** 2 + im[k]! ** 2)
    out.push(
      Float64Array.from(filters, (f) => {
        let e = 0
        for (let k = 0; k < power.length; k++) e += f[k]! * power[k]!
        return 10 * Math.log10(e + 1e-20)
      }),
    )
  }
  return out
}

function mfcc(frame: Float64Array): Float64Array {
  const out = new Float64Array(COEFFICIENTS - 1)
  for (let c = 1; c < COEFFICIENTS; c++) {
    let s = 0
    for (let b = 0; b < BANDS; b++) s += frame[b]! * Math.cos((Math.PI * c * (b + 0.5)) / BANDS)
    out[c - 1] = s * Math.sqrt(2 / BANDS)
  }
  return out
}

const rmsOf = (x: ArrayLike<number>) => {
  let s = 0
  for (let i = 0; i < x.length; i++) s += x[i]! * x[i]!
  return Math.sqrt(s / x.length) || 1
}

export interface Distance {
  envelope: number
  mfcc: number
  texture: number
}

/** distance of `render` from `reference`, both at `sr`, over the reference's length */
export function distance(
  render: ArrayLike<number>,
  reference: ArrayLike<number>,
  sr: number,
): Distance {
  const n = reference.length
  const ga = 1 / rmsOf(Array.prototype.slice.call(render, 0, n) as number[])
  const gb = 1 / rmsOf(reference)
  const a = Float64Array.from({ length: n }, (_, i) => (render[i] ?? 0) * ga)
  const b = Float64Array.from(reference, (v) => v * gb)
  const frames = Math.max(1, Math.floor(n / HOP))
  const ma = melDb(a, frames, sr)
  const mb = melDb(b, frames, sr)
  let top = -Infinity
  for (const f of mb) for (const v of f) top = Math.max(top, v)
  const floor = top - FLOOR_DB
  let envelope = 0
  let cepstral = 0
  let total = 0
  const meanA = new Float64Array(BANDS)
  const meanB = new Float64Array(BANDS)
  for (let t = 0; t < frames; t++) {
    const fa = ma[t]!.map((v) => Math.max(v, floor))
    const fb = mb[t]!.map((v) => Math.max(v, floor))
    const weight = Math.max(...fb) - floor
    if (weight <= 0) continue
    let s = 0
    for (let k = 0; k < BANDS; k++) {
      s += (fa[k]! - fb[k]!) ** 2
      meanA[k] = meanA[k]! + weight * fa[k]!
      meanB[k] = meanB[k]! + weight * fb[k]!
    }
    envelope += weight * Math.sqrt(s / BANDS)
    const ca = mfcc(fa)
    const cb = mfcc(fb)
    let c = 0
    for (let k = 0; k < ca.length; k++) c += (ca[k]! - cb[k]!) ** 2
    cepstral += weight * Math.sqrt(c)
    total += weight
  }
  let texture = 0
  for (let k = 0; k < BANDS; k++) texture += ((meanA[k]! - meanB[k]!) / (total || 1)) ** 2
  return {
    envelope: envelope / (total || 1),
    mfcc: cepstral / (total || 1),
    texture: Math.sqrt(texture / BANDS),
  }
}
