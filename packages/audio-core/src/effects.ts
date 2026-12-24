// SPDX-License-Identifier: Apache-2.0
/**
 * The light effects (docs/spec/audio.md, Editor › Effects). Each takes the selection's
 * channels and returns the result; one that keeps the length may change its input.
 * Noise reduction (`./noise`) and tempo and pitch (`./stretch`) load on use.
 */
import type { Channels } from './model'

const fromDb = (db: number) => 10 ** (db / 20)

export function gain(channels: Channels, db: number): Channels {
  const k = fromDb(db)
  for (const c of channels) for (let i = 0; i < c.length; i++) c[i]! *= k
  return channels
}

export function peakOf(channels: Channels): number {
  let m = 0
  for (const c of channels) for (let i = 0; i < c.length; i++) m = Math.max(m, Math.abs(c[i]!))
  return m
}

/** one gain for every channel, so the loudest peak reaches `db` dBFS */
export function normalize(channels: Channels, db = -1): Channels {
  const peak = peakOf(channels)
  return peak ? gain(channels, db - 20 * Math.log10(peak)) : channels
}

/** from silence at the first sample up to full level at the last */
export function fadeIn(channels: Channels): Channels {
  for (const c of channels) {
    const n = c.length - 1
    for (let i = 0; i <= n; i++) c[i]! *= n ? i / n : 0
  }
  return channels
}

export function fadeOut(channels: Channels): Channels {
  for (const c of channels) {
    const n = c.length - 1
    for (let i = 0; i <= n; i++) c[i]! *= n ? (n - i) / n : 0
  }
  return channels
}

/**
 * `out` fading out while `into` fades in over the same frames, at equal power (a quarter
 * sine and cosine), so the level holds through the overlap; written into `out`
 */
export function crossfade(out: Channels, into: Channels): Channels {
  out.forEach((c, ch) => {
    const b = into[ch]!
    const n = c.length
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) / n) * (Math.PI / 2)
      c[i] = c[i]! * Math.cos(t) + b[i]! * Math.sin(t)
    }
  })
  return out
}

export function reverse(channels: Channels): Channels {
  for (const c of channels) c.reverse()
  return channels
}

/** a biquad's coefficients, normalized: [b0, b1, b2, a1, a2] */
export type Biquad = [number, number, number, number, number]

export function biquad(channel: Float32Array, [b0, b1, b2, a1, a2]: Biquad): void {
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0
  for (let i = 0; i < channel.length; i++) {
    const x = channel[i]!
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
    channel[i] = y
  }
}

/** RBJ Audio EQ Cookbook filters */
function cookbook(
  type: 'low' | 'peak' | 'high',
  freq: number,
  db: number,
  q: number,
  rate: number,
): Biquad {
  const a = 10 ** (db / 40)
  const w = (2 * Math.PI * freq) / rate
  const cos = Math.cos(w)
  const alpha = Math.sin(w) / (2 * q)
  let b: [number, number, number], d: [number, number, number]
  if (type === 'peak') {
    b = [1 + alpha * a, -2 * cos, 1 - alpha * a]
    d = [1 + alpha / a, -2 * cos, 1 - alpha / a]
  } else {
    const s = 2 * Math.sqrt(a) * alpha
    const sign = type === 'low' ? 1 : -1
    b = [
      a * (a + 1 - sign * (a - 1) * cos + s),
      sign * 2 * a * (a - 1 - sign * (a + 1) * cos),
      a * (a + 1 - sign * (a - 1) * cos - s),
    ]
    d = [
      a + 1 + sign * (a - 1) * cos + s,
      -sign * 2 * (a - 1 + sign * (a + 1) * cos),
      a + 1 + sign * (a - 1) * cos - s,
    ]
  }
  return [b[0] / d[0], b[1] / d[0], b[2] / d[0], d[1] / d[0], d[2] / d[0]]
}

/** the EQ's bands: a low shelf, three peaks, a high shelf (Hz) */
export const EQ_BANDS = [100, 400, 1500, 5000, 10000] as const

/** five gains in dB, one per band of `EQ_BANDS` */
export function eq(channels: Channels, rate: number, gains: readonly number[]): Channels {
  const filters = EQ_BANDS.flatMap((freq, i) => {
    const db = gains[i] ?? 0
    if (!db || freq >= rate / 2) return []
    const type = i === 0 ? 'low' : i === EQ_BANDS.length - 1 ? 'high' : 'peak'
    return [cookbook(type, freq, db, type === 'peak' ? 1.2 : Math.SQRT1_2, rate)]
  })
  for (const c of channels) for (const f of filters) biquad(c, f)
  return channels
}

/** ITU-R BS.1770 K-weighting: the shelf and high-pass stages at any rate */
function kWeighting(rate: number): Biquad[] {
  let k = Math.tan((Math.PI * 1681.974450955533) / rate)
  const vh = 10 ** (3.999843853973347 / 20)
  const vb = vh ** 0.4996667741545416
  let q = 0.7071752369554196
  let a0 = 1 + k / q + k * k
  const shelf: Biquad = [
    (vh + (vb * k) / q + k * k) / a0,
    (2 * (k * k - vh)) / a0,
    (vh - (vb * k) / q + k * k) / a0,
    (2 * (k * k - 1)) / a0,
    (1 - k / q + k * k) / a0,
  ]
  k = Math.tan((Math.PI * 38.13547087602444) / rate)
  q = 0.5003270373238773
  a0 = 1 + k / q + k * k
  const highPass: Biquad = [1, -2, 1, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0]
  return [shelf, highPass]
}

const TINY = 1e-30

/**
 * A streamed loudness meter (ITU-R BS.1770-4): K-weighted, in 400 ms blocks every 100 ms,
 * gated at -70 LUFS and 10 LU under the mean. `add` takes the next frames of every channel
 * (any length), `lufs` the integrated loudness so far (-Infinity for silence), or of the
 * whole 100 ms steps between two seconds. The whole-film
 * mix of a video export is measured a window at a time this way.
 */
export function loudnessMeter(rate: number, channels: number) {
  const filters = kWeighting(rate)
  // each channel's filter memory per stage: x1, x2, y1, y2
  const state = Array.from({ length: channels }, () => filters.map(() => new Float64Array(4)))
  const step = Math.round(0.1 * rate)
  /** the weighted energy (summed over channels) of each finished 100 ms step */
  const steps: number[] = []
  let sum = 0
  let filled = 0
  let energy = new Float64Array(0)
  return {
    add(frames: readonly Float32Array[]) {
      const n = frames[0]?.length ?? 0
      if (energy.length < n) energy = new Float64Array(n)
      energy.fill(0, 0, n)
      // channel by channel, each stage's memory in locals: the same sums, far fewer lookups
      for (let ch = 0; ch < channels; ch++) {
        const input = frames[ch]
        const [first, second] = state[ch]!
        const [b0, b1, b2, a1, a2] = filters[0]!
        const [c0, c1, c2, d1, d2] = filters[1]!
        let x1 = first![0]!,
          x2 = first![1]!,
          y1 = first![2]!,
          y2 = first![3]!
        let u1 = second![0]!,
          u2 = second![1]!,
          w1 = second![2]!,
          w2 = second![3]!
        for (let i = 0; i < n; i++) {
          const x = input?.[i] ?? 0
          // a filter dying away in silence must reach 0: subnormal numbers are 50 times slower
          let y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
          if (y < TINY && y > -TINY) y = 0
          x2 = x1
          x1 = x
          y2 = y1
          y1 = y
          let w = c0 * y + c1 * u1 + c2 * u2 - d1 * w1 - d2 * w2
          if (w < TINY && w > -TINY) w = 0
          u2 = u1
          u1 = y
          w2 = w1
          w1 = w
          energy[i]! += w * w
        }
        first!.set([x1, x2, y1, y2])
        second!.set([u1, u2, w1, w2])
      }
      for (let i = 0; i < n; i++) {
        sum += energy[i]!
        if (++filled === step) {
          steps.push(sum)
          sum = 0
          filled = 0
        }
      }
    },
    lufs(from = 0, to = Infinity): number {
      const powers: number[] = []
      const last = Math.min(steps.length, Math.floor((to * rate) / step + 1e-6))
      for (let k = Math.ceil((from * rate) / step - 1e-6); k + 4 <= last; k++)
        powers.push((steps[k]! + steps[k + 1]! + steps[k + 2]! + steps[k + 3]!) / (4 * step))
      const lufs = (p: number) => -0.691 + 10 * Math.log10(p)
      const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length
      const absolute = powers.filter((p) => lufs(p) > -70)
      if (!absolute.length) return -Infinity
      const relative = lufs(mean(absolute)) - 10
      const gated = absolute.filter((p) => lufs(p) > relative)
      return lufs(mean(gated))
    },
  }
}

/** integrated loudness in LUFS (BS.1770-4 gating); -Infinity for silence */
export function loudness(channels: Channels, rate: number): number {
  const meter = loudnessMeter(rate, channels.length)
  meter.add(channels)
  return meter.lufs()
}

/** one gain so the integrated loudness reaches `target` LUFS */
export function matchLoudness(channels: Channels, rate: number, target: number): Channels {
  const now = loudness(channels, rate)
  return Number.isFinite(now) ? gain(channels, target - now) : channels
}

/** every stretch quieter than `db` dBFS that lasts at least `minSeconds`, as [from, to) frames */
export function quietStretches(
  channels: Channels,
  rate: number,
  db: number,
  minSeconds: number,
): [number, number][] {
  const length = channels[0]?.length ?? 0
  const window = Math.max(1, Math.round(0.01 * rate))
  const limit = fromDb(db) ** 2
  const quiet: [number, number][] = []
  let quietFrom = -1
  const flush = (to: number) => {
    // a quiet run long enough counts; a short one stays with what follows
    if (quietFrom >= 0 && to - quietFrom >= minSeconds * rate) quiet.push([quietFrom, to])
    quietFrom = -1
  }
  for (let start = 0; start < length; start += window) {
    const stop = Math.min(length, start + window)
    let sum = 0
    for (const c of channels) for (let i = start; i < stop; i++) sum += c[i]! * c[i]!
    const isQuiet = sum / ((stop - start) * channels.length) < limit
    if (isQuiet && quietFrom < 0) quietFrom = start
    else if (!isQuiet) flush(start)
  }
  flush(length)
  return quiet
}

/** cut every stretch quieter than `db` dBFS that lasts at least `minSeconds` */
export function removeSilence(
  channels: Channels,
  rate: number,
  db: number,
  minSeconds: number,
): Channels {
  const length = channels[0]?.length ?? 0
  const keep: [number, number][] = []
  let kept = 0
  for (const [a, b] of quietStretches(channels, rate, db, minSeconds)) {
    if (a > kept) keep.push([kept, a])
    kept = b
  }
  if (kept < length) keep.push([kept, length])
  const total = keep.reduce((n, [a, b]) => n + b - a, 0)
  return channels.map((c) => {
    const out = new Float32Array(total)
    let at = 0
    for (const [a, b] of keep) {
      out.set(c.subarray(a, b), at)
      at += b - a
    }
    return out
  })
}
