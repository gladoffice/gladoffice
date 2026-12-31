// SPDX-License-Identifier: Apache-2.0
/**
 * The interface every instrument family implements (docs/spec/music.md, Instrument
 * families) and the small DSP blocks they share: envelopes, one-pole and biquad
 * filters, and a tuned Karplus-Strong string. Everything is deterministic: randomness
 * comes only from the event's `rng`.
 */
import type { ParamSpec, PresetGroup } from '../../model'
import type { PhraseNote } from '../../sing/phrases'
import type { Random } from '../prng'

export type Params = Record<string, number>

export const mtof = (m: number) => 440 * 2 ** ((m - 69) / 12)

export interface VoiceContext {
  /** Previous monophonic MIDI pitch, only when its held duration reaches this onset. */
  previousMidi?: number
  /** Played pizzicato (docs/spec/music.md, Schema 3): voices with `pizzicato` pluck. */
  pizz?: boolean
  /** A voice that `sings`: the notes and syllables of the phrase the event stands for. */
  phrase?: PhraseNote[]
}

export interface VoiceInput extends VoiceContext {
  /** frequency in Hz of the pitch (of `midi`) */
  f: number
  /** the MIDI pitch; a drum may use it to choose a stroke */
  midi: number
  /** seconds the note is held */
  hold: number
  /** velocity 0-1, for timbre only: the caller scales the amplitude by it */
  vel: number
  /** the track's parameters, every one present */
  p: Params
  sr: number
  /** samples to render: `ceil(seconds(p, hold) · sr)` */
  n: number
  rng: Random
}

export interface Voice {
  /** where the editor's preset menu lists it */
  group: PresetGroup
  /** who wrote the voice: a person or the model and effort (e.g. "GPT 6 Astra xhigh") */
  author: string
  /** the recordings a data-driven voice was fitted to, with their provenance */
  source?: string
  /** data files (in `models/`) the voice needs, loaded on demand before it renders */
  data?: string[]
  /** playable MIDI range */
  range: [number, number]
  params: Record<string, ParamSpec>
  /** percussion: one render per event, never divided by the pitch count */
  drum?: true
  /** Request explicit previous-pitch context for connected monophonic notes. */
  legato?: true
  /** Renders whole phrases with their words (docs/spec/music/singer.md). */
  sings?: true
  /** A string's pizzicato: plucked instead of bowed. */
  pizzicato?: Pick<Voice, 'seconds' | 'render'>
  /** How long the event sounds, in seconds, for a note held `hold` seconds. */
  seconds(p: Params, hold: number): number
  /**
   * One pitch at unit velocity scale, peak near 0.5-0.9 at `vel` 1. The output must start
   * at 0 and be silent at its end.
   */
  render(v: VoiceInput): Float64Array
}

// ── envelopes ─────────────────────────────────────────────────────────

/** Multiplies the first `seconds` by a linear ramp from 0. */
export function fadeIn(out: Float64Array, sr: number, seconds: number) {
  const len = Math.min(out.length, Math.max(1, Math.round(seconds * sr)))
  for (let i = 0; i < len; i++) out[i] = out[i]! * (i / len)
}

/**
 * Multiplies by 1 until `hold` seconds, then a linear fade to 0 over `release` seconds;
 * samples after that are 0.
 */
export function release(out: Float64Array, sr: number, hold: number, rel: number) {
  const start = Math.max(0, Math.round(hold * sr))
  const len = Math.max(1, Math.round(rel * sr))
  for (let i = start; i < out.length; i++) {
    const k = i - start
    out[i] = k >= len ? 0 : out[i]! * (1 - k / len)
  }
}

/** Multiplies by e^{-rate t}. */
export function decay(out: Float64Array, sr: number, rate: number) {
  const k = Math.exp(-rate / sr)
  let a = 1
  for (let i = 0; i < out.length; i++) {
    out[i] = out[i]! * a
    a *= k
  }
}

// ── filters (in place) ────────────────────────────────────────────────

/** One-pole lowpass at `cutoff` Hz. */
export function lowpass1(x: Float64Array, cutoff: number, sr: number) {
  const a = 1 - Math.exp((-2 * Math.PI * Math.min(cutoff, sr * 0.45)) / sr)
  let y = 0
  for (let i = 0; i < x.length; i++) {
    y += a * (x[i]! - y)
    x[i] = y
  }
}

/** One-pole highpass at `cutoff` Hz (also removes DC). */
export function highpass1(x: Float64Array, cutoff: number, sr: number) {
  const a = Math.exp((-2 * Math.PI * cutoff) / sr)
  let x1 = 0
  let y = 0
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!
    y = a * (y + v - x1)
    x1 = v
    x[i] = y
  }
}

type BiquadKind = 'lowpass' | 'highpass' | 'bandpass' | 'peak'

/**
 * An RBJ biquad (Audio EQ Cookbook). `bandpass` has 0 dB peak gain; `peak` boosts or cuts
 * `gainDb` around `f0`.
 */
export function biquad(
  x: Float64Array,
  kind: BiquadKind,
  f0: number,
  q: number,
  sr: number,
  gainDb = 0,
) {
  const w = (2 * Math.PI * Math.min(f0, sr * 0.45)) / sr
  const cw = Math.cos(w)
  const alpha = Math.sin(w) / (2 * q)
  const A = 10 ** (gainDb / 40)
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number
  switch (kind) {
    case 'lowpass':
      b0 = (1 - cw) / 2
      b1 = 1 - cw
      b2 = b0
      a0 = 1 + alpha
      a1 = -2 * cw
      a2 = 1 - alpha
      break
    case 'highpass':
      b0 = (1 + cw) / 2
      b1 = -(1 + cw)
      b2 = b0
      a0 = 1 + alpha
      a1 = -2 * cw
      a2 = 1 - alpha
      break
    case 'bandpass':
      b0 = alpha
      b1 = 0
      b2 = -alpha
      a0 = 1 + alpha
      a1 = -2 * cw
      a2 = 1 - alpha
      break
    case 'peak':
      b0 = 1 + alpha * A
      b1 = -2 * cw
      b2 = 1 - alpha * A
      a0 = 1 + alpha / A
      a1 = -2 * cw
      a2 = 1 - alpha / A
      break
  }
  b0 /= a0
  b1 /= a0
  b2 /= a0
  a1 /= a0
  a2 /= a0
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
    x[i] = y
  }
}

// ── strings ───────────────────────────────────────────────────────────

/**
 * A Karplus-Strong string tuned to `f` within a fraction of a cent: a delay line, a
 * one-zero loss filter `(1 − b) + b z⁻¹` (b in [0, 0.5]: higher is darker) and a
 * first-order allpass for the fractional rest of the period. `excitation` is fed in
 * without its mean, so no DC circulates; the fundamental decays by 60 dB in `t60` seconds
 * (as far as the loss filter allows). Adds the string's output to `out`.
 */
export function pluckedString(
  out: Float64Array,
  f: number,
  sr: number,
  excitation: Float64Array,
  t60: number,
  b: number,
) {
  const period = sr / f
  const w = (2 * Math.PI * f) / sr
  // phase delay of the loss filter at the fundamental, and its gain there
  const re = 1 - b + b * Math.cos(w)
  const im = -b * Math.sin(w)
  const lossDelay = -Math.atan2(im, re) / w
  const lossGain = Math.hypot(re, im)
  const len = Math.max(1, Math.floor(period - lossDelay - 0.5))
  const d = period - len - lossDelay
  const c = Math.sin((w * (1 - d)) / 2) / Math.sin((w * (1 + d)) / 2)
  const g = Math.min(0.99999, 10 ** (-3 / (f * t60)) / lossGain)
  const line = new Float64Array(len)
  let prev = 0
  let apIn = 0
  let apOut = 0
  const m = excitation.length
  const mean = m ? excitation.reduce((sum, v) => sum + v, 0) / m : 0
  for (let i = 0; i < out.length; i++) {
    const slot = i % len
    const delayed = line[slot]!
    const lp = (1 - b) * delayed + b * prev
    prev = delayed
    const ap = c * lp + apIn - c * apOut
    apIn = lp
    apOut = ap
    const y = (i < m ? excitation[i]! - mean : 0) + g * ap
    line[slot] = y
    out[i] = out[i]! + y
  }
}
