// SPDX-License-Identifier: Apache-2.0
/**
 * Sample-rate conversion by a windowed sinc (Blackman, 32 taps a side), the kernel
 * tabulated at 512 phases; going down, the cutoff follows the new rate.
 */
import type { Channels } from './model'

const TAPS = 32
const PHASES = 512

function kernel(cutoff: number): Float32Array {
  const table = new Float32Array(PHASES * 2 * TAPS)
  for (let p = 0; p < PHASES; p++) {
    let sum = 0
    const row = p * 2 * TAPS
    for (let t = 0; t < 2 * TAPS; t++) {
      const x = t - TAPS + 1 - p / PHASES
      const sinc = x === 0 ? cutoff : Math.sin(Math.PI * cutoff * x) / (Math.PI * x)
      const w =
        0.42 + 0.5 * Math.cos((Math.PI * x) / TAPS) + 0.08 * Math.cos((2 * Math.PI * x) / TAPS)
      table[row + t] = sinc * w
      sum += sinc * w
    }
    for (let t = 0; t < 2 * TAPS; t++) table[row + t]! /= sum
  }
  return table
}

/** every channel stretched to `length` frames (the rate changes by length / input length) */
export function resampleTo(channels: Channels, length: number): Channels {
  const input = channels[0]?.length ?? 0
  if (length === input) return channels.map((c) => c.slice())
  const step = input / length
  const table = kernel(Math.min(1, 1 / step))
  return channels.map((x) => {
    const out = new Float32Array(length)
    for (let i = 0; i < length; i++) {
      const position = i * step
      const base = Math.floor(position)
      const row = Math.min(PHASES - 1, Math.round((position - base) * PHASES)) * 2 * TAPS
      let sum = 0
      const first = base - TAPS + 1
      for (let t = 0; t < 2 * TAPS; t++) {
        const j = first + t
        if (j >= 0 && j < input) sum += x[j]! * table[row + t]!
      }
      out[i] = sum
    }
    return out
  })
}

export function resample(channels: Channels, from: number, to: number): Channels {
  if (from === to) return channels
  return resampleTo(channels, Math.round(((channels[0]?.length ?? 0) * to) / from))
}

const G = Math.SQRT1_2

/**
 * Stereo weights per surround layout, in the WAV/SMPTE channel order, as [left, right] for
 * each channel: front left and right as they are, the centre and the surrounds at -3 dB
 * (ITU-R BS.775), the LFE left out.
 */
const DOWNMIX: Record<number, [number, number][]> = {
  // L R C
  3: [[1, 0], [0, 1], [G, G]],
  // L R Ls Rs (quad)
  4: [[1, 0], [0, 1], [G, 0], [0, G]],
  // L R C Ls Rs (5.0)
  5: [[1, 0], [0, 1], [G, G], [G, 0], [0, G]],
  // L R C LFE Ls Rs (5.1)
  6: [[1, 0], [0, 1], [G, G], [0, 0], [G, 0], [0, G]],
  // L R C LFE Cs Ls Rs (6.1: the back centre split, at -6 dB to each side)
  7: [[1, 0], [0, 1], [G, G], [0, 0], [0.5, 0.5], [G, 0], [0, G]],
  // L R C LFE Lb Rb Ls Rs (7.1)
  8: [[1, 0], [0, 1], [G, G], [0, 0], [G, 0], [0, G], [G, 0], [0, G]],
}

/**
 * The channels made `count` channels: a mono mix down; surround (3 to 8 channels) mixed
 * down to stereo; else the first ones copied out.
 */
export function remap(channels: Channels, count: number): Channels {
  if (channels.length === count) return channels
  const weights = count === 2 ? DOWNMIX[channels.length] : undefined
  if (weights) {
    const length = channels[0]?.length ?? 0
    const out = [new Float32Array(length), new Float32Array(length)]
    channels.forEach((c, i) => {
      weights[i]!.forEach((w, side) => {
        if (!w) return
        const target = out[side]!
        for (let j = 0; j < length; j++) target[j]! += c[j]! * w
      })
    })
    return out
  }
  if (count === 1) {
    const out = new Float32Array(channels[0]?.length ?? 0)
    for (const c of channels)
      for (let i = 0; i < out.length; i++) out[i]! += c[i]! / channels.length
    return [out]
  }
  return Array.from({ length: count }, (_, i) => channels[Math.min(i, channels.length - 1)]!)
}
