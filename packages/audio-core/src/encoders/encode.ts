// SPDX-License-Identifier: Apache-2.0
/**
 * One encode path for the Audio and Music editors and the CLI (docs/spec/audio.md, One encode
 * path): WAV, FLAC and MP3 from float channels. The FLAC and MP3 encoders load on use; Ogg
 * Opus and M4A need the browser's WebCodecs and stay with the editors.
 */
import type { StereoBuffer } from '@gladoffice/music-core'
import type { Channels } from '../model'
import { remap, resample } from '../resample'
import { writeWav } from '../wav'

export type EncodeFormat = 'wav' | 'flac' | 'mp3'

/** the MPEG-1 layer III rates; MP3 resamples any other rate to 48 kHz */
const MP3_RATES = [32000, 44100, 48000]

/** stereo at one of `rates` (else 48 kHz), as the shared MP3 and Opus encoders take it */
export function stereo(channels: Channels, rate: number, rates: number[]): StereoBuffer {
  const to = rates.includes(rate) ? rate : 48000
  const [left, right] = resample(remap(channels, 2), rate, to) as [Float32Array, Float32Array]
  return { left, right, sampleRate: to }
}

export async function encodeAudio(
  channels: Channels,
  rate: number,
  format: EncodeFormat,
  {
    bits = 16,
    float,
    kbps,
    wasm,
    progress,
  }: {
    /** WAV and FLAC: the PCM sample depth */
    bits?: 16 | 24
    /** WAV: IEEE float of 32 or 64 bits instead, every sample as it is (One save rule) */
    float?: 32 | 64
    /** MP3: the constant bitrate, kbit/s (the encoder's default 192) */
    kbps?: number
    /** MP3: the encoder's bytes where it cannot be fetched (the CLI reads its file) */
    wasm?: BufferSource
    /** hears the share encoded where the encoder counts it (FLAC) */
    progress?: (share: number) => void
  } = {},
): Promise<Uint8Array> {
  if (format === 'wav')
    return float
      ? (await import('../project-media')).writeFloatWav(channels, rate, float)
      : writeWav(channels, rate, bits)
  if (format === 'flac') {
    // every FLAC export carries a comment block and PADDING, so Info can later be written
    // in place (docs/format/gladaudio.md, The project's tags)
    const [{ encodeFlacFile }, { withTags }] = await Promise.all([
      import('../flac'),
      import('../tags'),
    ])
    return withTags(encodeFlacFile(channels, rate, bits, progress), undefined)
  }
  const { encodeMp3 } = await import('./mp3')
  return encodeMp3(stereo(channels, rate, MP3_RATES), wasm, kbps)
}
