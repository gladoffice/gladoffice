// SPDX-License-Identifier: Apache-2.0
/**
 * Noise reduction by spectral subtraction (docs/spec/audio.md, Effects): the noise's
 * average spectrum, from a profile the user selected, is taken off every frame of a
 * short-time Fourier transform, with a floor so nothing goes below `reduction` dB.
 */
import { fft } from './fft'
import type { Channels } from './model'

const SIZE = 2048
const HOP = SIZE / 4
const OVER = 2
const WINDOW = Float64Array.from(
  { length: SIZE },
  (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE),
)
/** a Hann window applied twice at 75 % overlap sums to 1.5 */
const GAIN = 1 / 1.5

/** each frame's spectrum, handed to `fn` to change in place, then overlap-added */
function stft(
  x: Float32Array,
  fn: (re: Float64Array, im: Float64Array) => void,
  /** hears the share of the frames done */
  done?: (share: number) => void,
): Float32Array {
  const out = new Float64Array(x.length + 2 * SIZE)
  const re = new Float64Array(SIZE)
  const im = new Float64Array(SIZE)
  for (let start = -SIZE; start < x.length; start += HOP) {
    for (let i = 0; i < SIZE; i++) {
      const j = start + i
      re[i] = j >= 0 && j < x.length ? x[j]! * WINDOW[i]! : 0
      im[i] = 0
    }
    fft(re, im)
    fn(re, im)
    fft(re, im, true)
    for (let i = 0; i < SIZE; i++) out[start + SIZE + i]! += re[i]! * WINDOW[i]! * GAIN
    done?.(Math.min(1, (start + SIZE + HOP) / (x.length + SIZE)))
  }
  return Float32Array.from(out.subarray(SIZE, SIZE + x.length))
}

/** the mean magnitude of each bin over the profile */
function profileOf(x: Float32Array): Float64Array {
  const mean = new Float64Array(SIZE)
  let frames = 0
  const re = new Float64Array(SIZE)
  const im = new Float64Array(SIZE)
  for (let start = 0; start + SIZE <= Math.max(x.length, SIZE); start += HOP) {
    for (let i = 0; i < SIZE; i++) {
      re[i] = (x[start + i] ?? 0) * WINDOW[i]!
      im[i] = 0
    }
    fft(re, im)
    for (let i = 0; i < SIZE; i++) mean[i]! += Math.hypot(re[i]!, im[i]!)
    frames++
  }
  for (let i = 0; i < SIZE; i++) mean[i]! /= frames
  return mean
}

/** `progress` hears the share done, 0–1, frame by frame */
export function reduceNoise(
  channels: Channels,
  _rate: number,
  profile: Channels,
  reduction = 24,
  progress?: (share: number) => void,
): Channels {
  const floor = 10 ** (-reduction / 20)
  const out = channels.map((x, c) => {
    const noise = profileOf(profile[Math.min(c, profile.length - 1)]!)
    return stft(
      x,
      (re, im) => {
        for (let i = 0; i < SIZE; i++) {
          const magnitude = Math.hypot(re[i]!, im[i]!)
          const g = magnitude ? Math.max(floor, 1 - (OVER * noise[i]!) / magnitude) : floor
          re[i]! *= g
          im[i]! *= g
        }
      },
      progress && ((share) => progress((c + share) / channels.length)),
    )
  })
  progress?.(1)
  return out
}
