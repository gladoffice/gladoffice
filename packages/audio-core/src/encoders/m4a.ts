// SPDX-License-Identifier: Apache-2.0
/**
 * M4A from AAC-LC access units (docs/spec/audio.md, Formats): our own MP4 writer
 * (`mp4-mux.ts`) with the priming hidden, and the bundled fdk-aac-free encoder for a whole
 * sound where the browser has no AAC encoder, or where there is no browser (the CLI).
 */
import { AAC_BITRATE } from './aac-choice'
import { encodeAacPcm } from './fdk-aac'
import { aacConfigBytes, muxM4a } from './mp4-mux'

/**
 * The M4A of `packets` (1,024 frames each, the first `priming` frames the encoder's): only
 * the packets the `frames` heard need, and the AudioSpecificConfig `asc` (else the plain
 * AAC-LC one for the rate and channels)
 */
export function muxAac(audio: {
  packets: Uint8Array[]
  asc?: Uint8Array | undefined
  priming: number
  frames: number
  sampleRate: number
  channels: number
}): Uint8Array {
  const needed = Math.ceil((audio.frames + audio.priming) / 1024)
  return muxM4a({
    packets: audio.packets.slice(0, Math.max(needed, 1)),
    packetFrames: 1024,
    sampleRate: audio.sampleRate,
    channels: audio.channels,
    config: audio.asc?.length ? audio.asc : aacConfigBytes(audio.sampleRate, audio.channels),
    priming: audio.priming,
    frames: audio.frames,
    bitrate: AAC_BITRATE,
  })
}

/**
 * An M4A of `pcm` (one or two channels at 44.1 or 48 kHz) by the bundled encoder at
 * `AAC_BITRATE`. An empty sound is one frame of silence that the file says holds none.
 * `wasm`: the encoder's bytes where its URL cannot be fetched (the CLI reads its file).
 */
export async function encodeM4aPcm(
  pcm: readonly Float32Array[],
  sampleRate: number,
  options: { progress?: (share: number) => void; wasm?: BufferSource } = {},
): Promise<Uint8Array> {
  const frames = pcm[0]?.length ?? 0
  const input = frames ? pcm : pcm.map(() => new Float32Array(1024))
  const encoded = await encodeAacPcm(input, sampleRate, { bitrate: AAC_BITRATE, ...options })
  return muxAac({
    packets: encoded.packets,
    asc: encoded.asc,
    priming: encoded.delay,
    frames,
    sampleRate,
    channels: pcm.length,
  })
}
