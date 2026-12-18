// SPDX-License-Identifier: Apache-2.0
/** WAV, FLAC and MP3: the encoders that need only the CPU (in the Worker, or inline). */
import type { Channels } from '@gladoffice/audio-core'
import { encodeAudio } from '@gladoffice/audio-core/encoders/encode'
import type { FormatId } from '../formats'

export interface PcmOptions {
  /** MP3: the bitrate, kbit/s (default 192) */
  kbps?: number
  /** a WAV in 32-bit float, every sample as it is: a float WAV's faithful save */
  float?: 32
  /** MP3: written back into its own file, so a mono sound stays mono at its own rate */
  inPlace?: boolean
}

export async function encodePcm(
  id: FormatId,
  channels: Channels,
  rate: number,
  /** hears the share encoded where the encoder counts it (FLAC) */
  progress: ((share: number) => void) | undefined,
  { kbps, float, inPlace }: PcmOptions = {},
): Promise<Uint8Array> {
  const format = id === 'wav24' ? 'wav' : id === 'flac24' ? 'flac' : id
  if (format !== 'wav' && format !== 'flac' && format !== 'mp3')
    throw new Error(`Unsupported format ${id}`)
  return encodeAudio(channels, rate, format, {
    bits: id.endsWith('24') ? 24 : 16,
    ...(float && format === 'wav' ? { float } : {}),
    ...(inPlace ? { inPlace } : {}),
    kbps,
    progress,
  })
}
