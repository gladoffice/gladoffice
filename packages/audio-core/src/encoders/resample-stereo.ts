// SPDX-License-Identifier: Apache-2.0
import type { StereoBuffer } from '@gladoffice/music-core'

/** 64-tap Blackman-windowed sinc; phases repeat exactly at rational sample rates. */
export function resampleStereo(buffer: StereoBuffer, sampleRate: number): StereoBuffer {
  if (buffer.sampleRate === sampleRate) return buffer
  const ratio = buffer.sampleRate / sampleRate
  const cutoff = Math.min(1, 1 / ratio)
  const phases = new Map<number, Float64Array>()
  const length = Math.round(buffer.left.length / ratio)
  const left = new Float32Array(length)
  const right = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    const numerator = i * buffer.sampleRate
    const center = Math.floor(numerator / sampleRate)
    const phase = numerator % sampleRate
    let weights = phases.get(phase)
    if (!weights) {
      weights = new Float64Array(64)
      let sum = 0
      for (let tap = 0; tap < 64; tap++) {
        const x = tap - 31 - phase / sampleRate
        const sinc = x === 0 ? cutoff : Math.sin(Math.PI * cutoff * x) / (Math.PI * x)
        const window =
          0.42 + 0.5 * Math.cos((Math.PI * x) / 32) + 0.08 * Math.cos((2 * Math.PI * x) / 32)
        weights[tap] = sinc * window
        sum += weights[tap]!
      }
      for (let tap = 0; tap < 64; tap++) weights[tap] = weights[tap]! / sum
      phases.set(phase, weights)
    }
    let l = 0,
      r = 0
    for (let tap = 0; tap < 64; tap++) {
      const index = center + tap - 31
      if (index >= 0 && index < buffer.left.length) {
        l += buffer.left[index]! * weights[tap]!
        r += buffer.right[index]! * weights[tap]!
      }
    }
    left[i] = l
    right[i] = r
  }
  return { left, right, sampleRate }
}
