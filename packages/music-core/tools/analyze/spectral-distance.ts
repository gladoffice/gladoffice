// SPDX-License-Identifier: Apache-2.0
/**
 * The score.ts metric with planned FFTs, sparse mel filters and a cached DCT. The formula,
 * normalisation, reference hiss floor and frame weights are unchanged. This keeps full
 * keyboard and ten-second diagnostics practical on a shared machine.
 */
import { biquad } from '../../src/synth/instruments/voice'
import { fft } from '../../src/synth/spectral/noise'
import { SR } from './audio'
import { hann, melFilters } from './dsp'

const SIZE = 2048
const HOP = 512
const BANDS = 40
const FLOOR_DB = 60
const window = hann(SIZE)
const filters = melFilters(BANDS, SIZE, SR).map((filter) => {
  const bins: number[] = []
  const weights: number[] = []
  filter.forEach((weight, bin) => {
    if (weight) {
      bins.push(bin)
      weights.push(weight)
    }
  })
  return { bins, weights }
})
const dct = Array.from({ length: 12 }, (_, c) =>
  Float64Array.from(
    { length: BANDS },
    (_, b) => Math.cos((Math.PI * (c + 1) * (b + 0.5)) / BANDS) * Math.sqrt(2 / BANDS),
  ),
)

/** The canonical 40-band log-mel levels; frame t starts at t * 512 samples. */
export function melDb(x: Float64Array, frames: number): Float64Array[] {
  const re = new Float64Array(SIZE)
  const im = new Float64Array(SIZE)
  const power = new Float64Array(SIZE / 2 + 1)
  return Array.from({ length: frames }, (_, frame) => {
    for (let i = 0; i < SIZE; i++) {
      re[i] = (x[frame * HOP + i] ?? 0) * window[i]!
      im[i] = 0
    }
    fft(re, im)
    for (let i = 0; i < power.length; i++) power[i] = re[i]! * re[i]! + im[i]! * im[i]!
    return Float64Array.from(filters, ({ bins, weights }) => {
      let sum = 0
      for (let i = 0; i < bins.length; i++) sum += weights[i]! * power[bins[i]!]!
      return 10 * Math.log10(sum + 1e-20)
    })
  })
}

const rms = (x: Float64Array) =>
  Math.sqrt(x.reduce((sum, value) => sum + value * value, 0) / x.length) || 1
const cepstrum = (frame: Float64Array) =>
  Float64Array.from(dct, (weights) => {
    let sum = 0
    for (let b = 0; b < BANDS; b++) sum += frame[b]! * weights[b]!
    return sum
  })

export interface Distance {
  /** mean RMS difference of the log-mel spectra per frame, dB */
  envelope: number
  /** mean Euclidean distance of MFCC 1-12 per frame (dB-scaled cepstrum) */
  mfcc: number
}

/** Distance of `render` from `reference` over their first `seconds`, both from onset. */
export function distance(
  render: Float64Array,
  reference: Float64Array,
  seconds = 3,
  pad = false,
): Distance {
  return measureDistance(render, reference, seconds, melDb, cepstrum, pad)
}

export function measureDistance(
  render: Float64Array,
  reference: Float64Array,
  seconds: number,
  logMel: typeof melDb,
  coefficients: (frame: Float64Array) => Float64Array,
  pad = false,
): Distance {
  const n = Math.min(Math.round(seconds * SR), reference.length)
  // 4th-order highpass at 25 Hz: subsonic drift in a recording must not set its level
  const a = pad ? new Float64Array(n) : render.slice(0, n)
  if (pad) a.set(render.subarray(0, n))
  const b = reference.slice(0, n)
  for (const x of [a, b])
    for (let pass = 0; pass < 2; pass++) biquad(x, 'highpass', 25, Math.SQRT1_2, SR)
  const ga = 1 / rms(a)
  const gb = 1 / rms(b)
  const frames = Math.max(1, Math.floor(n / HOP))
  const ma = logMel(
    Float64Array.from(a, (v) => v * ga),
    frames,
  )
  const mb = logMel(
    Float64Array.from(b, (v) => v * gb),
    frames,
  )
  let top = -Infinity
  for (const f of mb) for (const v of f) top = Math.max(top, v)
  // per band, the reference's hiss (its 10th-percentile level) + 3 dB, or 60 dB below its
  // peak if that is higher: a clean render is not penalised for the recording's noise
  const floors = Float64Array.from({ length: BANDS }, (_, k) => {
    const levels = mb.map((f) => f[k]!).sort((x, y) => x - y)
    return Math.max(top - FLOOR_DB, levels[Math.floor(levels.length * 0.1)]! + 3)
  })
  // frames weigh by the reference's loudness above the floor, so the attack and the
  // body of the note count more than a quiet tail
  let envelope = 0
  let cepstral = 0
  let total = 0
  for (let t = 0; t < frames; t++) {
    const fa = ma[t]!.map((v, k) => Math.max(v, floors[k]!))
    const fb = mb[t]!.map((v, k) => Math.max(v, floors[k]!))
    const weight = Math.max(...mb[t]!.map((v, k) => v - floors[k]!))
    if (weight <= 0) continue
    let s = 0
    for (let k = 0; k < BANDS; k++) s += (fa[k]! - fb[k]!) ** 2
    envelope += weight * Math.sqrt(s / BANDS)
    const ca = coefficients(fa)
    const cb = coefficients(fb)
    let c = 0
    for (let k = 0; k < ca.length; k++) c += (ca[k]! - cb[k]!) ** 2
    cepstral += weight * Math.sqrt(c)
    total += weight
  }
  return { envelope: envelope / (total || 1), mfcc: cepstral / (total || 1) }
}
