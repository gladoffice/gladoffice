// SPDX-License-Identifier: Apache-2.0
/**
 * PNG writing shared by the fixed-page viewers and the image editor's indexed PNG: the CRC-32
 * PNG chunks carry, a chunk, and a whole RGBA PNG (8 bits, no filter) on fflate's zlib, so no
 * canvas is needed (docs/spec/viewers.md, Fixed-page documents › Save As). The APNG writer
 * (animated-image.ts) keeps its own small copy, as it loads without fflate, and so does the PDF
 * editor's PNG (CompressionStream, in its first open, which this module would add a request to).
 */
import { zlibSync } from 'fflate'

export const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

/** CRC-32 (ISO 3309), as PNG chunks carry it; `before` is the CRC of the bytes in front */
export function crc32(bytes: Uint8Array, before = 0): number {
  let c = ~before
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** the parts one after another */
export function concat(parts: (Uint8Array | readonly number[])[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/** a PNG chunk: length, type, data and the CRC of type and data */
export function pngChunk(type: string, data: Uint8Array | readonly number[]): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

/** the IHDR data of a `width` × `height` image of `depth` bits and colour `type` */
export function pngHeader(width: number, height: number, depth: number, type: number): Uint8Array {
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header.set([depth, type, 0, 0, 0], 8)
  return header
}

/** RGBA rows with a filter byte (0, none) in front of each, as IDAT compresses them */
export function pngRows(
  width: number,
  height: number,
  rgba: Uint8Array | Uint8ClampedArray,
): Uint8Array {
  const raw = new Uint8Array((width * 4 + 1) * height)
  for (let y = 0; y < height; y++)
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1)
  return raw
}

/** RGBA pixels as a PNG file, with its resolution when given */
export function encodePng(
  width: number,
  height: number,
  rgba: Uint8Array | Uint8ClampedArray,
  dpi?: number,
): Uint8Array {
  const parts = [PNG_SIGNATURE, pngChunk('IHDR', pngHeader(width, height, 8, 6))]
  if (dpi) {
    const phys = new Uint8Array(9)
    const ppm = Math.round(dpi / 0.0254)
    new DataView(phys.buffer).setUint32(0, ppm)
    new DataView(phys.buffer).setUint32(4, ppm)
    phys[8] = 1
    parts.push(pngChunk('pHYs', phys))
  }
  parts.push(
    pngChunk('IDAT', zlibSync(pngRows(width, height, rgba), { level: 6 })),
    pngChunk('IEND', []),
  )
  return concat(parts)
}
