// SPDX-License-Identifier: Apache-2.0
/**
 * High-pass and low-pass filters and de-click (docs/spec/audio.md, More effects › Filters
 * and de-click), offline on a selection's channels. Loaded with the first batch that needs
 * them.
 */
import { biquad, type Biquad } from './effects'
import type { Channels } from './model'

/** Butterworth sections for a slope of `slope` dB per octave (12, 24, 36 or 48) */
function butterworth(type: 'high' | 'low', freq: number, slope: number, rate: number): Biquad[] {
  const order = 2 * Math.max(1, Math.round(slope / 12))
  const w = (2 * Math.PI * Math.min(freq, rate * 0.49)) / rate
  const cos = Math.cos(w)
  const sections: Biquad[] = []
  for (let k = 1; k <= order / 2; k++) {
    const q = 1 / (2 * Math.cos(((2 * k - 1) * Math.PI) / (2 * order)))
    const alpha = Math.sin(w) / (2 * q)
    const a0 = 1 + alpha
    const b1 = type === 'low' ? 1 - cos : -(1 + cos)
    const b0 = type === 'low' ? (1 - cos) / 2 : (1 + cos) / 2
    sections.push([b0 / a0, b1 / a0, b0 / a0, (-2 * cos) / a0, (1 - alpha) / a0])
  }
  return sections
}

/** a Butterworth high-pass or low-pass at `freq` Hz, `slope` dB per octave */
export function passFilter(
  channels: Channels,
  rate: number,
  type: 'high' | 'low',
  freq: number,
  slope: number,
): Channels {
  const sections = butterworth(type, freq, slope, rate)
  for (const c of channels) for (const s of sections) biquad(c, s)
  return channels
}

interface DeclickSettings {
  /** how many times its surroundings' level a jump must be to count as a click */
  threshold: number
  /** ms: a longer burst is sound, not a click, and stays */
  maxLengthMs: number
}

/** the stretches [from, to) of frames whose jump stands out from the sound around them */
function findClicks(channels: Channels, rate: number, s: DeclickSettings): [number, number][] {
  const length = channels[0]?.length ?? 0
  if (length < 8) return []
  // the error of predicting each frame from the two before, over every channel
  const error = new Float32Array(length)
  for (const c of channels)
    for (let i = 2; i < length; i++) {
      const e = Math.abs(c[i]! - 2 * c[i - 1]! + c[i - 2]!)
      if (e > error[i]!) error[i] = e
    }
  // its mean over 10 ms around each frame (prefix sums)
  const half = Math.max(4, Math.round(0.005 * rate))
  const sums = new Float64Array(length + 1)
  for (let i = 0; i < length; i++) sums[i + 1] = sums[i]! + error[i]!
  const longest = Math.max(1, Math.round((s.maxLengthMs / 1000) * rate))
  const clicks: [number, number][] = []
  let from = -1
  let last = -1
  const close = () => {
    // the frames the jump touched: the prediction error spreads two frames after it
    const a = Math.max(2, from - 1)
    const b = Math.min(length - 2, last + 1)
    if (b > a && b - a <= longest) clicks.push([a, b])
    from = -1
  }
  for (let i = 2; i < length; i++) {
    const lo = Math.max(0, i - half)
    const hi = Math.min(length, i + half + 1)
    const mean = (sums[hi]! - sums[lo]!) / (hi - lo)
    if (error[i]! > s.threshold * mean && error[i]! > 1e-4) {
      if (from >= 0 && i - last > 2) close()
      if (from < 0) from = i
      last = i
    }
  }
  if (from >= 0) close()
  return clicks
}

/** each click replaced by a curve that joins the sound on both sides (cubic Hermite) */
export function declick(channels: Channels, rate: number, s: DeclickSettings): Channels {
  for (const [a, b] of findClicks(channels, rate, s))
    for (const c of channels) {
      // the good frames on each side and the slopes there
      const p0 = c[a - 1]!
      const p1 = c[b]!
      const m0 = p0 - c[a - 2]!
      const m1 = c[b + 1]! - p1
      const n = b - a + 1
      for (let i = a; i < b; i++) {
        const t = (i - a + 1) / n
        const t2 = t * t
        const t3 = t2 * t
        c[i] =
          (2 * t3 - 3 * t2 + 1) * p0 +
          (t3 - 2 * t2 + t) * n * m0 +
          (-2 * t3 + 3 * t2) * p1 +
          (t3 - t2) * n * m1
      }
    }
  return channels
}
