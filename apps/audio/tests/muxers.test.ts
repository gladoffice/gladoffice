// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { aacConfigBytes, muxM4a } from '@gladoffice/audio-core/encoders/mp4-mux'
import { runEncoder } from '../src/encode/webcodecs'
import { encode } from '../src/encode/save'

vi.mock('../src/encode/webcodecs', () => ({ runEncoder: vi.fn() }))

afterEach(() => vi.unstubAllGlobals())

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

describe('the M4A writer', () => {
  it('the M4A writer takes an hour of packets', () => {
    // 168,750 AAC packets (an hour at 48 kHz): no argument list or spread per packet
    const count = Math.ceil((3600 * 48000) / 1024)
    const packets = Array.from({ length: count }, (_, i) => Uint8Array.of(i & 0xff))
    const file = muxM4a({
      packets,
      packetFrames: 1024,
      sampleRate: 48000,
      channels: 2,
      config: aacConfigBytes(48000, 2),
      priming: 1024,
      frames: 3600 * 48000,
      bitrate: 192000,
    })
    const stsz = find(file, ['moov', 'trak', 'mdia', 'minf', 'stbl', 'stsz'])
    expect(new DataView(file.buffer).getUint32(stsz.body + 8)).toBe(count)
    expect(file[file.length - 1]).toBe((count - 1) & 0xff)
  })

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

  it('Save As M4A keeps the AAC packets and plays only the requested frames', async () => {
    // Supply the packets the browser codec would return, including priming and a spare tail.
    const packets = [Uint8Array.of(1, 2), Uint8Array.of(3), Uint8Array.of(4, 5), Uint8Array.of(6)]
    vi.mocked(runEncoder).mockResolvedValueOnce({
      packets: packets.map((data, i) => ({
        data,
        timestamp: Math.round(((i - 1) * 1024e6) / 48000),
      })),
    })
    vi.stubGlobal('AudioData', class {})
    vi.stubGlobal('AudioEncoder', { isConfigSupported: async () => ({ supported: true }) })
    const left = new Float32Array(1500).fill(0.25)
    const right = new Float32Array(1500).fill(-0.25)
    const file = await encode('m4a', [left, right], 48000)
    const [config, pcm, frame] = vi.mocked(runEncoder).mock.calls[0]!
    expect(config).toMatchObject({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2 })
    expect(pcm).toEqual([left, right])
    expect(frame).toBe(1024)

    const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
    const trak = ['moov', 'trak']
    const elst = find(file, [...trak, 'edts', 'elst'])
    expect(view.getUint32(elst.body + 8)).toBe(1500)
    expect(view.getUint32(elst.body + 12)).toBe(1024)
    const stco = find(file, [...trak, 'mdia', 'minf', 'stbl', 'stco'])
    const mdat = find(file, ['mdat'])
    expect(view.getUint32(stco.body + 8)).toBe(mdat.body)
    expect([...file.subarray(mdat.body, mdat.end)]).toEqual([1, 2, 3, 4, 5])
  })
})
