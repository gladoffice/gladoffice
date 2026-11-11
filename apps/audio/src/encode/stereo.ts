// SPDX-License-Identifier: Apache-2.0
/** The shared MP3 and Opus encoders take a stereo buffer at a rate they know. */
import { remap, resample, type Channels } from '@gladoffice/audio-core'

export function stereo(channels: Channels, rate: number, rates: number[]) {
  const to = rates.includes(rate) ? rate : 48000
  const [left, right] = resample(remap(channels, 2), rate, to) as [Float32Array, Float32Array]
  return { left, right, sampleRate: to }
}
