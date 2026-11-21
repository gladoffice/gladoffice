// SPDX-License-Identifier: Apache-2.0
/**
 * The compressor and the limiter (docs/spec/audio.md, More effects › Compressor and
 * limiter), offline on a selection's channels. The channels are linked: the loudest one
 * drives one gain for all, so the stereo image holds. Loaded with the first batch that
 * needs them.
 */
import type { Channels } from './model'

const fromDb = (db: number) => 10 ** (db / 20)
/** a one-pole smoother's coefficient for a time constant in milliseconds */
const pole = (ms: number, rate: number) => (ms > 0 ? Math.exp(-1000 / (ms * rate)) : 0)

/** the loudest channel's magnitude at frame `i` */
function levelAt(channels: Channels, i: number): number {
  let m = 0
  for (const c of channels) {
    const v = Math.abs(c[i]!)
    if (v > m) m = v
  }
  return m
}

interface CompressorSettings {
  /** dBFS where the compression starts */
  thresholdDb: number
  /** how many dB in for one dB out above the threshold */
  ratio: number
  attackMs: number
  releaseMs: number
  /** dB added after the compression */
  makeupDb: number
}

/**
 * A feed-forward compressor with a peak detector and a hard knee: above the threshold the
 * level rises only 1/ratio as fast. The gain reduction (in dB) moves toward its target with
 * the attack time while it grows and the release time while it shrinks.
 */
export function compress(channels: Channels, rate: number, s: CompressorSettings): Channels {
  const length = channels[0]?.length ?? 0
  const attack = pole(s.attackMs, rate)
  const release = pole(s.releaseMs, rate)
  const slope = 1 - 1 / Math.max(1, s.ratio)
  const makeup = s.makeupDb
  let reduction = 0
  for (let i = 0; i < length; i++) {
    const level = levelAt(channels, i)
    const over = level > 0 ? 20 * Math.log10(level) - s.thresholdDb : 0
    const target = over > 0 ? over * slope : 0
    const k = target > reduction ? attack : release
    reduction = target + (reduction - target) * k
    const g = fromDb(makeup - reduction)
    for (const c of channels) c[i]! *= g
  }
  return channels
}

export interface LimiterSettings {
  /** dB added before the limiting */
  gainDb: number
  /** dBFS no sample goes above */
  ceilingDb: number
  releaseMs: number
}

/** how far ahead the limiter sees a peak coming */
const LIMITER_LOOKAHEAD_MS = 5

/**
 * A brick-wall limiter with lookahead. Each frame needs at most `ceiling / level`; the gain
 * is the least of that over the next lookahead (a sliding minimum), averaged over the
 * lookahead so it glides down before a peak, and comes back with the release time. Every
 * value the average takes covers the frame itself, so no sample ends above the ceiling.
 */
export function limit(channels: Channels, rate: number, s: LimiterSettings): Channels {
  const gains = limiterGains(channels, rate, s)
  const ceiling = fromDb(s.ceilingDb)
  for (let i = 0; i < gains.length; i++)
    for (const c of channels) {
      const v = c[i]! * gains[i]!
      // float rounding never pushes a sample past the ceiling
      c[i] = v > ceiling ? ceiling : v < -ceiling ? -ceiling : v
    }
  return channels
}

/** the limiter's gain for each frame (the pre-gain included), without changing the channels */
export function limiterGains(channels: Channels, rate: number, s: LimiterSettings): Float32Array {
  const length = channels[0]?.length ?? 0
  const gains = new Float32Array(length)
  if (!length) return gains
  const pre = fromDb(s.gainDb)
  const ceiling = fromDb(s.ceilingDb)
  const ahead = Math.max(1, Math.round((LIMITER_LOOKAHEAD_MS / 1000) * rate))
  // what each frame needs on its own
  const need = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    const level = levelAt(channels, i) * pre
    need[i] = level > ceiling ? ceiling / level : 1
  }
  // the least need over [i, i + ahead] (a monotonic queue of frame indices)
  const least = new Float32Array(length)
  const queue = new Int32Array(length)
  let head = 0
  let tail = 0
  let next = 0
  for (let i = 0; i < length; i++) {
    const last = Math.min(length - 1, i + ahead)
    for (; next <= last; next++) {
      while (tail > head && need[queue[tail - 1]!]! >= need[next]!) tail--
      queue[tail++] = next
    }
    while (queue[head]! < i) head++
    least[i] = need[queue[head]!]!
  }
  // the mean of `least` over [i - ahead, i]: each of those windows holds frame i
  const release = pole(s.releaseMs, rate)
  let sum = 0
  let gain = 1
  for (let i = 0; i < length; i++) {
    sum += least[i]!
    if (i > ahead) sum -= least[i - ahead - 1]!
    const mean = sum / Math.min(i + 1, ahead + 1)
    // down at once to the mean, back up with the release
    gain = Math.min(mean, 1 - (1 - gain) * release)
    gains[i] = Math.min(gain, need[i]!) * pre
  }
  return gains
}
