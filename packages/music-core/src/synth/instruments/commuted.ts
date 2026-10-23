// SPDX-License-Identifier: Apache-2.0
/**
 * Commuted waveguide synthesis for plucked strings (docs/spec/music.md, Realism). A string
 * is a delay line closed by a first-order loop filter whose loss per partial was fitted to
 * the decay times measured in recordings. It is excited by a short signal that already
 * holds the body's response: body and string are linear, so the body can move in front of
 * the string ("commuted"). That excitation was measured by inverse-filtering recorded
 * notes with this same string loop (tools/analyze/commuted.ts); a model keeps its spectrum
 * per register and dynamic, and each note rebuilds it as a minimum-phase response.
 */
import { fadeIn, highpass1, release, type VoiceInput } from './voice'

/** A string loop: delay `len`, gain `g`, zero `b`, pole `a` and a tuning allpass `ap`. */
export interface Loop {
  len: number
  g: number
  b: number
  a: number
  ap: number
}

/** Loss in nepers per pass of the normalized loop filter (1+b z⁻¹)/(1+b) · (1−a)/(1−a z⁻¹) at ω. */
export function loopLoss(a: number, b: number, w: number) {
  const zero = Math.hypot(1 + b * Math.cos(w), b * Math.sin(w)) / (1 + b)
  const pole = (1 - a) / Math.hypot(1 - a * Math.cos(w), a * Math.sin(w))
  return -Math.log(zero * pole)
}

/**
 * The loop for a string at `f` Hz whose fundamental decays by 60 dB in `t60` seconds, with
 * the loop filter's zero `b` and pole `a` (higher partials lose more per pass). The delay,
 * the filter's phase delay and a first-order allpass add up to one period exactly.
 */
export function stringLoop(f: number, sr: number, t60: number, a: number, b: number): Loop {
  const period = sr / f
  const w = (2 * Math.PI * f) / sr
  const phase =
    Math.atan2(-b * Math.sin(w), 1 + b * Math.cos(w)) -
    Math.atan2(a * Math.sin(w), 1 - a * Math.cos(w))
  const filterDelay = -phase / w
  const len = Math.max(1, Math.floor(period - filterDelay - 0.5))
  const d = period - len - filterDelay
  const ap = Math.sin((w * (1 - d)) / 2) / Math.sin((w * (1 + d)) / 2)
  const perPass = Math.log(1000) / (f * t60) - loopLoss(a, b, w)
  return { len, g: Math.min(0.99999, Math.exp(-Math.max(0, perPass))), b, a, ap }
}

/**
 * Runs `excitation` (its mean removed, so no DC circulates) through the string loop and
 * adds the string to `out`. From sample `dampAt` on the loop gain drops to `dampG` (a
 * finger or the palm on the string).
 */
export function pluck(
  out: Float64Array,
  loop: Loop,
  excitation: Float64Array,
  dampAt = Infinity,
  dampG = loop.g,
) {
  const { len, b, a, ap } = loop
  const line = new Float64Array(len)
  const m = excitation.length
  const mean = m ? excitation.reduce((sum, v) => sum + v, 0) / m : 0
  const norm = 1 / (1 + b)
  let g = loop.g
  let prev = 0
  let pole = 0
  let apIn = 0
  let apOut = 0
  for (let i = 0; i < out.length; i++) {
    if (i === dampAt) g = dampG
    const slot = i % len
    const delayed = line[slot]!
    const zero = (delayed + b * prev) * norm
    prev = delayed
    pole = (1 - a) * zero + a * pole
    const all = ap * pole + apIn - ap * apOut
    apIn = pole
    apOut = all
    const y = (i < m ? excitation[i]! - mean : 0) + g * all
    line[slot] = y
    out[i] = out[i]! + y
  }
}

// ── the commuted excitation ──────────────────────────────────────────

const twiddles = new Map<number, Float64Array>()

/** In-place radix-2 complex FFT (`sign` −1 forward, +1 inverse without the 1/n). */
function fft(re: Float64Array, im: Float64Array, sign: -1 | 1) {
  const n = re.length
  let table = twiddles.get(n)
  if (!table) {
    table = Float64Array.from({ length: n }, (_, i) =>
      i % 2 ? Math.sin((Math.PI * (i - 1)) / n) : Math.cos((Math.PI * i) / n),
    )
    twiddles.set(n, table)
  }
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
    const stride = n / size
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k++) {
        // e^{sign·2πik/size}: the table holds cos and sin of 2πm/n at 2m and 2m+1
        const wr = table[2 * k * stride]!
        const wi = sign * table[2 * k * stride + 1]!
        const a = start + k
        const b = a + size / 2
        const tr = re[b]! * wr - im[b]! * wi
        const ti = re[b]! * wi + im[b]! * wr
        re[b] = re[a]! - tr
        im[b] = im[a]! - ti
        re[a] = re[a]! + tr
        im[a] = im[a]! + ti
      }
    }
  }
}

/**
 * The minimum-phase response, `length` samples, whose magnitude is e^`logMagnitude`
 * (natural log, bins 0..size/2 of an FFT of `size`), by folding the real cepstrum.
 */
export function minimumPhase(logMagnitude: Float64Array, length: number): Float64Array {
  const size = (logMagnitude.length - 1) * 2
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  for (let k = 0; k <= size / 2; k++) re[k] = re[(size - k) % size] = logMagnitude[k]!
  fft(re, im, 1)
  // causal cepstrum: c[0], 2c[n] for 0 < n < size/2, c[size/2]
  for (let i = 0; i < size; i++) {
    re[i] = i === 0 || i === size / 2 ? re[i]! / size : i < size / 2 ? (2 * re[i]!) / size : 0
    im[i] = 0
  }
  fft(re, im, -1)
  for (let k = 0; k < size; k++) {
    const m = Math.exp(re[k]!)
    const phase = im[k]!
    re[k] = m * Math.cos(phase)
    im[k] = m * Math.sin(phase)
  }
  fft(re, im, 1)
  const out = new Float64Array(length)
  for (let i = 0; i < length; i++) {
    // a half-cosine fade over the second half keeps the cut silent
    const fade =
      i < length / 2 ? 1 : 0.5 + 0.5 * Math.cos((Math.PI * (i - length / 2)) / (length / 2))
    out[i] = (re[i]! / size) * fade
  }
  return out
}

/**
 * A plucked instrument's excitation, measured: per register anchor (MIDI) and dynamic
 * (pp, mf, ff), its level in third-octave bands from 50 Hz (dB), and the body's finer
 * resonances below 1.5 kHz (dB per 1/24 octave from 40 Hz) on top of them.
 */
export interface ExcitationModel {
  anchors: number[]
  /** `[anchor][dynamic][band]` dB */
  bands: number[][][]
  detail: number[]
}

/** A measured plucked instrument: its excitation and, per register, its string loop. */
export interface PluckedModel extends ExcitationModel {
  /** `[midi, t60 of the fundamental in seconds, loop pole a, loop zero b]`, ascending */
  loop: number[][]
}

/** The velocities the pp, mf and ff analyses play at (tools/analyze/audio.ts). */
const DYNAMICS = [0.3, 0.6, 1]

/** Linear interpolation of `values` at fractional index `x`, held at both ends. */
function at(values: ArrayLike<number>, x: number) {
  if (x <= 0) return values[0]!
  if (x >= values.length - 1) return values[values.length - 1]!
  const i = Math.floor(x)
  return values[i]! + (values[i + 1]! - values[i]!) * (x - i)
}

/** Fractional index of `v` in the ascending `grid`, held at both ends. */
function position(grid: number[], v: number) {
  if (v <= grid[0]!) return 0
  const i = grid.findIndex((g) => g >= v)
  if (i < 0) return grid.length - 1
  return i - 1 + (v - grid[i - 1]!) / (grid[i]! - grid[i - 1]!)
}

/**
 * The excitation for one note: the model's bands at `midi` and `vel` (interpolated in dB),
 * tilted by `tilt` dB per octave above 1 kHz, with the body detail, as a minimum-phase
 * response `length` samples long at `sr`.
 */
export function excitation(
  model: ExcitationModel,
  midi: number,
  vel: number,
  sr: number,
  length: number,
  tilt = 0,
): Float64Array {
  const x = position(model.anchors, midi)
  const y = position(DYNAMICS, vel)
  const count = model.bands[0]![0]!.length
  const bands = Float64Array.from({ length: count }, (_, b) => {
    const row = (d: number) =>
      at(
        Float64Array.from(model.bands, (a) => a[d]![b]!),
        x,
      )
    return at([row(0), row(1), row(2)], y)
  })
  let size = 2
  while (size < 2 * length) size *= 2
  const log = new Float64Array(size / 2 + 1)
  for (let k = 0; k <= size / 2; k++) {
    const f = Math.max(1, (k * sr) / size)
    const db =
      at(bands, 3 * Math.log2(f / 50)) +
      (f < 1500 ? at(model.detail, 24 * Math.log2(f / 40)) : 0) +
      tilt * Math.max(0, Math.log2(f / 1000))
    log[k] = (db * Math.LN10) / 20
  }
  return minimumPhase(log, length)
}

/**
 * The plucking-position comb: the wave reflected from the near end of the string,
 * `position` of its length from the bridge, cancels every 1/position-th partial.
 */
function comb(x: Float64Array, f: number, sr: number, position: number): Float64Array {
  const delay = (position * sr) / f
  const whole = Math.floor(delay)
  const frac = delay - whole
  const out = new Float64Array(x.length + whole + 1)
  for (let i = 0; i < out.length; i++) {
    const j = i - whole
    const reflected =
      (j >= 0 ? (x[j] ?? 0) * (1 - frac) : 0) + (j >= 1 ? (x[j - 1] ?? 0) * frac : 0)
    out[i] = (x[i] ?? 0) - reflected
  }
  return out
}

export interface PluckOptions {
  /** multiplies the measured decay times */
  decay: number
  /** shifts the excitation's dynamic: −1 a pp timbre at any velocity, +1 an ff one */
  brightness: number
  /** 0: the measured, average plucking point; above, a comb at that fraction */
  position: number
  /** dB per octave added above 1 kHz to the excitation (a pick, steel strings) */
  tilt: number
  /** scales the loop filter's extra loss of the upper partials (1: measured) */
  treble: number
  /** seconds of the fade after the key is released */
  release: number
  /** peak level of the note */
  level: number
}

/** Seconds a note of a measured plucked string has its loop damped after release. */
const DAMPED_T60 = 0.12
/** Samples of measured excitation: the body response has died away by then. */
const EXCITATION_SECONDS = 0.09

/** One note of a measured plucked string (commuted waveguide). */
export function commutedNote(v: VoiceInput, model: PluckedModel, o: PluckOptions): Float64Array {
  const { f, midi, hold, vel, sr, n } = v
  const x = position(
    model.loop.map((r) => r[0]!),
    midi,
  )
  const t60 =
    at(
      Float64Array.from(model.loop, (r) => r[1]!),
      x,
    ) * o.decay
  const a = at(
    Float64Array.from(model.loop, (r) => r[2]!),
    x,
  )
  // the zero tends to −a, where the loop filter is flat: `treble` scales the difference
  const b =
    -a +
    (at(
      Float64Array.from(model.loop, (r) => r[3]!),
      x,
    ) +
      a) *
      o.treble
  const timbre = Math.min(1, Math.max(0.3, vel + 0.35 * o.brightness))
  let ex = excitation(model, midi, timbre, sr, Math.round(EXCITATION_SECONDS * sr), o.tilt)
  if (o.position > 0) ex = comb(ex, f, sr, o.position)
  const out = new Float64Array(n)
  const stop = Math.round(hold * sr)
  pluck(out, stringLoop(f, sr, t60, a, b), ex, stop, stringLoop(f, sr, DAMPED_T60, a, b).g)
  highpass1(out, 20, sr)
  fadeIn(out, sr, 0.0005)
  let peak = 0
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]!))
  const gain = peak > 0 ? o.level / peak : 0
  for (let i = 0; i < n; i++) out[i] = out[i]! * gain
  release(out, sr, hold, o.release)
  return out
}
