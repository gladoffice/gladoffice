// SPDX-License-Identifier: Apache-2.0
// The codecs without the editor (`@gladoffice/image-editor/codec`; docs/spec/conversions.md,
// Batch images): imported by the package's name, as the batch tool and the PDF editor do.
import { describe, expect, it, vi } from 'vitest'
import * as codec from '@gladoffice/image-editor/codec'

// the format worker's answers, without a worker
vi.mock('../src/formats/run', async () => ({
  runFormat: (await import('../src/formats/formats.worker')).answer,
}))

describe('the codec entry', () => {
  it('opens, resizes and writes pictures in a named format without the editor', async () => {
    expect(Object.keys(codec).sort()).toEqual(
      [
        'ICO_SIZES',
        'PICTURE_FORMATS',
        'QUALITY_START',
        'bmpBytes',
        'canEncode',
        'decode',
        'encodeAs',
        'icoBytes',
        'resizePixels',
        'tgaBytes',
      ].sort(),
    )
    const p = { width: 4, height: 2, data: new Uint8ClampedArray(32).fill(200) }
    // TGA written and read back through decode, by its bytes
    const tga = await codec.encodeAs(p, 'tga')
    expect(tga.type).toBe('image/x-tga')
    const back = await codec.decode(new File([tga], 'back.tga'))
    expect([back.pixels.width, back.pixels.height, back.type]).toEqual([4, 2, 'image/x-tga'])
    expect([...back.pixels.data]).toEqual([...p.data])
    expect([...(await codec.tgaBytes(p))]).toEqual([...new Uint8Array(await tga.arrayBuffer())])
    const bmp = await codec.bmpBytes(p)
    expect(String.fromCharCode(bmp[0]!, bmp[1]!)).toBe('BM')
    expect((await codec.encodeAs(p, 'bmp')).size).toBe(bmp.length)
    const half = codec.resizePixels(p, 2, 1)
    expect([half.width, half.height, half.data[0]]).toEqual([2, 1, 200])
    expect(codec.PICTURE_FORMATS.ico).toBe('image/x-icon')
  })

  it('a written picture keeps no colour under fully transparent pixels', async () => {
    // a removed background: red under alpha 0 beside an opaque green pixel
    const p = { width: 2, height: 1, data: new Uint8ClampedArray([255, 0, 0, 0, 0, 255, 0, 255]) }
    const back = await codec.decode(new File([await codec.encodeAs(p, 'tga')], 'x.tga'))
    expect([...back.pixels.data]).toEqual([0, 0, 0, 0, 0, 255, 0, 255])
    expect([...(await codec.tgaBytes(p))]).toEqual([
      ...new Uint8Array(await (await codec.encodeAs(p, 'tga')).arrayBuffer()),
    ])
    // the editor's own pixels keep their colours (Remove background stays undoable by a brush)
    expect([...p.data.subarray(0, 4)]).toEqual([255, 0, 0, 0])
  })
})
