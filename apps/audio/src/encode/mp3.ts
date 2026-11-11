// SPDX-License-Identifier: Apache-2.0
/**
 * MP3 with the music editor's encoder: rusty_mp3 1.0.5 (Apache-2.0) behind our PCM wrapper
 * (tools/mp3-wasm), stereo CBR 192 kbit/s. The same WASM file, so a build ships it once.
 */
import { remap, resample, type Channels } from '@gladoffice/audio-core'

type Mp3Codec = WebAssembly.Exports & {
  memory: WebAssembly.Memory
  alloc_pcm: (samples: number) => number
  free_pcm: (ptr: number, samples: number) => void
  encode_mp3: (ptr: number, samples: number, rate: number) => number
  mp3_ptr: (handle: number) => number
  mp3_len: (handle: number) => number
  free_mp3: (handle: number) => void
}

/** the MPEG-1 layer III rates; others are resampled to 48 kHz */
const MP3_RATES = [32000, 44100, 48000]

export async function encodeMp3(channels: Channels, rate: number): Promise<Uint8Array> {
  const to = MP3_RATES.includes(rate) ? rate : 48000
  const [left, right] = resample(remap(channels, 2), rate, to) as [Float32Array, Float32Array]
  const response = await fetch(new URL('../../../music/src/rusty_mp3.wasm', import.meta.url))
  if (!response.ok) throw new Error('Could not load the MP3 encoder.')
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer())
  const codec = instance.exports as Mp3Codec
  const count = left.length * 2
  const pcm = codec.alloc_pcm(count)
  let output = 0
  try {
    const samples = new Float32Array(codec.memory.buffer, pcm, count)
    for (let i = 0; i < left.length; i++) {
      samples[i * 2] = left[i]!
      samples[i * 2 + 1] = right[i]!
    }
    output = codec.encode_mp3(pcm, count, to)
    if (!output) throw new Error('MP3 encoding failed.')
    return new Uint8Array(codec.memory.buffer, codec.mp3_ptr(output), codec.mp3_len(output)).slice()
  } finally {
    if (output) codec.free_mp3(output)
    codec.free_pcm(pcm, count)
  }
}
