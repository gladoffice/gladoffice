// SPDX-License-Identifier: Apache-2.0
// The codecs without the editor (`@gladoffice/picture-editor/codec`; docs/spec/conversions.md,
// Batch pictures): imported by the package's name, as the batch tool and the PDF editor do.
import { describe, expect, it } from 'vitest'
import * as codec from '@gladoffice/picture-editor/codec'

describe('the codec entry', () => {
  it('opens, resizes and writes pictures in a named format without the editor', async () => {
    expect(Object.keys(codec).sort()).toEqual(
      ['ICO_SIZES', 'PICTURE_FORMATS', 'QUALITY_START', 'bmpBytes', 'canEncode', 'decode', 'encodeAs', 'icoBytes', 'resizePixels', 'tgaBytes'].sort(),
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
})
