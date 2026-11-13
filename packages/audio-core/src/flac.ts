// SPDX-License-Identifier: Apache-2.0
/**
 * FLAC for the audio editor: float channels quantized like the WAV writer, then the music
 * editor's own encoder (fixed and LPC predictors, partitioned Rice, verbatim and constant
 * subframes, stereo decorrelation, STREAMINFO with the MD5). Loaded on Save As FLAC.
 */
import { encodeFlac } from '@gladoffice/music-core/flac'
import type { Channels } from './model'

/** clamped and rounded like `writeWav`: x × 2^(bits-1), NaN as 0 */
export function quantize(channels: Channels, bits: 16 | 24): Int32Array[] {
  const scale = 2 ** (bits - 1)
  return channels.map((c) => {
    const out = new Int32Array(c.length)
    for (let i = 0; i < c.length; i++)
      out[i] = Math.max(-scale, Math.min(scale - 1, Math.round(c[i]! * scale))) || 0
    return out
  })
}

export function encodeFlacFile(
  channels: Channels,
  sampleRate: number,
  bits: 16 | 24 = 16,
  progress?: (share: number) => void,
): Uint8Array {
  return encodeFlac(quantize(channels, bits), sampleRate, bits, progress)
}
