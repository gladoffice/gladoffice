// SPDX-License-Identifier: Apache-2.0
/**
 * The building blocks of the sound effects' recipes (docs/spec/sound-effects.md, How they
 * are made): buffers in seconds, seeded noise, oscillators with integrated phase, a
 * state-variable filter, one-pole filters, envelopes, and the finishing every sound gets
 * (DC blocker, fades, loudness normalisation by ITU-R BS.1770's K-weighting).
 */
import type { Random } from '../synth/prng'

export type Signal = Float64Array
/** a value over time (seconds) */
export type Curve = (t: number) => number

/** a buffer of `seconds` at `sr` */
export const buffer = (seconds: number, sr: number): Signal =>
  new Float64Array(Math.max(1, Math.round(seconds * sr)))

/** adds `src × gain` into `out` from `at` seconds on (what passes the end is cut) */
export function mix(out: Signal, src: Signal, sr: number, at = 0, gain = 1): Signal {
  const start = Math.round(at * sr)
  const n = Math.min(src.length, out.length - start)
  for (let i = 0; i < n; i++) out[start + i] = out[start + i]! + src[i]! * gain
  return out
}

/** uniform white noise in [−1, 1) */
export function noise(n: number, rng: Random): Signal {
  const out = new Float64Array(n)
  for (let i = 0; i < n; i++) out[i] = rng.next() * 2 - 1
  return out
}

/** an envelope a recurrence can run: a linear attack, then e^{−t/τ} */
type Hit = Curve & { attack: number; tau: number }

/** `out[i] *= f(i / sr)` */
export function shape(out: Signal, sr: number, f: Curve): Signal {
  const h = f as Partial<Hit>
  if (h.tau !== undefined && h.attack !== undefined) {
    // the attack ramp, then one multiplication per sample
    const up = Math.round(h.attack * sr)
    const k = Math.exp(-1 / (h.tau * sr))
    let a = 1
    for (let i = 0; i < out.length; i++) {
      if (i < up) out[i] = (out[i]! * i) / up
      else {
        out[i] = out[i]! * a
        a *= k
      }
    }
    return out
  }
  for (let i = 0; i < out.length; i++) out[i] = out[i]! * f(i / sr)
  return out
}

/** a linear attack of `attack` seconds, then e^{−t/τ} */
export const hit = (attack: number, tau: number): Curve =>
  Object.assign(
    (t: number) => (t < attack ? t / attack : 1) * Math.exp(-Math.max(0, t - attack) / tau),
    { attack, tau },
  )

/** e^{−t/τ} */
export const decay = (tau: number): Curve => hit(0, tau)

/** 0 → 1 → 0 over `length` seconds as sin²(π u^skew): skew < 1 peaks early */
export const swell =
  (length: number, skew = 1): Curve =>
  (t) => {
    const u = Math.min(1, Math.max(0, t / length))
    const s = Math.sin(Math.PI * u ** skew)
    return s * s
  }

/**
 * Harmonics `Σ amps[k] sin((k+1) φ)` of the integrated frequency `freq(t)` (Hz), each left
 * out above 0.95 × Nyquist, times `amp(t)`.
 */
export function tone(n: number, sr: number, freq: Curve, amp: Curve, amps: number[] = [1]): Signal {
  const out = new Float64Array(n)
  const nyquist = sr * 0.475
  let phase = 0
  for (let i = 0; i < n; i++) {
    const f = freq(i / sr)
    const s1 = Math.sin(phase)
    let sum = amps[0]! * s1
    if (amps.length > 1) {
      // sin((k+1)φ) = 2 cos φ sin(kφ) − sin((k−1)φ)
      const twoC = 2 * Math.cos(phase)
      let previous = 0
      let current = s1
      for (let k = 1; k < amps.length && (k + 1) * f < nyquist; k++) {
        const next = twoC * current - previous
        previous = current
        current = next
        sum += amps[k]! * current
      }
    }
    out[i] = sum
    phase += (2 * Math.PI * f) / sr
    if (phase > 2 * Math.PI) phase -= 2 * Math.PI
  }
  return shape(out, sr, amp)
}

/** partials `[ratio, amp, τ]` of `f`, each a decaying sine from phase 0 (bells, metal) */
export function partials(
  seconds: number,
  sr: number,
  f: number,
  list: [number, number, number][],
): Signal {
  const out = buffer(seconds, sr)
  for (const [ratio, amp, tau] of list) {
    const fr = f * ratio
    if (fr >= sr * 0.475) continue
    const w = (2 * Math.PI * fr) / sr
    const cw = Math.cos(w)
    const sw = Math.sin(w)
    const k = Math.exp(-1 / (tau * sr))
    let c = 1
    let sn = 0
    let a = amp
    for (let i = 0; i < out.length; i++) {
      out[i] = out[i]! + a * sn
      const nc = c * cw - sn * sw
      sn = sn * cw + c * sw
      c = nc
      a *= k
    }
  }
  return out
}

/** PolyBLEP: the band-limited step correction at a discontinuity */
function blep(t: number, dt: number): number {
  if (t < dt) {
    const x = t / dt
    return x + x - x * x - 1
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt
    return x * x + x + x + 1
  }
  return 0
}

/** a band-limited square (PolyBLEP) of `freq(t)`, times `amp(t)` */
export function square(n: number, sr: number, freq: Curve, amp: Curve): Signal {
  const out = new Float64Array(n)
  let phase = 0
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const dt = Math.min(0.5, freq(t) / sr)
    let v = phase < 0.5 ? 1 : -1
    v += blep(phase, dt)
    v -= blep((phase + 0.5) % 1, dt)
    out[i] = v * amp(t)
    phase += dt
    if (phase >= 1) phase -= 1
  }
  return out
}

export type SvfMode = 'low' | 'band' | 'high'

/**
 * A state-variable filter (Zavalishin's topology-preserving form) with a cutoff that may
 * change every sample; `band` has unit gain at its centre.
 */
export function svf(
  x: Signal,
  sr: number,
  mode: SvfMode,
  cutoff: number | Curve,
  q = Math.SQRT1_2,
): Signal {
  const out = new Float64Array(x.length)
  const k = 1 / q
  let ic1 = 0
  let ic2 = 0
  const fixed = typeof cutoff === 'number'
  let g = fixed ? Math.tan((Math.PI * Math.min(cutoff, sr * 0.45)) / sr) : 0
  for (let i = 0; i < x.length; i++) {
    // a moving cutoff is updated every 8 samples
    if (!fixed && (i & 7) === 0)
      g = Math.tan((Math.PI * Math.min(Math.max(10, cutoff(i / sr)), sr * 0.45)) / sr)
    const a1 = 1 / (1 + g * (g + k))
    const a2 = g * a1
    const a3 = g * a2
    const v3 = x[i]! - ic2
    const v1 = a1 * ic1 + a2 * v3
    const v2 = ic2 + a2 * ic1 + a3 * v3
    ic1 = 2 * v1 - ic1
    ic2 = 2 * v2 - ic2
    out[i] = mode === 'low' ? v2 : mode === 'band' ? k * v1 : x[i]! - k * v1 - v2
  }
  return out
}

/** a one-pole low-pass at `cutoff` Hz */
export function lowpass(x: Signal, sr: number, cutoff: number): Signal {
  const out = new Float64Array(x.length)
  const a = 1 - Math.exp((-2 * Math.PI * Math.min(cutoff, sr * 0.45)) / sr)
  let y = 0
  for (let i = 0; i < x.length; i++) {
    y += a * (x[i]! - y)
    out[i] = y
  }
  return out
}

// ── finishing ──────────────────────────────────────────────────────────

/** the level every sound is brought to: its loudest 400 ms window, in LUFS */
export const TARGET_LUFS = -16
/** the highest sample: −1 dBFS */
export const CEILING = 10 ** (-1 / 20)

/** a biquad's coefficients, normalised (a0 = 1) */
type Biquad = [number, number, number, number, number]

function biquad(x: Signal, [b0, b1, b2, a1, a2]: Biquad): Signal {
  const out = new Float64Array(x.length)
  let x1 = 0
  let x2 = 0
  let y1 = 0
  let y2 = 0
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!
    const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1
    x1 = v
    y2 = y1
    y1 = y
    out[i] = y
  }
  return out
}

/** BS.1770's two K-weighting stages at any rate, from the RBJ cookbook formulas */
function kWeighting(sr: number): [Biquad, Biquad] {
  // stage 1: a high shelf, +4 dB above about 1.7 kHz
  let w = (2 * Math.PI * 1681.974450955533) / sr
  const A = 10 ** (3.999843853973347 / 40)
  let alpha = Math.sin(w) / (2 * 0.7071752369554196)
  const c = Math.cos(w)
  const s = 2 * Math.sqrt(A) * alpha
  let a0 = A + 1 - (A - 1) * c + s
  const shelf: Biquad = [
    (A * (A + 1 + (A - 1) * c + s)) / a0,
    (-2 * A * (A - 1 + (A + 1) * c)) / a0,
    (A * (A + 1 + (A - 1) * c - s)) / a0,
    (2 * (A - 1 - (A + 1) * c)) / a0,
    (A + 1 - (A - 1) * c - s) / a0,
  ]
  // stage 2: a high-pass at 38 Hz
  w = (2 * Math.PI * 38.13547087602444) / sr
  alpha = Math.sin(w) / (2 * 0.5003270373238773)
  const cw = Math.cos(w)
  a0 = 1 + alpha
  const high: Biquad = [
    (1 + cw) / 2 / a0,
    -(1 + cw) / a0,
    (1 + cw) / 2 / a0,
    (-2 * cw) / a0,
    (1 - alpha) / a0,
  ]
  return [shelf, high]
}

/**
 * The loudest momentary loudness (BS.1770: K-weighted mean square over 400 ms windows
 * every 100 ms, silence after the end counted) of a mono signal, in LUFS.
 */
export function loudness(x: ArrayLike<number>, sr: number): number {
  const [shelf, high] = kWeighting(sr)
  const k = biquad(biquad(Float64Array.from(x), shelf), high)
  const win = Math.round(0.4 * sr)
  const hop = Math.round(0.1 * sr)
  // a running sum of squares
  const sq = new Float64Array(k.length + 1)
  for (let i = 0; i < k.length; i++) sq[i + 1] = sq[i]! + k[i]! * k[i]!
  let most = 0
  for (let start = 0; ; start += hop) {
    const end = Math.min(k.length, start + win)
    most = Math.max(most, (sq[end]! - sq[start]!) / win)
    if (start + win >= k.length) break
  }
  return most > 0 ? -0.691 + 10 * Math.log10(most) : -Infinity
}

/**
 * What every sound gets last: a DC blocker (20 Hz), a 2 ms raised-cosine fade-in and a
 * 30 ms fade-out (15 ms for sounds under 0.2 s), then its loudest window brought to
 * TARGET_LUFS with the peak held at CEILING.
 */
export function finish(x: Signal, sr: number): Float32Array {
  const r = Math.exp((-2 * Math.PI * 20) / sr)
  let x1 = 0
  let y1 = 0
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!
    y1 = v - x1 + r * y1
    x1 = v
    x[i] = y1
  }
  const fade = (count: number, at: (j: number) => number) => {
    const n = Math.min(count, x.length)
    for (let j = 0; j < n; j++) {
      const i = at(j)
      x[i] = x[i]! * (0.5 - 0.5 * Math.cos((Math.PI * j) / n))
    }
  }
  fade(Math.round(0.002 * sr), (j) => j)
  fade(Math.round((x.length / sr < 0.2 ? 0.015 : 0.03) * sr), (j) => x.length - 1 - j)
  let peak = 0
  for (const v of x) peak = Math.max(peak, Math.abs(v))
  const level = loudness(x, sr)
  if (!peak || !Number.isFinite(level)) return new Float32Array(x.length)
  const gain = Math.min(10 ** ((TARGET_LUFS - level) / 20), CEILING / peak)
  const out = new Float32Array(x.length)
  for (let i = 0; i < x.length; i++) out[i] = x[i]! * gain
  return out
}

/**
 * Loudness as small laptop speakers play it: nothing below about 200 Hz (a 4th-order
 * high-pass), then `loudness`. A sound that is all sub-bass measures near silence here.
 */
export function laptopLoudness(x: ArrayLike<number>, sr: number): number {
  const signal = Float64Array.from(x)
  return loudness(svf(svf(signal, sr, 'high', 200), sr, 'high', 200), sr)
}
