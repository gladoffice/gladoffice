// SPDX-License-Identifier: Apache-2.0
/** rusty_mp3 1.0.5 (Apache-2.0) with our PCM sanitizing wrapper; see tools/mp3-wasm. */
import type { StereoBuffer } from '@gladoffice/music-core'

type Mp3Codec = WebAssembly.Exports & {
  memory: WebAssembly.Memory
  alloc_pcm: (samples: number) => number
  free_pcm: (ptr: number, samples: number) => void
  encode_mp3: (ptr: number, samples: number, rate: number, kbps: number) => number
  mp3_ptr: (handle: number) => number
  mp3_len: (handle: number) => number
  free_mp3: (handle: number) => void
}

/** the constant bitrate when none is chosen, kbit/s */
const MP3_KBPS = 192

/**
 * `wasm`: the encoder's bytes where there is no fetch of a module URL (the CLI reads its
 * file); `kbps`: the constant bitrate (Audio's Save As choice, docs/spec/audio.md, Formats)
 */
export async function encodeMp3(
  buffer: StereoBuffer,
  wasm?: BufferSource,
  kbps = MP3_KBPS,
): Promise<Uint8Array> {
  if (!wasm) {
    const response = await fetch(new URL('./rusty_mp3.wasm', import.meta.url))
    if (!response.ok) throw new Error('Could not load the MP3 encoder. Try WAV export instead.')
    wasm = await response.arrayBuffer()
  }
  const { instance } = await WebAssembly.instantiate(wasm)
  const codec = instance.exports as Mp3Codec
  const count = buffer.left.length * 2
  const pcm = codec.alloc_pcm(count)
  let output = 0
  try {
    const samples = new Float32Array(codec.memory.buffer, pcm, count)
    for (let i = 0; i < buffer.left.length; i++) {
      samples[i * 2] = buffer.left[i]!
      samples[i * 2 + 1] = buffer.right[i]!
    }
    output = codec.encode_mp3(pcm, count, buffer.sampleRate, kbps)
    if (!output) throw new Error('MP3 encoding failed. Try WAV export instead.')
    return new Uint8Array(codec.memory.buffer, codec.mp3_ptr(output), codec.mp3_len(output)).slice()
  } finally {
    if (output) codec.free_mp3(output)
    codec.free_pcm(pcm, count)
  }
}
