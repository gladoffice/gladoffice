// SPDX-License-Identifier: Apache-2.0
// Opening a large picture (docs/spec/image-editor.md, Off the page): the format worker scales
// it to the editor's size and transfers the pixels back; a picture the browser decodes is drawn
// in the worker when large, on the page when small.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { decode } from '../src/codec'
import { MAX_SIDE } from '../src/doc'
import { answer, transfers, type FormatRequest } from '../src/formats/formats.worker'
import { encodePsd } from '../src/formats/psd'
import { encodeTiff } from '../src/formats/tiff'
import { solid } from './harness'

const sent: { request: FormatRequest; transfer: Transferable[] }[] = []
vi.mock('../src/formats/run', () => ({
  runFormat: async (request: FormatRequest, transfer: Transferable[] = []) => {
    sent.push({ request, transfer })
    return { pixels: solid(4, 4, [1, 2, 3, 255]) }
  },
}))

afterEach(() => {
  sent.length = 0
  vi.unstubAllGlobals()
})

describe('opening a large picture', () => {
  it("the format worker scales a large picture to the editor's size and transfers it", async () => {
    // a TIFF wider than the editor's largest side
    const tiff = await answer({ op: 'decode-tiff', bytes: encodeTiff(solid(5000, 4, [200, 10, 10, 255])) })
    if (!('pixels' in tiff) || !tiff.pixels || !('from' in tiff)) throw new Error('no pixels')
    expect([tiff.pixels.width, tiff.pixels.height]).toEqual([MAX_SIDE, 3])
    expect(tiff.from).toEqual({ width: 5000, height: 4 })
    expect(transfers(tiff)).toEqual([tiff.pixels.data.buffer])

    // a PSD of two Normal layers: scaled, and flattened here too; each buffer transferred once
    const a = solid(5000, 2, [255, 0, 0, 255])
    const b = solid(5000, 2, [0, 0, 255, 128])
    const layers = [
      { name: 'a', visible: true, opacity: 1, pixels: a },
      { name: 'b', visible: true, opacity: 1, pixels: b },
    ]
    const psd = await answer({ op: 'decode-psd', bytes: encodePsd(layers, 5000, 2, a) })
    if (!('layers' in psd)) throw new Error('no layers')
    expect([psd.width, psd.height, psd.from]).toEqual([MAX_SIDE, 2, { width: 5000, height: 2 }])
    expect(psd.layers.map((l) => [l.pixels.width, l.pixels.height])).toEqual([
      [MAX_SIDE, 2],
      [MAX_SIDE, 2],
    ])
    expect([psd.pixels!.width, psd.pixels!.height]).toEqual([MAX_SIDE, 2])
    const buffers = transfers(psd)
    expect(buffers).toHaveLength(3)
    expect(buffers).toContain(psd.pixels!.data.buffer)
  })

  it('a small picture is drawn on the page', async () => {
    const drawnHere: number[][] = []
    class FakeBitmap {
      constructor(
        readonly width: number,
        readonly height: number,
      ) {}
      close() {}
    }
    class FakeCanvas {
      constructor(
        readonly width: number,
        readonly height: number,
      ) {}
      getContext() {
        const { width, height } = this
        return {
          drawImage: () => drawnHere.push([width, height]),
          getImageData: () => ({ data: new Uint8ClampedArray(width * height * 4) }),
        }
      }
    }
    let size = [1000, 800]
    vi.stubGlobal('ImageBitmap', FakeBitmap)
    vi.stubGlobal('OffscreenCanvas', FakeCanvas)
    vi.stubGlobal('Worker', class {})
    vi.stubGlobal('createImageBitmap', async () => new FakeBitmap(size[0]!, size[1]!))
    const png = () => new Blob([Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)], { type: 'image/png' })

    // 0.8 megapixels: drawn here
    const small = await decode(png())
    expect(sent).toHaveLength(0)
    expect(drawnHere).toEqual([[1000, 800]])
    expect([small.pixels.width, small.pixels.height]).toEqual([1000, 800])

    // 6 megapixels: the bitmap goes to the format worker, transferred, with the editor's size
    size = [3000, 2000]
    const large = await decode(png())
    expect(drawnHere).toHaveLength(1)
    expect(sent).toHaveLength(1)
    const { request, transfer } = sent[0]!
    expect(request.op).toBe('draw-bitmap')
    if (request.op !== 'draw-bitmap') return
    expect([request.width, request.height]).toEqual([3000, 2000])
    expect(transfer).toEqual([request.bitmap])
    expect(large.pixels.width).toBe(4)
  })
})
