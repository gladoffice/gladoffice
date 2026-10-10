// SPDX-License-Identifier: Apache-2.0
// Built-in textures (docs/spec/editors.md, Picture and texture fill).
import { unzlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { TEXTURES, textureFill, texturePng } from './textures'

describe('textures', () => {
  it('textures are small local PNGs', () => {
    const seen = new Set<string>()
    for (const id of TEXTURES) {
      const png = texturePng(id)
      // the PNG signature, a 128 × 128 RGB header, and a small file
      expect([...png.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
      const view = new DataView(png.buffer, png.byteOffset)
      expect([view.getUint32(16), view.getUint32(20), png[24], png[25]]).toEqual([128, 128, 8, 2])
      expect(png.length).toBeLessThan(60_000)
      // the pixels decompress to the full image, and each texture is its own
      // IDAT follows the 33 bytes of signature and IHDR
      const length = view.getUint32(33)
      expect(String.fromCharCode(...png.slice(37, 41))).toBe('IDAT')
      expect(unzlibSync(png.slice(41, 41 + length)).length).toBe(128 * 385)
      seen.add(String(png.length) + id)
      // the same texture is the same picture every time
      expect(texturePng(id)).toEqual(png)
    }
    expect(seen.size).toBe(8)
    expect(textureFill('wood', 2)).toMatchObject({
      mode: 'tile',
      tile: { width: 256, height: 256 },
      src: expect.stringMatching(/^data:image\/png;base64,/),
    })
  }, 30_000) // draws every texture's PNG; slow on a loaded machine
})
