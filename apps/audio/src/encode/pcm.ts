// SPDX-License-Identifier: Apache-2.0
/** WAV, FLAC and MP3: the encoders that need only the CPU (in the Worker, or inline). */
import type { Channels } from '@gladoffice/audio-core'
import type { FormatId } from '../formats'

const bitsOf = (id: FormatId): 16 | 24 => (id.endsWith('24') ? 24 : 16)

export async function encodePcm(
  id: FormatId,
  channels: Channels,
  rate: number,
  /** hears the share encoded where the encoder counts it (FLAC) */
  progress?: (share: number) => void,
  /** MP3: the bitrate, kbit/s (default 192) */
  kbps?: number,
): Promise<Uint8Array> {
  if (id === 'wav' || id === 'wav24')
    return (await import('@gladoffice/audio-core')).writeWav(channels, rate, bitsOf(id))
  if (id === 'flac' || id === 'flac24')
    return (await import('@gladoffice/audio-core/flac')).encodeFlacFile(
      channels,
      rate,
      bitsOf(id),
      progress,
    )
  if (id === 'mp3') {
    // the MPEG-1 layer III rates; others are resampled to 48 kHz
    const { stereo } = await import('./stereo')
    const { encodeMp3 } = await import('@gladoffice/audio-core/encoders/mp3')
    return encodeMp3(stereo(channels, rate, [32000, 44100, 48000]), undefined, kbps)
  }
  throw new Error(`Unsupported format ${id}`)
}
