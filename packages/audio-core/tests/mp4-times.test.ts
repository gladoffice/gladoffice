// SPDX-License-Identifier: Apache-2.0
// No export time in the MP4 (docs/spec/video.md, 4, No export time in the MP4).
import { afterEach, expect, it, vi } from 'vitest'
import {
  BufferTarget,
  EncodedPacket,
  EncodedVideoPacketSource,
  Mp4OutputFormat,
  Output,
} from 'mediabunny'
import { unstampMp4 } from '../src/encoders/mp4-times'

afterEach(() => void vi.useRealTimers())

/** two frames muxed as the export muxes them, at the clock's `time` */
async function muxAt(time: string): Promise<Uint8Array> {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(time))
  const target = new BufferTarget()
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target })
  output.setMetadataTags({ title: 'Trailer', raw: { cprt: 'CC0-1.0' } })
  const source = new EncodedVideoPacketSource('vp9')
  output.addVideoTrack(source, { frameRate: 2 })
  await output.start()
  const data = new Uint8Array([1, 2, 3, 4])
  await source.add(new EncodedPacket(data, 'key', 0, 0.5), {
    decoderConfig: { codec: 'vp09.00.10.08', codedWidth: 16, codedHeight: 16 },
  })
  await source.add(new EncodedPacket(data, 'delta', 0.5, 0.5))
  await output.finalize()
  vi.useRealTimers()
  return new Uint8Array(target.buffer!)
}

/** the creation and modification times of each `name` box (version 0 layout) */
function times(bytes: Uint8Array, name: string): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const text = new TextDecoder('latin1').decode(bytes)
  const out: number[] = []
  for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 4)) {
    expect(bytes[at + 4]).toBe(0)
    out.push(view.getUint32(at + 8), view.getUint32(at + 12))
  }
  return out
}

it('an MP4 muxed at two times gives the same bytes', async () => {
  const early = await muxAt('2026-01-02T03:04:05Z')
  const late = await muxAt('2026-01-02T03:05:45Z')
  // Mediabunny stamps the clock: the raw files differ
  expect(Buffer.from(early).equals(Buffer.from(late))).toBe(false)
  const a = unstampMp4(early)
  const b = unstampMp4(late)
  expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true)
  for (const box of ['mvhd', 'tkhd', 'mdhd']) {
    const found = times(a, box)
    expect(found.length, box).toBeGreaterThan(0)
    expect(found.every((t) => t === 0)).toBe(true)
  }
  // only the times change: the tags and the frames are kept
  expect(a.length).toBe(early.length)
  expect(new TextDecoder('latin1').decode(a)).toContain('Trailer')
})

it('a version 1 header has its 64-bit times cleared too', () => {
  // moov > mvhd, version 1: size, type, version and flags, creation, modification (u64)
  const mvhd = new Uint8Array(8 + 4 + 8 + 8 + 4)
  const view = new DataView(mvhd.buffer)
  view.setUint32(0, mvhd.length)
  mvhd.set(new TextEncoder().encode('mvhd'), 4)
  mvhd[8] = 1
  view.setBigUint64(12, 5_000_000_000n)
  view.setBigUint64(20, 5_000_000_001n)
  view.setUint32(28, 1000)
  const moov = new Uint8Array(8 + mvhd.length)
  new DataView(moov.buffer).setUint32(0, moov.length)
  moov.set(new TextEncoder().encode('moov'), 4)
  moov.set(mvhd, 8)
  const out = new DataView(unstampMp4(moov).buffer)
  expect(out.getBigUint64(8 + 12)).toBe(0n)
  expect(out.getBigUint64(8 + 20)).toBe(0n)
  // the timescale after them is kept
  expect(out.getUint32(8 + 28)).toBe(1000)
})
