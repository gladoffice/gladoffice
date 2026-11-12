// SPDX-License-Identifier: Apache-2.0
/**
 * Opening a sound (docs/spec/audio.md, Formats): WAV with our own reader, everything else
 * with the browser's decoder, asked for the rate the file's header names so the document
 * keeps it.
 */
import {
  isWav,
  readWav,
  sniffBits,
  sniffCodec,
  sniffRate,
  type Channels,
} from '@gladoffice/audio-core'

interface Decoded {
  channels: Channels
  sampleRate: number
  /**
   * 24 for a file of more than 16 bits (FLAC STREAMINFO, the WAV header; a float WAV),
   * else 16: the bits it saves with. The browser's decoder gives floats whatever the depth.
   */
  bits: 16 | 24
  /** the codec inside an Ogg or MP4 (`sniffCodec`) */
  codec?: string
}

export async function decodeAudio(bytes: Uint8Array): Promise<Decoded> {
  if (isWav(bytes)) {
    try {
      const wav = readWav(bytes)
      return { channels: wav.channels, sampleRate: wav.sampleRate, bits: wav.bits > 16 ? 24 : 16 }
    } catch {
      // an encoding our reader does not know (ADPCM, µ-law): the browser may
    }
  }
  const sampleRate = sniffRate(bytes) ?? 48000
  const context = new OfflineAudioContext({ numberOfChannels: 1, length: 1, sampleRate })
  const buffer = await context.decodeAudioData(bytes.slice().buffer)
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) =>
    buffer.getChannelData(c),
  )
  const codec = sniffCodec(bytes)
  return {
    channels,
    sampleRate: buffer.sampleRate,
    bits: sniffBits(bytes) ?? 16,
    ...(codec ? { codec } : {}),
  }
}
