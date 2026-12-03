// SPDX-License-Identifier: Apache-2.0
// The FLAC reader past 256 MiB (docs/format/gladaudio.md, Media): positions are plain numbers, so
// a frame that starts beyond byte 2^28 reads and checks the same as one at the start. The file is
// virtual: a few real parts and zeros between them, never 256 MiB of memory.
import { describe, expect, it } from 'vitest'
import { encodeFlacFile } from '../src/flac'
import { decodeFlac } from '../src/flac-decode'
import { sine } from './helpers'

const PADDING = 2 ** 24 - 1

/** a byte source of `length` bytes: `parts` at their offsets, zeros elsewhere */
function virtualFile(length: number, parts: [number, Uint8Array][]): Uint8Array {
  const byte = (i: number): number | undefined => {
    if (!(i >= 0 && i < length)) return undefined
    for (const [at, bytes] of parts) if (i >= at && i < at + bytes.length) return bytes[i - at]
    return 0
  }
  const range = (from: number, to = length) => {
    const out = new Uint8Array(Math.max(0, Math.min(to, length) - from))
    for (let i = 0; i < out.length; i++) out[i] = byte(from + i)!
    return out
  }
  return new Proxy(new Uint8Array(0), {
    get(_, key) {
      if (key === 'length' || key === 'byteLength') return length
      if (key === 'subarray' || key === 'slice') return range
      if (typeof key === 'string' && /^\d+$/.test(key)) return byte(Number(key))
      return undefined
    },
  })
}

/** a FLAC with padding blocks before its frames, so they start past `past` */
function farFlac(file: Uint8Array, past: number): Uint8Array {
  // the real file's metadata: STREAMINFO alone
  expect(file[4]! & 0x7f).toBe(0)
  const head = file.slice(0, 42)
  head[4] = 0 // STREAMINFO is no longer the last block
  const frames = file.subarray(42)
  const parts: [number, Uint8Array][] = [[0, head]]
  let at = 42
  const blocks = Math.ceil(past / (PADDING + 4))
  for (let i = 0; i < blocks; i++) {
    const last = i === blocks - 1 ? 0x80 : 0
    parts.push([at, new Uint8Array([last | 1, 0xff, 0xff, 0xff])])
    at += 4 + PADDING
  }
  parts.push([at, frames])
  return virtualFile(at + frames.length, parts)
}

describe('FLAC past 256 MiB', () => {
  it('a FLAC whose frames start past byte 2^28 decodes to the same samples', () => {
    const file = encodeFlacFile([sine(440, 0.2, 8000, 0.4)], 8000, 16)
    const far = farFlac(file, 2 ** 28 + 4096)
    expect(far.length).toBeGreaterThan(2 ** 28)
    const near = decodeFlac(file)
    const decoded = decodeFlac(far)
    expect(decoded.frames).toBe(near.frames)
    expect([...decoded.channels[0]!]).toEqual([...near.channels[0]!])
  })

  it('a FLAC cut past byte 2^28 fails at its end', () => {
    const file = encodeFlacFile([sine(440, 0.2, 8000, 0.4)], 8000, 16)
    const cut = file.subarray(0, file.length - 10)
    expect(() => decodeFlac(farFlac(cut, 2 ** 28 + 4096))).toThrow(/past the end of the file/)
  })
})
