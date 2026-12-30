// SPDX-License-Identifier: Apache-2.0
// Any decoded sound as Whisper hears it: one channel at 16 kHz.
import { resample } from '@gladoffice/audio-core'
import { SAMPLE_RATE } from './mel'

export function toSpeechRate(channels: readonly Float32Array[], rate: number): Float32Array {
  const length = channels[0]?.length ?? 0
  const mono = new Float32Array(length)
  for (const c of channels) for (let i = 0; i < length; i++) mono[i]! += c[i]! / channels.length
  return resample([mono], rate, SAMPLE_RATE)[0]!
}
