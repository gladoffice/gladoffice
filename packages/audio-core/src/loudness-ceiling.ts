// SPDX-License-Identifier: Apache-2.0
/**
 * loudnessMatch with a true-peak ceiling (docs/spec/audio.md, AI › Length, gaps and the
 * loudness ceiling): one gain to the target, the limiter under the ceiling, then the
 * loudness measured again and the gain corrected for what the limiter took. The answer is
 * a gain per frame, so the caller can put it on one range or on every track of a mix.
 * Loaded with the batch that needs it.
 */
import { OpError } from '@gladoffice/platform/op-catalog'
import { limiterGains } from './dynamics'
import { loudness } from './effects'
import { mix } from './mix'
import type { AudioDoc, Channels } from './model'
import type { AudioOp, FilmHelpers } from './ops'
import { truePeak } from './true-peak'

const fromDb = (db: number) => 10 ** (db / 20)
const toDb = (x: number) => 20 * Math.log10(x)
/** how close to the target the loudness must come before the rounds stop, in LU */
const CLOSE = 0.1
const ROUNDS = 6

interface CeilingFit {
  /** the linear gain for each frame of the measured channels */
  gains: Float32Array
  lufs: number
  /** dBTP */
  truePeakDb: number
}

/** `x` times its gains, as new buffers */
function applied(x: Channels, gains: Float32Array): Channels {
  return x.map((c) => {
    const out = new Float32Array(c.length)
    for (let i = 0; i < c.length; i++) out[i] = c[i]! * gains[i]!
    return out
  })
}

/**
 * The gains that bring `x` to `target` LUFS with its true peak at or under `ceilingDb`.
 * The limiter works on sample peaks, so when the true peak still pokes over, its ceiling
 * goes down by the excess and it runs again. `x` is not changed; it must not be silent.
 */
export function fitLoudness(
  x: Channels,
  rate: number,
  target: number,
  ceilingDb: number,
): CeilingFit {
  let db = target - loudness(x, rate)
  let sampleCeiling = ceilingDb
  let gains: Float32Array = new Float32Array(0)
  let out: Channels = x
  // the last round's gain and loudness under the same ceiling, for the slope
  let last: { db: number; lufs: number } | undefined
  for (let round = 0; round < ROUNDS; round++) {
    gains = limiterGains(x, rate, { gainDb: db, ceilingDb: sampleCeiling, releaseMs: 50 })
    out = applied(x, gains)
    const over = toDb(truePeak(out)) - ceilingDb
    const lufs = loudness(out, rate)
    const off = target - lufs
    if (Math.abs(off) <= CLOSE && over <= 0) break
    // the limiter flattens the gain's effect: a dB of gain brings less than a dB of loudness
    const slope =
      last && db !== last.db ? Math.min(1, Math.max(0.1, (lufs - last.lufs) / (db - last.db))) : 1
    if (over > 0) {
      sampleCeiling -= over + 0.01
      last = undefined
    } else last = { db, lufs }
    db += off / slope
  }
  // the last guard: a plain gain, should the limiter's rounds leave a true peak over
  const tp = truePeak(out)
  const over = toDb(tp) - ceilingDb
  if (over > 0) {
    const k = fromDb(-over - 0.001)
    for (let i = 0; i < gains.length; i++) gains[i]! *= k
    out = applied(x, gains)
  }
  return { gains, lufs: loudness(out, rate), truePeakDb: toDb(truePeak(out)) }
}

/**
 * loudnessMatch with `truePeakCeilingDb`: on the range, or with no track, range or
 * selection on the mix, where the limiter's gain moves every track's clips together
 */
export function loudnessWithCeiling(
  state: { doc: AudioDoc },
  op: AudioOp,
  target: number,
  whole: boolean,
  h: FilmHelpers,
): string {
  const { doc } = state
  const ceiling = op.truePeakCeilingDb as number
  const silent = () =>
    new OpError(
      `the ${whole ? 'mix' : 'range'} is silent or shorter than 0.4 s: loudness cannot be measured`,
      'op_rejected',
    )
  let result: CeilingFit | undefined
  const reached = () =>
    `${Math.round(result!.lufs * 10) / 10} LUFS, true peak ${Math.round(result!.truePeakDb * 10) / 10} dBTP`
  if (whole) {
    const all = mix(doc)
    if (!Number.isFinite(loudness(all, doc.sampleRate))) throw silent()
    result = fitLoudness(all, doc.sampleRate, target, ceiling)
    const { gains } = result
    h.scaleSound((part, at) => {
      for (const c of part) for (let i = 0; i < c.length; i++) c[i]! *= gains[at + i] ?? 1
      return part
    })
    return `loudness to ${target} LUFS with the true peak at most ${ceiling} dBTP on the mix (every track): ${reached()}`
  }
  const label = h.effect(
    op,
    `loudness to ${target} LUFS, true peak at most ${ceiling} dBTP, on`,
    (c, r) => {
      if (!Number.isFinite(loudness(c, r))) throw silent()
      result = fitLoudness(c, r, target, ceiling)
      const { gains } = result
      for (const x of c) for (let i = 0; i < x.length; i++) x[i]! *= gains[i]!
      return c
    },
  )
  return `${label}: ${reached()}`
}
