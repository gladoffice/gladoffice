// SPDX-License-Identifier: Apache-2.0
/**
 * Tempo without pitch (WSOLA) and pitch (a tempo change, then resampling back to the
 * length) (docs/spec/audio.md, Effects).
 */
import type { Channels } from './model'
import { resampleTo } from './resample'

/**
 * `factor` > 1 is faster and shorter; the pitch stays. `progress` hears the share done,
 * 0–1, frame by frame.
 */
export function tempo(
  channels: Channels,
  rate: number,
  factor: number,
  progress?: (share: number) => void,
): Channels {
  const length = channels[0]?.length ?? 0
  const size = 2 * Math.max(1, Math.round(0.02 * rate))
  const hop = size / 2
  const tolerance = Math.round(0.012 * rate)
  const outLength = Math.round(length / factor)
  if (!length || factor === 1) {
    progress?.(1)
    return channels.map((c) => c.slice())
  }
  const window = Float32Array.from(
    { length: size },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size),
  )
  // the channels' sum guides the search; every channel takes the same frames
  const guide = new Float32Array(length)
  for (const c of channels) for (let i = 0; i < length; i++) guide[i]! += c[i]!
  // channels that cancel each other leave no sum to follow: the first one guides
  const power = (x: Float32Array) => x.reduce((sum, v) => sum + v * v, 0)
  if (power(guide) < 0.01 * power(channels[0]!)) guide.set(channels[0]!)
  const at = (i: number) => (i >= 0 && i < length ? guide[i]! : 0)
  const correlate = (a: number, b: number, stride: number) => {
    let sum = 0
    for (let i = 0; i < size; i += stride) sum += at(a + i) * at(b + i)
    return sum
  }
  const out = channels.map(() => new Float32Array(outLength + size))
  const weight = new Float32Array(outLength + size)
  let previous = 0
  for (let k = 0; k * hop < outLength; k++) {
    const nominal = Math.round(k * hop * factor)
    let best = nominal
    if (k > 0) {
      // where the last frame would carry on, matched first coarsely, then sample by sample
      const natural = previous + hop
      let score = -Infinity
      for (let d = -tolerance; d <= tolerance; d += 8) {
        const s = correlate(natural, nominal + d, 4)
        if (s > score) [score, best] = [s, nominal + d]
      }
      score = -Infinity
      const coarse = best
      for (let d = -8; d <= 8; d++) {
        const s = correlate(natural, coarse + d, 1)
        if (s > score) [score, best] = [s, coarse + d]
      }
    }
    previous = best
    const start = k * hop
    channels.forEach((c, ch) => {
      const target = out[ch]!
      for (let i = 0; i < size; i++) {
        const j = best + i
        if (j >= 0 && j < length) target[start + i]! += c[j]! * window[i]!
      }
    })
    for (let i = 0; i < size; i++) weight[start + i]! += window[i]!
    progress?.(Math.min(1, ((k + 1) * hop) / outLength))
  }
  progress?.(1)
  return out.map((c) => {
    const result = c.subarray(0, outLength)
    for (let i = 0; i < outLength; i++) if (weight[i]! > 1e-3) result[i]! /= weight[i]!
    return result.slice()
  })
}

/** `semitones` up or down; the length stays */
export function pitch(
  channels: Channels,
  rate: number,
  semitones: number,
  progress?: (share: number) => void,
): Channels {
  const length = channels[0]?.length ?? 0
  const ratio = 2 ** (semitones / 12)
  return resampleTo(tempo(channels, rate, 1 / ratio, progress), length)
}
