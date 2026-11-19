// SPDX-License-Identifier: Apache-2.0
/**
 * Seamless loops for the sound effects (SFX1): a recipe renders a little more than its length
 * and `seamless` folds the extra into the start with an equal-power crossfade, so the last
 * sample runs on into the first. `finishLoop` is `finish` (dsp.ts) for a loop: the mean
 * removed instead of the DC blocker and no fades, both of which would break the join, then
 * the same loudness target and peak ceiling, measured across the join.
 */
import { CEILING, TARGET_LUFS, loudness, type Signal } from './dsp'

/** the crossfade every loop uses unless its recipe says otherwise: 0.25 s */
export const LOOP_FADE = 0.25

/**
 * `x` holds `seconds + fade` seconds; returns `seconds` of it with the last `fade` seconds
 * crossfaded (equal power) into the start, so out[n − 1] → out[0] continues as x[n − 1] → x[n].
 */
export function seamless(x: Signal, sr: number, seconds: number, fade = LOOP_FADE): Signal {
  const n = Math.round(seconds * sr)
  const f = Math.min(Math.round(fade * sr), x.length - n)
  if (f < 1) throw new Error(`seamless: the signal needs ${fade} s more than the loop`)
  const out = x.slice(0, n)
  for (let i = 0; i < f; i++) {
    const a = (Math.PI / 2) * (i / f)
    out[i] = x[i]! * Math.sin(a) + x[n + i]! * Math.cos(a)
  }
  return out
}

/** a loop's finishing: no DC (its mean removed), then TARGET_LUFS with the peak at CEILING or below */
export function finishLoop(x: Signal, sr: number): Float32Array {
  let mean = 0
  for (const v of x) mean += v
  mean /= x.length
  const y = Float64Array.from(x, (v) => v - mean)
  let peak = 0
  for (const v of y) peak = Math.max(peak, Math.abs(v))
  // the loudest window may straddle the join: measure the loop played twice
  const twice = new Float64Array(y.length * 2)
  twice.set(y)
  twice.set(y, y.length)
  const level = loudness(twice, sr)
  if (!peak || !Number.isFinite(level)) return new Float32Array(y.length)
  const gain = Math.min(10 ** ((TARGET_LUFS - level) / 20), CEILING / peak)
  const out = new Float32Array(y.length)
  for (let i = 0; i < y.length; i++) out[i] = y[i]! * gain
  return out
}
