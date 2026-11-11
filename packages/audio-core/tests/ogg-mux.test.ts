// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { muxOpus, oggCrc } from '../src/encoders/ogg-mux'

describe('the shared Ogg muxer', () => {
  it('the Ogg muxer writes mono Opus pages with valid CRCs', () => {
    const file = muxOpus([{ data: new Uint8Array(300).fill(7), samples: 960 }], 312, 900, 1)
    let pages = 0
    for (let at = 0; at < file.length; pages++) {
      expect(String.fromCharCode(...file.subarray(at, at + 4))).toBe('OggS')
      const segments = file[at + 26]!
      const size =
        27 + segments + file.subarray(at + 27, at + 27 + segments).reduce((a, b) => a + b, 0)
      const page = file.slice(at, at + size)
      const crc = new DataView(page.buffer).getUint32(22, true)
      page.fill(0, 22, 26)
      expect(oggCrc(page)).toBe(crc)
      at += size
    }
    expect(pages).toBe(3)
    // OpusHead follows the 27-byte header and one lacing value; its channel count is byte 9
    expect(file[28 + 9]).toBe(1)
  })
})
