// SPDX-License-Identifier: Apache-2.0
/**
 * The noise residual of a spectral voice (docs/spec/music.md, Realism): shaped noise by
 * short-time overlap-add. Each frame's spectrum holds every band's level over the band's
 * bins (bands meet halfway between centres in log frequency), with random phases from the
 * event's `rng`; frames of NOISE_SIZE samples overlap by half under a √Hann window, so the output
 * is stationary where the levels are. Analysis measures the band levels with the same
 * weights from a Hann STFT of the same size, so a level means the same on both sides.
 */
import type { Random } from '../prng'

export const NOISE_SIZE = 512
export const NOISE_HOP = NOISE_SIZE / 2

interface FftPlan {
  reverse: Uint32Array
  cos: Float64Array
  sin: Float64Array
}
const plans = new Map<number, FftPlan>()

function plan(n: number): FftPlan {
  let p = plans.get(n)
  if (p) return p
  const reverse = new Uint32Array(n)
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    reverse[i] = j
  }
  const cos = Float64Array.from({ length: n / 2 }, (_, k) => Math.cos((2 * Math.PI * k) / n))
  const sin = Float64Array.from({ length: n / 2 }, (_, k) => Math.sin((2 * Math.PI * k) / n))
  plans.set(n, (p = { reverse, cos, sin }))
  return p
}

/** In-place radix-2 complex FFT (inverse when `inverse`, unscaled). */
export function fft(re: Float64Array, im: Float64Array, inverse = false) {
  const n = re.length
  const { reverse, cos, sin } = plan(n)
  for (let i = 1; i < n; i++) {
    const j = reverse[i]!
    if (i < j) {
      const tr = re[i]!
      re[i] = re[j]!
      re[j] = tr
      const ti = im[i]!
      im[i] = im[j]!
      im[j] = ti
    }
  }
  const sign = inverse ? 1 : -1
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1
    const stride = n / size
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const cr = cos[k * stride]!
        const ci = sign * sin[k * stride]!
        const a = start + k
        const b = a + half
        const tr = re[b]! * cr - im[b]! * ci
        const ti = re[b]! * ci + im[b]! * cr
        re[b] = re[a]! - tr
        im[b] = im[a]! - ti
        re[a] = re[a]! + tr
        im[a] = im[a]! + ti
      }
    }
  }
}

/**
 * Weights `w[b][k]` of band b at FFT bin k (0..size/2): each bin but DC belongs to the band
 * whose centre is nearest in log frequency (edges at the geometric means of neighbouring
 * centres).
 */
export function bandWeights(centres: number[], size: number, sr: number): Float64Array[] {
  const bins = size / 2 + 1
  const weights = centres.map(() => new Float64Array(bins))
  // bin 0 (DC and subsonic drift) belongs to no band
  for (let k = 1; k < bins; k++) {
    const hz = (k * sr) / size
    let b = 0
    while (b + 1 < centres.length && hz > Math.sqrt(centres[b]! * centres[b + 1]!)) b++
    weights[b]![k] = 1
  }
  return weights
}

/**
 * A band level in dB is the variance (dB) of white noise with the band's mean power per
 * bin: a Hann frame of white noise of variance σ² has E|X_k|² = σ² · Σ w² = σ² · 3N/8.
 */
export const HANN_POWER = (3 * NOISE_SIZE) / 8

const weightCache = new Map<string, { weights: Float64Array[]; from: number[]; to: number[] }>()
/** Unit phasors for random phases: 4096 steps are plenty for noise. */
const PHASES = 4096
const PHASE_COS = Float64Array.from({ length: PHASES }, (_, i) =>
  Math.cos((2 * Math.PI * i) / PHASES),
)
const PHASE_SIN = Float64Array.from({ length: PHASES }, (_, i) =>
  Math.sin((2 * Math.PI * i) / PHASES),
)
const windowCache = new Map<number, Float64Array>()

/**
 * Adds the noise: `level(band, sample)` gives a band's dB at a frame centre (or −Infinity
 * when silent); frames after the last audible one are skipped.
 */
export function addShapedNoise(
  out: Float64Array,
  centres: number[],
  sr: number,
  level: (band: number, at: number) => number,
  end: number,
  rng: Random,
) {
  const size = NOISE_SIZE
  const hop = NOISE_HOP
  const key = `${centres.join(',')}:${sr}`
  let cached = weightCache.get(key)
  if (!cached) {
    const weights = bandWeights(centres, size, sr)
    // each band's nonzero bins
    const from = weights.map((w) => w.findIndex((v) => v > 0))
    const to = weights.map((w, b) => {
      let last = from[b]!
      for (let k = 0; k < w.length; k++) if (w[k]! > 0) last = k
      return last + 1
    })
    weightCache.set(key, (cached = { weights, from, to }))
  }
  const { weights, from, to } = cached
  let window = windowCache.get(size)
  if (!window)
    windowCache.set(
      size,
      (window = Float64Array.from({ length: size }, (_, i) =>
        Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)),
      )),
    )
  const bins = size / 2 + 1
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  const amp = new Float64Array(bins)
  const gains = new Float64Array(centres.length)
  // half spectra (bins 1..N/2-1) of two frames: one inverse FFT makes both, the first as
  // the real part and the second as the imaginary part
  const spectra = [0, 1].map(() => ({ re: new Float64Array(bins), im: new Float64Array(bins) }))
  // an inverse FFT of a spectrum with |Y_k|² = S_k gives a frame of variance S/N; under the
  // √Hann at half overlap the windows' squares sum to one, so the variance is S/N
  const scale = Math.sqrt(size)
  // phases from a xorshift generator seeded by the event's rng (cheaper per bin)
  let state = ((rng.next() * 4294967296) >>> 0) | 1

  /** The random-phase half spectrum of the frame starting at `start`; false if silent. */
  const frame = (start: number, into: { re: Float64Array; im: Float64Array }) => {
    into.re.fill(0)
    into.im.fill(0)
    if (start >= Math.min(end, out.length)) return false
    const centre = Math.max(0, start + size / 2)
    let any = false
    for (let b = 0; b < centres.length; b++) {
      const db = level(b, centre)
      gains[b] = db > -200 ? 10 ** (db / 10) : 0
      if (gains[b]) any = true
    }
    if (!any) return false
    amp.fill(0)
    for (let b = 0; b < centres.length; b++) {
      const g = gains[b]!
      if (!g) continue
      const w = weights[b]!
      for (let k = from[b]!; k < to[b]!; k++) amp[k] = amp[k]! + w[k]! * g
    }
    for (let k = 1; k < bins - 1; k++) {
      if (!amp[k]) continue
      const a = Math.sqrt(amp[k]!) * scale
      // xorshift32: the top 12 bits pick the phase
      state ^= state << 13
      state ^= state >>> 17
      state ^= state << 5
      const phase = (state >>> 20) & (PHASES - 1)
      into.re[k] = a * PHASE_COS[phase]!
      into.im[k] = a * PHASE_SIN[phase]!
    }
    return true
  }

  // frames start half a frame early so the first one fades in at sample 0
  for (let start = -hop; start < Math.min(end, out.length); start += 2 * hop) {
    const [a, b] = spectra as [(typeof spectra)[0], (typeof spectra)[0]]
    const first = frame(start, a)
    const second = frame(start + hop, b)
    if (!first && !second) continue
    // Z = A + iB, with A and B Hermitian: z = a + ib
    re.fill(0)
    im.fill(0)
    for (let k = 1; k < bins - 1; k++) {
      re[k] = a.re[k]! - b.im[k]!
      im[k] = a.im[k]! + b.re[k]!
      re[size - k] = a.re[k]! + b.im[k]!
      im[size - k] = b.re[k]! - a.im[k]!
    }
    fft(re, im, true)
    for (let i = 0; i < size; i++) {
      const w = window[i]! / size
      const at = start + i
      if (at >= 0 && at < out.length) out[at] = out[at]! + re[i]! * w
      const next = at + hop
      if (next >= 0 && next < out.length) out[next] = out[next]! + im[i]! * w
    }
  }
}
