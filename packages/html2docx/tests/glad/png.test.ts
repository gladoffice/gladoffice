// SPDX-License-Identifier: Apache-2.0
import { crc32, inflateSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { rgbPng } from '../../src/glad/png'

it('writes one pixel of the colour as a PNG every reader accepts', () => {
  const png = Buffer.from(rgbPng([0xf0, 0xe8, 0xd8]))
  expect(png.toString('latin1', 1, 4)).toBe('PNG')
  const chunks: Record<string, Buffer> = {}
  for (let at = 8; at < png.length;) {
    const end = at + 8 + png.readUInt32BE(at)
    expect(png.readUInt32BE(end)).toBe(crc32(png.subarray(at + 4, end)))
    chunks[png.toString('latin1', at + 4, at + 8)] = png.subarray(at + 8, end)
    at = end + 4
  }
  expect([...chunks.IHDR!]).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])
  expect([...inflateSync(chunks.IDAT!)]).toEqual([0, 0xf0, 0xe8, 0xd8])
  expect(Object.keys(chunks)).toEqual(['IHDR', 'IDAT', 'IEND'])
})
