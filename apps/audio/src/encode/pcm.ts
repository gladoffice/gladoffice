// SPDX-License-Identifier: Apache-2.0
/** WAV, FLAC and MP3: the encoders that need only the CPU (in the Worker, or inline). */
import type { Channels } from '@gladoffice/audio-core'
import type { FormatId } from '../formats'

export async function encodePcm(
  id: FormatId,
  channels: Channels,
  rate: number,
  bits: 16 | 24,
): Promise<Uint8Array> {
  if (id === 'wav' || id === 'wav24')
    return (await import('@gladoffice/audio-core')).writeWav(
      channels,
      rate,
      id === 'wav24' ? 24 : 16,
    )
  if (id === 'flac')
    return (await import('@gladoffice/audio-core/flac')).encodeFlacFile(channels, rate, bits)
  if (id === 'mp3') return (await import('./mp3')).encodeMp3(channels, rate)
  throw new Error(`Unsupported format ${id}`)
}
