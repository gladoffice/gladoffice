// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny'
import { describe, expect, it } from 'vitest'
import { encodeAudio, stereo } from '../src/encoders/encode'
import { encodeFlacFile } from '../src/flac'
import { mp3Kbps, sniffRate } from '../src/sniff'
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
    // the MP3s' tag is named Xing since 2026-12-22 (docs/spec/music/interchange.md)
    const mp3 = '0d7783173da2aac583f1d4e16514228e2eae5a0d443aff32450464a93f57c1b4'
    expect(hashes).toEqual({
      wav16: '229adc300932f533c9d69666a1add1281ffaeb720c54059752a55eb87abfd947',
      wav24: '0fc6ac9eac46e5c67fbcc9df8176d66c605af2a75c351a24037484adeeff8e15',
      flac16: '55faf2754257c94685c0fe839c314d8e8b775962bdb9c3f994b49bfec37eeeeb',
      flac24: '7e2cc49a2ac1ac418c0c873221c5b6273ac3bec7bcd28d9f800ff0172cf3ed31',
      mp3,
      mp3Default: mp3,
      mp3Resampled: 'ba533e92343e6d3f2aa7172679f53051f52477716f8bb84a9985b4101a74b37a',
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

  it('an MP3 written in place keeps a mono sound mono and any MPEG rate', async () => {
    // docs/spec/audio.md, Bitrate (owner decision, 2026-12-18)
    const layout = (b: Uint8Array) => ({
      rate: sniffRate(b),
      mono: b[3]! >> 6 === 3,
      kbps: mp3Kbps(b),
    })
    for (const rate of [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000]) {
      const frames = Math.round(rate / 10)
      const own = await encodeAudio(signal(1, frames, rate), rate, 'mp3', {
        wasm,
        kbps: 64,
        inPlace: true,
      })
      expect(layout(own), `${rate} Hz`).toEqual({ rate, mono: true, kbps: 64 })
      const pair = await encodeAudio(signal(2, frames, rate), rate, 'mp3', {
        wasm,
        kbps: 64,
        inPlace: true,
      })
      expect(layout(pair), `${rate} Hz`).toEqual({ rate, mono: false, kbps: 64 })
    }
    // MPEG-2 stops at 160 kbit/s; surround mixes down to stereo; a rate no MP3 has is 48 kHz
    const memo = signal(1, 2205, 22050)
    expect(layout(await encodeAudio(memo, 22050, 'mp3', { wasm, inPlace: true }))).toEqual({
      rate: 22050,
      mono: true,
      kbps: 160,
    })
    const surround = await encodeAudio(signal(6, 2205, 22050), 22050, 'mp3', {
      wasm,
      inPlace: true,
    })
    expect(layout(surround)).toEqual({ rate: 22050, mono: false, kbps: 160 })
    const odd = await encodeAudio(signal(1, 9600, 96000), 96000, 'mp3', { wasm, inPlace: true })
    expect(layout(odd)).toEqual({ rate: 48000, mono: true, kbps: 192 })
    // without inPlace (Save As, an export, a render) it stays stereo at an MPEG-1 rate
    expect(layout(await encodeAudio(memo, 22050, 'mp3', { wasm }))).toEqual({
      rate: 48000,
      mono: false,
      kbps: 192,
    })
  })

  it('encodeAudio writes M4A with the bundled AAC encoder, no browser needed', async () => {
    // docs/spec/audio.md, One encode path: the CLI's M4A, AAC-LC at 192 kbit/s
    const aac = readFileSync(new URL('../src/encoders/fdk_aac.wasm', import.meta.url))
    const read = async (bytes: Uint8Array) => {
      const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS })
      try {
        const track = (await input.getPrimaryAudioTrack())!
        return {
          codec: (await track.getDecoderConfig())?.codec,
          rate: await track.getSampleRate(),
          channels: await track.getNumberOfChannels(),
          seconds: await track.computeDuration(),
        }
      } finally {
        input.dispose()
      }
    }
    // stereo at 44.1 kHz stays as it is; the priming is skipped (the edit list, which the
    // muxer's own tests check, also cuts the last packet to the input's length; Mediabunny
    // counts that packet whole)
    const pair = await encodeAudio(signal(2, 22050, 44100), 44100, 'm4a', { wasm: aac })
    expect(new TextDecoder().decode(pair.subarray(4, 8))).toBe('ftyp')
    const got = await read(pair)
    expect(got).toMatchObject({ codec: 'mp4a.40.2', rate: 44100, channels: 2 })
    expect(got.seconds).toBeGreaterThanOrEqual(0.5)
    expect(got.seconds).toBeLessThan(0.5 + 1024 / 44100)
    // about 192 kbit/s
    expect((pair.length * 8) / 0.5).toBeGreaterThan(150_000)
    expect((pair.length * 8) / 0.5).toBeLessThan(260_000)
    // mono stays mono; a rate AAC is not written at here is resampled to 48 kHz; surround is
    // mixed down to stereo
    expect(
      await read(await encodeAudio(signal(1, 11025, 22050), 22050, 'm4a', { wasm: aac })),
    ).toMatchObject({ rate: 48000, channels: 1 })
    expect(
      await read(await encodeAudio(signal(6, 4800, 48000), 48000, 'm4a', { wasm: aac })),
    ).toMatchObject({ rate: 48000, channels: 2 })
  })
})
