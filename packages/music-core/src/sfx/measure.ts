// SPDX-License-Identifier: Apache-2.0
/**
 * Where a sound peaks (docs/spec/sound-effects.md, Placed and synthesized sounds ›
 * Alignment): the energy centre of its loudest 10 ms. The sound ops align by it, and the
 * built-ins' metadata (`./meta`) lists it, so both say the same.
 */

/**
 * The frame of a sound's peak: the 10 ms window with the largest sum of squares (the first
 * if several tie), then the squared-sample-weighted mean position inside it. 0 for silence.
 */
export function peakFrame(x: ArrayLike<number>, rate: number): number {
  const w = Math.max(1, Math.min(x.length, Math.round(0.01 * rate)))
  let sum = 0
  for (let i = 0; i < w; i++) sum += x[i]! * x[i]!
  let best = sum
  let start = 0
  for (let i = w; i < x.length; i++) {
    sum += x[i]! * x[i]! - x[i - w]! * x[i - w]!
    // a small margin, so rounding in the running sum never moves a tie later
    if (sum > best * (1 + 1e-9) + 1e-30) {
      best = sum
      start = i - w + 1
    }
  }
  let energy = 0
  let moment = 0
  for (let i = start; i < start + w; i++) {
    const e = x[i]! * x[i]!
    energy += e
    moment += e * i
  }
  return energy > 0 ? Math.round(moment / energy) : 0
}
