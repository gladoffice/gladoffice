// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { encodeAudio, stereo } from '../src/encoders/encode'
import { encodeFlacFile } from '../src/flac'
import { withTags } from '../src/tags'
import type { Channels } from '../src/model'

/** sines with a little seeded noise: the same samples on every machine */
function signal(count: number, frames: number, rate: number): Channels {
  let seed = 12345
  return Array.from({ length: count }, (_, c) => {
    const out = new Float32Array(frames)
    for (let i = 0; i < frames; i++) {
      seed = (seed * 1103515245 + 12345) >>> 0
      out[i] =
        0.5 * Math.sin((2 * Math.PI * (220 + 110 * c) * i) / rate) + 0.1 * (seed / 2 ** 32 - 0.5)
    }
    return out
  })
}

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const wasm = readFileSync(new URL('../src/encoders/rusty_mp3.wasm', import.meta.url))

describe('encode', () => {
  it('encodeAudio writes the same WAV, FLAC and MP3 bytes as before', async () => {
    // the hashes of the separate paths this one replaced (Audio's encodePcm with its stereo(),
    // the CLI's encodeMix, the CLI's own MP3 wrapper), recorded before they were removed
    const pair = signal(2, 22050, 44100)
    const surround = signal(6, 11025, 22050)
    const hashes = {
      wav16: sha(await encodeAudio(pair, 44100, 'wav')),
      wav24: sha(await encodeAudio(surround, 22050, 'wav', { bits: 24 })),
      // the encoder's own bytes; encodeAudio adds the comment block and PADDING (below)
      flac16: sha(encodeFlacFile(pair, 44100)),
      flac24: sha(encodeFlacFile(surround, 22050, 24)),
      mp3: sha(await encodeAudio(pair, 44100, 'mp3', { wasm, kbps: 192 })),
      mp3Default: sha(await encodeAudio(pair, 44100, 'mp3', { wasm })),
      // a surround sound at a rate MP3 lacks: mixed down and resampled to 48 kHz
      mp3Resampled: sha(await encodeAudio(surround, 22050, 'mp3', { wasm, kbps: 128 })),
    }
    const mp3 = '5effc458e05dec7b72f79ccf4c7a7f299a53e178291561fd0652b5e6cdecb022'
    expect(hashes).toEqual({
      wav16: '229adc300932f533c9d69666a1add1281ffaeb720c54059752a55eb87abfd947',
      wav24: '0fc6ac9eac46e5c67fbcc9df8176d66c605af2a75c351a24037484adeeff8e15',
      flac16: '55faf2754257c94685c0fe839c314d8e8b775962bdb9c3f994b49bfec37eeeeb',
      flac24: '7e2cc49a2ac1ac418c0c873221c5b6273ac3bec7bcd28d9f800ff0172cf3ed31',
      mp3,
      mp3Default: mp3,
      mp3Resampled: '9ee3a83bbbf6190e7b8c4c3e3ab05c35d2088d0dea7487afe5b16b4bce950cb9',
    })
    // review r7: every FLAC export has a comment block and PADDING, so Info fits in place
    expect(await encodeAudio(pair, 44100, 'flac')).toEqual(
      withTags(encodeFlacFile(pair, 44100), undefined),
    )
  })

  it('stereo keeps an MPEG-1 rate and resamples others to 48 kHz', () => {
    const pair = signal(2, 4410, 44100)
    const kept = stereo(pair, 44100, [32000, 44100, 48000])
    expect(kept.sampleRate).toBe(44100)
    expect(kept.left).toBe(pair[0])
    expect(kept.right).toBe(pair[1])
    const moved = stereo(signal(1, 2205, 22050), 22050, [32000, 44100, 48000])
    expect(moved.sampleRate).toBe(48000)
    expect(moved.left.length).toBe(4800)
    expect(moved.right).toEqual(moved.left)
  })
})
