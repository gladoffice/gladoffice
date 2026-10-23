// SPDX-License-Identifier: Apache-2.0
/** MIT glint WASM, pinned upstream artifact; see THIRD-PARTY-NOTICES.txt. */
import type { StereoBuffer } from '@gladoffice/music-core'

type Glint = WebAssembly.Exports & {
  k: WebAssembly.Memory
  l: () => void
  m: (bytes: number) => number
  n: (ptr: number) => void
  o: (ptr: number) => void
  t: (...args: number[]) => number
}

/** The Emscripten host imports used by the pinned one-shot encoder artifact. */
async function loadGlint(): Promise<Glint> {
  const fail = () => {
    throw new Error('MP3 encoding failed. Try WAV export instead.')
  }
  const imports = {
    a: {
      b: fail,
      f: fail,
      d: fail,
      e: () => {},
      g: () => 0,
      h: (count: number, size: number) => {
        const heap = new DataView(codec.k.buffer)
        heap.setUint32(count, 0, true)
        heap.setUint32(size, 0, true)
        return 0
      },
      c: (_fd: number, vectors: number, count: number, written: number) => {
        const heap = new DataView(codec.k.buffer)
        let length = 0
        for (let i = 0; i < count; i++) length += heap.getUint32(vectors + i * 8 + 4, true)
        heap.setUint32(written, length, true)
        return 0
      },
      j: (bytes: number) => {
        codec.k.grow(Math.max(0, Math.ceil((bytes - codec.k.buffer.byteLength) / 65536)))
        return 1
      },
    },
  }
  const response = await fetch(new URL('./glint.wasm', import.meta.url))
  if (!response.ok) throw new Error('Could not load the MP3 encoder. Try WAV export instead.')
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), imports)
  const codec = instance.exports as Glint
  codec.l()
  return codec
}

export async function encodeMp3(buffer: StereoBuffer): Promise<Uint8Array> {
  const codec = await loadGlint()
  const pcm = codec.m(buffer.left.length * 8)
  const size = codec.m(4)
  let output = 0
  try {
    const samples = new Float32Array(codec.k.buffer, pcm, buffer.left.length * 2)
    for (let i = 0; i < buffer.left.length; i++) {
      samples[i * 2] = buffer.left[i]!
      samples[i * 2 + 1] = buffer.right[i]!
    }
    output = codec.t(pcm, buffer.left.length, 2, buffer.sampleRate, 0, 192, -1, 1, size)
    if (!output) throw new Error('MP3 encoding failed. Try WAV export instead.')
    return new Uint8Array(
      codec.k.buffer,
      output,
      new DataView(codec.k.buffer).getUint32(size, true),
    ).slice()
  } finally {
    if (output) codec.n(output)
    codec.o(pcm)
    codec.o(size)
  }
}
