// SPDX-License-Identifier: Apache-2.0
/** A stand-in WebCodecs Opus encoder and an Ogg Opus reader for the encoder tests. */
import { expect, vi } from 'vitest'

/** a WebCodecs Opus encoder that returns one 20 ms packet per frame, with a 312-sample pre-skip */
export function stubOpusEncoder() {
  vi.stubGlobal(
    'AudioData',
    class {
      close() {}
    },
  )
  vi.stubGlobal(
    'AudioEncoder',
    class {
      state = 'configured'
      encodeQueueSize = 0
      static async isConfigSupported() {
        return { supported: true }
      }
      #first = true
      constructor(private init: { output: (chunk: unknown, meta?: unknown) => void }) {}
      configure() {}
      encode() {
        const head = new Uint8Array(19)
        head.set(new TextEncoder().encode('OpusHead'))
        new DataView(head.buffer).setUint16(10, 312, true)
        this.init.output(
          { byteLength: 2, timestamp: 0, copyTo: (target: Uint8Array) => target.set([0xf8, 0]) },
          this.#first ? { decoderConfig: { description: head } } : {},
        )
        this.#first = false
      }
      async flush() {}
      close() {
        this.state = 'closed'
      }
    },
  )
}

/** each Ogg page's payload, granule position and flags */
function pages(file: Uint8Array) {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
  const out: { payload: Uint8Array; granule: bigint; flags: number }[] = []
  for (let at = 0; at < file.length;) {
    expect(String.fromCharCode(...file.subarray(at, at + 4))).toBe('OggS')
    const n = file[at + 26]!
    const size = file.subarray(at + 27, at + 27 + n).reduce((a, b) => a + b, 0)
    out.push({
      payload: file.subarray(at + 27 + n, at + 27 + n + size),
      granule: view.getBigUint64(at + 6, true),
      flags: file[at + 5]!,
    })
    at += 27 + n + size
  }
  return out
}

/** whether a file is an Ogg Opus stream of zero length: headers, a packet, end at the pre-skip */
export function expectEmptyOggOpus(file: Uint8Array) {
  const list = pages(file)
  const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes.subarray(0, 8))
  expect(text(list[0]!.payload)).toBe('OpusHead')
  expect(text(list[1]!.payload)).toBe('OpusTags')
  expect(list.length).toBeGreaterThanOrEqual(3)
  const preSkip = new DataView(list[0]!.payload.buffer, list[0]!.payload.byteOffset).getUint16(
    10,
    true,
  )
  expect(list.at(-1)!.granule).toBe(BigInt(preSkip))
  expect(list.at(-1)!.flags & 4).toBe(4)
}
