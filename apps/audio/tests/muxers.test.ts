// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { aacConfigBytes, muxM4a } from '../src/encode/mp4-mux'
import { muxOpus, oggCrc } from '../src/encode/ogg-mux'

/** the boxes of an MP4 level: type, start of body, end */
function boxes(b: Uint8Array, from = 0, to = b.length) {
  const view = new DataView(b.buffer, b.byteOffset)
  const out: { type: string; body: number; end: number }[] = []
  for (let at = from; at < to;) {
    const size = view.getUint32(at)
    out.push({
      type: String.fromCharCode(...b.subarray(at + 4, at + 8)),
      body: at + 8,
      end: at + size,
    })
    expect(size).toBeGreaterThanOrEqual(8)
    at += size
  }
  expect(out.at(-1)!.end).toBe(to)
  return out
}

const find = (b: Uint8Array, path: string[], from = 0, to = b.length) => {
  let box = { body: from, end: to }
  for (const type of path) box = boxes(b, box.body, box.end).find((x) => x.type === type)!
  return box
}

describe('muxers', () => {
  it('the M4A writer nests its boxes and points stco at the packets', () => {
    const packets = [Uint8Array.of(1, 2, 3), Uint8Array.of(4, 5), Uint8Array.of(6)]
    const file = muxM4a({
      packets,
      packetFrames: 1024,
      sampleRate: 48000,
      channels: 2,
      config: aacConfigBytes(48000, 2),
      priming: 1024,
      frames: 2000,
      bitrate: 192000,
    })
    expect(boxes(file).map((x) => x.type)).toEqual(['ftyp', 'moov', 'mdat'])
    const view = new DataView(file.buffer)
    const stbl = ['moov', 'trak', 'mdia', 'minf', 'stbl']
    expect(boxes(file, find(file, stbl).body, find(file, stbl).end).map((x) => x.type)).toEqual([
      'stsd',
      'stts',
      'stsc',
      'stsz',
      'stco',
    ])
    const stco = find(file, [...stbl, 'stco'])
    const offset = view.getUint32(stco.body + 8)
    expect([...file.subarray(offset, offset + 6)]).toEqual([1, 2, 3, 4, 5, 6])
    const elst = find(file, ['moov', 'trak', 'edts', 'elst'])
    expect(view.getUint32(elst.body + 8)).toBe(2000)
    expect(view.getUint32(elst.body + 12)).toBe(1024)
    expect([...aacConfigBytes(48000, 2)]).toEqual([0x11, 0x90])
  })

  it('the Ogg muxer writes Opus pages with valid CRCs', () => {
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
