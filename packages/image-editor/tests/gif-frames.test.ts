// SPDX-License-Identifier: Apache-2.0
// GIF in as frames and Export frames (docs/spec/image-editor.md, Full image editor →
// Formats).
import { encodeGifFrames } from '../src/animation/gif-out'
import { unzipSync } from 'fflate'
import { GIFEncoder } from 'gifenc'
import { describe, expect, it, vi } from 'vitest'
import { decode } from '../src/codec'
import { docFrom } from '../src/doc'
import { framesZip } from '../src/formats/frames'
import { gifFrames } from '../src/formats/gif-frames'
import type { FormatRequest } from '../src/formats/formats.worker'
import { blank } from '../src/pixels'
import { at, solid } from './harness'

// the format worker's answer, without a worker
vi.mock('../src/formats/run', () => ({
  runFormat: async (request: FormatRequest) => {
    if (request.op !== 'decode-gif') throw new Error(request.op)
    return (await import('../src/formats/gif-frames')).gifFrames(request.bytes) ?? { still: true }
  },
}))

/** an 8 × 4 GIF: red; then blue on the left half over it (the right half transparent); then green */
function animated(): Uint8Array {
  const gif = GIFEncoder()
  const palette = [
    [255, 0, 0],
    [0, 0, 255],
    [0, 255, 0],
    [0, 0, 0],
  ]
  const frame = (f: (x: number) => number) => Uint8Array.from({ length: 32 }, (_, i) => f(i % 8))
  gif.writeFrame(
    frame(() => 0),
    8,
    4,
    { palette, delay: 100, repeat: 0 },
  )
  gif.writeFrame(
    frame((x) => (x < 4 ? 1 : 3)),
    8,
    4,
    { palette, delay: 100, transparent: true, transparentIndex: 3 },
  )
  gif.writeFrame(
    frame(() => 2),
    8,
    4,
    { palette, delay: 100 },
  )
  gif.finish()
  return gif.bytes()
}

describe('GIF frames', () => {
  it('an animated GIF opens with one layer per frame', async () => {
    const decoded = await decode(new Blob([animated().slice()], { type: 'image/gif' }))
    expect(decoded.type).toBe('image/gif')
    const doc = docFrom(decoded, 'Background')
    expect([doc.width, doc.height]).toEqual([8, 4])
    // three frames, then their Frames group (Animation)
    expect(doc.layers.length).toBe(4)
    // bottom first; each layer is the whole picture at that moment
    const [first, second, third] = doc.layers.map((l) => l.pixels)
    expect(at(first!, 6, 1)).toEqual([255, 0, 0, 255])
    expect(at(second!, 1, 1)).toEqual([0, 0, 255, 255])
    expect(at(second!, 6, 1)).toEqual([255, 0, 0, 255])
    expect(at(third!, 6, 1)).toEqual([0, 255, 0, 255])
    // each layer keeps its frame's delay (ms), through a duplicate and its undo
    expect(doc.layers.map((l) => l.delay)).toEqual([100, 100, 100, undefined])
    doc.duplicateLayer(1)
    expect(doc.layers.map((l) => l.delay)).toEqual([100, 100, 100, 100, undefined])
    doc.undo()
    expect(doc.layers.length).toBe(4)

    // a still GIF is the browser's to open
    const still = GIFEncoder()
    still.writeFrame(new Uint8Array(4), 2, 2, {
      palette: [
        [1, 2, 3],
        [0, 0, 0],
      ],
    })
    still.finish()
    expect(gifFrames(still.bytes())).toBeNull()
  })

  it('Export frames writes one PNG per layer into a ZIP', async () => {
    const layers = [
      { pixels: solid(2, 2, [255, 0, 0, 255]) },
      { kind: 'group' as const, pixels: blank(0, 0) },
      { pixels: solid(2, 2, [0, 255, 0, 255]) },
      { pixels: solid(2, 2, [0, 0, 255, 255]) },
    ]
    // a stand-in PNG encoder that records the picture it got
    const png = async (p: { data: Uint8ClampedArray }) =>
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...p.data.subarray(0, 3)])
    const files = unzipSync(await framesZip(layers, png))
    expect(Object.keys(files)).toEqual(['frame-001.png', 'frame-002.png', 'frame-003.png'])
    expect([...files['frame-001.png']!]).toEqual([0x89, 0x50, 0x4e, 0x47, 255, 0, 0])
    expect([...files['frame-002.png']!].slice(4)).toEqual([0, 255, 0])
    expect([...files['frame-003.png']!].slice(4)).toEqual([0, 0, 255])
  })
})

it('GIF keeps exact colors and transparency per frame', () => {
  const frames = [0, 1].map((green) => {
    const pixels = blank(256, 1)
    for (let x = 1; x < 256; x++) pixels.data.set([x, green, 0, 255], x * 4)
    return { pixels, delay: 100 }
  })
  for (const dither of [false, true]) {
    const bytes = encodeGifFrames(frames, 256, 1, 0, 256, dither)
    expect(gifFrames(bytes)!.layers.map((l) => l.pixels)).toEqual(frames.map((f) => f.pixels))
  }
})
