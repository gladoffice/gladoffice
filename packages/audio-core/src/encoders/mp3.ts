// SPDX-License-Identifier: Apache-2.0
/** rusty_mp3 1.0.5 (Apache-2.0) with our PCM sanitizing wrapper; see tools/mp3-wasm. */
import type { StereoBuffer } from '@gladoffice/music-core'
import { MP3_TOO_LONG } from '../model'

type Mp3Codec = WebAssembly.Exports & {
  memory: WebAssembly.Memory
  alloc_pcm: (samples: number) => number
  free_pcm: (ptr: number, samples: number) => void
  encode_mp3: (ptr: number, samples: number, rate: number, kbps: number, channels: number) => number
  mp3_ptr: (handle: number) => number
  mp3_len: (handle: number) => number
  free_mp3: (handle: number) => void
}

/** what the encoder takes: a sound without `right` is written as a mono MP3 */
export type Mp3Buffer = Omit<StereoBuffer, 'right'> & { right?: Float32Array }

/** the constant bitrate when none is chosen, kbit/s */
const MP3_KBPS = 192

/** the samples as the encoder takes them: left and right sample by sample, or mono as it is */
function interleave({ left, right }: Mp3Buffer, into: Float32Array): Float32Array {
  if (!right) {
    into.set(left)
    return into
  }
  for (let i = 0; i < left.length; i++) {
    into[i * 2] = left[i]!
    into[i * 2 + 1] = right[i]!
  }
  return into
}

const channelsOf = (buffer: Mp3Buffer) => (buffer.right ? 2 : 1)

/**
 * The desktop app's native encoder's call (docs/spec/native-compute.md, MP3 encoding): the
 * same wrapper compiled natively, so the file is the WebAssembly's byte for byte. The editors
 * pass it to `invokeNative` with `withNativeFallback`; this package reaches no app.
 */
export function nativeMp3Call(
  buffer: Mp3Buffer,
  kbps = MP3_KBPS,
): [command: string, pcm: Uint8Array, meta: { rate: number; kbps: number; channels: number }] {
  const channels = channelsOf(buffer)
  const pcm = interleave(buffer, new Float32Array(buffer.left.length * channels))
  return [
    'native_mp3_encode',
    new Uint8Array(pcm.buffer),
    { rate: buffer.sampleRate, kbps, channels },
  ]
}

/**
 * `wasm`: the encoder's bytes where there is no fetch of a module URL (the CLI reads its
 * file); `kbps`: the constant bitrate (Audio's Save As choice, docs/spec/audio.md, Formats)
 */
export async function encodeMp3(
  buffer: Mp3Buffer,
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
  const channels = channelsOf(buffer)
  const count = buffer.left.length * channels
  let pcm = 0
  let output = 0
  try {
    pcm = codec.alloc_pcm(count)
    interleave(buffer, new Float32Array(codec.memory.buffer, pcm, count))
    // encode_mp3 takes the samples over and frees them: no second copy of a long sound
    const given = pcm
    pcm = 0
    output = codec.encode_mp3(given, count, buffer.sampleRate, kbps, channels)
    if (!output) throw new Error('MP3 encoding failed. Try WAV export instead.')
    return new Uint8Array(codec.memory.buffer, codec.mp3_ptr(output), codec.mp3_len(output)).slice()
  } catch (error) {
    // an allocation past the WebAssembly memory aborts as "unreachable"
    if (error instanceof WebAssembly.RuntimeError) throw new Error(MP3_TOO_LONG, { cause: error })
    throw error
  } finally {
    if (output) codec.free_mp3(output)
    if (pcm) codec.free_pcm(pcm, count)
  }
}
