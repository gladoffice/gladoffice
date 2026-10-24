// SPDX-License-Identifier: Apache-2.0
/**
 * Partial analysis for the spectral models (docs/spec/music.md, Realism): the fundamental
 * and inharmonicity from long-FFT peaks, each partial's complex amplitude over time by
 * demodulation (along the tracked pitch when the note has vibrato), and the envelope,
 * beating and vibrato measurements that go into a model.
 */
import { fft, hann } from './dsp'

/** A spectral peak of the long FFT. */
export interface Peak {
  k: number
  hz: number
  /** dB of the peak */
  db: number
}

/** Power spectrum (dB) of `x[start, start + length)` under a Hann window, zero-padded. */
export function longSpectrum(x: Float64Array, start: number, length: number, size: number) {
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  const n = Math.min(length, size, x.length - start)
  const w = hann(n)
  for (let i = 0; i < n; i++) re[i] = x[start + i]! * w[i]!
  fft(re, im)
  const db = new Float64Array(size / 2 + 1)
  for (let k = 0; k <= size / 2; k++) db[k] = 10 * Math.log10(re[k]! ** 2 + im[k]! ** 2 + 1e-30)
  return db
}

/** The largest bin within [lo, hi] Hz, refined by a parabola, with its prominence (dB). */
function peakNear(db: Float64Array, binHz: number, lo: number, hi: number, span: number) {
  const a = Math.max(1, Math.floor(lo / binHz))
  const b = Math.min(db.length - 2, Math.ceil(hi / binHz))
  if (b <= a) return null
  let best = a
  for (let i = a; i <= b; i++) if (db[i]! > db[best]!) best = i
  if (best === a || best === b) return null
  const [l, c, r] = [db[best - 1]!, db[best]!, db[best + 1]!]
  const den = l - 2 * c + r
  const shift = den === 0 ? 0 : (0.5 * (l - r)) / den
  // prominence over the median of the surrounding `span` Hz
  const from = Math.max(0, Math.round((best * binHz - span) / binHz))
  const to = Math.min(db.length - 1, Math.round((best * binHz + span) / binHz))
  const around = Array.from(db.subarray(from, to + 1)).sort((x, y) => x - y)
  const median = around[around.length >> 1]!
  return { hz: (best + shift) * binHz, db: c - 0.25 * (l - r) * shift, prominence: c - median }
}

/**
 * The partials of a note from its long spectrum: f_k = k·f0·√(1 + B k²) fitted by weighted
 * least squares of (f_k / k)² = f0² + f0² B k² over clear peaks, growing the partial count
 * as the fit improves. Only peaks at least `prominence` dB above their surroundings and
 * below `maxHz` count.
 */
export function fitPartials(
  db: Float64Array,
  binHz: number,
  nominal: number,
  maxHz: number,
  maxK = 255,
  prominence = 10,
  initialB = 0,
): { f0: number; b: number; peaks: Peak[] } {
  let f0 = nominal
  let b = initialB
  let peaks: Peak[]
  for (let count = 4; ; count = Math.min(maxK, count * 2)) {
    peaks = []
    for (let k = 1; k <= count; k++) {
      const predicted = k * f0 * Math.sqrt(1 + b * k * k)
      if (predicted > maxHz) break
      const width = Math.min(0.3 * f0, 0.05 * predicted + 2)
      const p = peakNear(db, binHz, predicted - width, predicted + width, Math.max(f0, 20))
      if (p && p.prominence >= prominence) peaks.push({ k, hz: p.hz, db: p.db })
    }
    if (peaks.length >= 2) {
      // weighted least squares of y = (f/k)² on x = k²
      let sw = 0
      let sx = 0
      let sy = 0
      let sxx = 0
      let sxy = 0
      const top = Math.max(...peaks.map((p) => p.db))
      for (const p of peaks) {
        const w = Math.max(0.05, 10 ** ((p.db - top) / 40))
        const x = p.k * p.k
        const y = (p.hz / p.k) ** 2
        sw += w
        sx += w * x
        sy += w * y
        sxx += w * x * x
        sxy += w * x * y
      }
      const det = sw * sxx - sx * sx
      if (peaks.length >= 3 && det > 0) {
        const slope = (sw * sxy - sx * sy) / det
        const intercept = (sy - slope * sx) / sw
        if (intercept > 0) {
          f0 = Math.sqrt(intercept)
          const fitted = Math.max(0, slope / intercept)
          b =
            initialB > 0
              ? Math.max(
                  initialB * (count < 8 ? 0.7 : 0.5),
                  Math.min(initialB * (count < 8 ? 1.4 : 2), fitted),
                )
              : fitted
        }
      } else f0 = Math.sqrt(sy / sw)
    }
    if (count >= maxK || count * f0 > maxHz) break
  }
  return { f0, b, peaks }
}

/** Centred moving average of odd length `len`, in place, three times (a sinc³ lowpass). */
function smooth3(x: Float64Array, len: number) {
  const h = len >> 1
  const n = x.length
  // edge-padded copy, so the running sum needs no bounds checks
  const padded = new Float64Array(n + 2 * h + 1)
  for (let pass = 0; pass < 3; pass++) {
    padded.fill(x[0]!, 0, h)
    padded.set(x, h)
    padded.fill(x[n - 1]!, h + n)
    let sum = 0
    for (let i = 0; i < len; i++) sum += padded[i]!
    const scale = 1 / len
    for (let i = 0; i < n; i++) {
      x[i] = sum * scale
      sum += padded[i + len]! - padded[i]!
    }
  }
}

/**
 * The complex amplitude of the component at `hz` (times `ratio(t)` when given, the
 * vibrato's frequency ratio per sample, integrated into the phase): x · e^{−iφ(t)} through a
 * sinc³ lowpass whose first null is at `spacing` Hz, so neighbouring partials cancel.
 * Returns full-rate re/im with x ≈ Σ 2·Re(z · e^{iφ}).
 */
export function demodulate(
  x: Float64Array,
  hz: number,
  spacing: number,
  sr: number,
  phase?: Float64Array,
): { re: Float64Array; im: Float64Array } {
  const n = x.length
  const re = new Float64Array(n)
  const im = new Float64Array(n)
  if (phase) {
    for (let i = 0; i < n; i++) {
      const p = hz * phase[i]!
      re[i] = x[i]! * Math.cos(p)
      im[i] = -x[i]! * Math.sin(p)
    }
  } else {
    const w = (2 * Math.PI * hz) / sr
    const cw = Math.cos(w)
    const sw = Math.sin(w)
    let c = 1
    let s = 0
    for (let i = 0; i < n; i++) {
      re[i] = x[i]! * c
      im[i] = -x[i]! * s
      const nc = c * cw - s * sw
      s = s * cw + c * sw
      c = nc
      if ((i & 4095) === 4095) {
        const r = Math.hypot(c, s)
        c /= r
        s /= r
      }
    }
  }
  const len = Math.max(1, 2 * Math.round(sr / spacing / 2) + 1)
  smooth3(re, len)
  smooth3(im, len)
  return { re, im }
}

/** Subtracts the component 2·Re(z · e^{iφ}) from `x` in place. */
export function subtract(
  x: Float64Array,
  z: { re: Float64Array; im: Float64Array },
  hz: number,
  sr: number,
  phase?: Float64Array,
) {
  if (phase) {
    for (let i = 0; i < x.length; i++) {
      const p = hz * phase[i]!
      x[i] = x[i]! - 2 * (z.re[i]! * Math.cos(p) - z.im[i]! * Math.sin(p))
    }
    return
  }
  const w = (2 * Math.PI * hz) / sr
  const cw = Math.cos(w)
  const sw = Math.sin(w)
  let c = 1
  let s = 0
  for (let i = 0; i < x.length; i++) {
    x[i] = x[i]! - 2 * (z.re[i]! * c - z.im[i]! * s)
    const nc = c * cw - s * sw
    s = s * cw + c * sw
    c = nc
    if ((i & 4095) === 4095) {
      const r = Math.hypot(c, s)
      c /= r
      s /= r
    }
  }
}

/** Amplitude in dB every millisecond from sample `start` on. */
export function amplitudeDb(
  z: { re: Float64Array; im: Float64Array },
  start: number,
  sr: number,
): Float64Array {
  const step = sr / 1000
  const count = Math.max(0, Math.floor((z.re.length - start) / step))
  return Float64Array.from({ length: count }, (_, j) => {
    const i = Math.round(start + j * step)
    return 20 * Math.log10(2 * Math.hypot(z.re[i]!, z.im[i]!) + 1e-12)
  })
}

/** Power mean (dB) of `db` over the window [from, to] (ms, clamped). */
function meanDb(db: Float64Array, from: number, to: number): number {
  const a = Math.max(0, Math.floor(from))
  const b = Math.min(db.length - 1, Math.ceil(to))
  if (b < a) return -200
  let s = 0
  for (let i = a; i <= b; i++) s += 10 ** (db[i]! / 10)
  return 10 * Math.log10(s / (b - a + 1) + 1e-30)
}

/**
 * An envelope (dB per ms) sampled on the grid: the power mean over a window around each
 * point a quarter of the distance to its neighbours wide. Points earlier than the
 * demodulation's time resolution `resolution` (ms) are extrapolated back from the slope
 * after it (at most 6 dB up), since the lowpass smears the onset.
 */
export function sampleGrid(db: Float64Array, grid: number[], resolution: number): Float64Array {
  const at = (t: number) => meanDb(db, t - 0.5, t + 0.5)
  const out = new Float64Array(grid.length)
  const tau = Math.max(1, resolution)
  const atTau = meanDb(db, tau - 0.5, tau + 0.5)
  const slope = (meanDb(db, 2 * tau - 0.5, 2 * tau + 0.5) - atTau) / tau
  grid.forEach((t, j) => {
    if (t >= db.length) {
      out[j] = -200
      return
    }
    if (t < tau) {
      out[j] = Math.min(atTau + 6, atTau - slope * (tau - t))
      return
    }
    const before = j > 0 ? grid[j - 1]! : t
    const after = j + 1 < grid.length ? grid[j + 1]! : t + (t - before)
    const h = Math.max(0.5, 0.125 * (after - before))
    out[j] = h <= 0.5 ? at(t) : meanDb(db, t - h, t + h)
  })
  return out
}

/** The grid envelope interpolated (linear in dB) at every ms. */
export function interpolateGrid(env: Float64Array, grid: number[], length: number): Float64Array {
  const out = new Float64Array(length)
  let j = 0
  for (let t = 0; t < length; t++) {
    while (j + 2 < grid.length && t > grid[j + 1]!) j++
    const [t0, t1] = [grid[j]!, grid[j + 1]!]
    const u = Math.max(0, Math.min(1, (t - t0) / (t1 - t0)))
    out[t] = env[j]! + u * (env[j + 1]! - env[j]!)
  }
  return out
}

/**
 * The strongest slow periodic modulation of `values` (one per ms) between `from` and `to`
 * ms with a rate in [lo, hi] Hz, at least 1.5 periods in the span: rate, amplitude and
 * phase of `amplitude · cos(2π rate t + phase)` (t in s from 0).
 */
export function modulation(
  values: Float64Array,
  from: number,
  to: number,
  lo: number,
  hi: number,
  step = 0.05,
): { hz: number; amplitude: number; phase: number } {
  // every `stride` ms is plenty for rates up to `hi`
  const stride = Math.max(1, Math.floor(1000 / (4 * hi)))
  const a = Math.max(0, Math.floor(from))
  const b = Math.min(values.length, Math.floor(to))
  const n = Math.floor((b - a) / stride)
  const none = { hz: 0, amplitude: 0, phase: 0 }
  if (n * stride < 50) return none
  let mean = 0
  for (let j = 0; j < n; j++) mean += values[a + j * stride]!
  mean /= n
  let best = none
  for (let hz = Math.max(lo, 1500 / (n * stride)); hz <= hi; hz += step) {
    const w = (2 * Math.PI * hz) / 1000
    const cw = Math.cos(w * stride)
    const sw = Math.sin(w * stride)
    let c = Math.cos(w * a)
    let s = Math.sin(w * a)
    let re = 0
    let im = 0
    for (let j = 0; j < n; j++) {
      const v = values[a + j * stride]! - mean
      re += v * c
      im -= v * s
      const nc = c * cw - s * sw
      s = s * cw + c * sw
      c = nc
    }
    const amplitude = (2 * Math.hypot(re, im)) / n
    if (amplitude > best.amplitude) best = { hz, amplitude, phase: Math.atan2(im, re) }
  }
  return best
}

/**
 * The pitch ratio over time (one value per sample) from the instantaneous frequency of the
 * component near `hz`, smoothed over 20 ms: 1 where the note is steady.
 */
export function pitchTrack(x: Float64Array, hz: number, spacing: number, sr: number) {
  const z = demodulate(x, hz, Math.min(spacing, 60), sr)
  const n = x.length
  const dev = new Float64Array(n)
  for (let i = 1; i < n; i++) {
    // phase difference of consecutive complex amplitudes
    const re = z.re[i]! * z.re[i - 1]! + z.im[i]! * z.im[i - 1]!
    const im = z.im[i]! * z.re[i - 1]! - z.re[i]! * z.im[i - 1]!
    dev[i] = (Math.atan2(im, re) * sr) / (2 * Math.PI)
  }
  const len = 2 * Math.round((0.02 * sr) / 2) + 1
  smooth3(dev, len)
  return Float64Array.from(dev, (d) => 1 + d / hz)
}

/** The integrated phase (radians per Hz) of a pitch ratio track: φ(t) = 2π ∫ ratio dt. */
export function integratePhase(ratio: Float64Array, sr: number): Float64Array {
  const out = new Float64Array(ratio.length)
  let p = 0
  for (let i = 0; i < ratio.length; i++) {
    out[i] = p
    p += (2 * Math.PI * ratio[i]!) / sr
  }
  return out
}
