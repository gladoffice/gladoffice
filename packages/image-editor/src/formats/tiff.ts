// SPDX-License-Identifier: Apache-2.0
// TIFF in and out with UTIF.js (utif2, MIT), loaded the first time a TIFF opens or saves
// (docs/spec/image-editor.md, Formats). UTIF.js writes uncompressed pictures only: LZW and
// Deflate strips are ours (Save options), with UTIF.js writing the directory.
import { zlibSync } from 'fflate'
import UTIF from 'utif2'
import type { Pixels } from '../pixels'
import { tiffWithinLimits } from './ifd'
import { lzw } from './lzw'
import { orient } from './orient'
import type { TiffCompression } from './save-options'

/** the largest page of a TIFF as RGBA, turned as its Orientation tag says */
export function decodeTiff(bytes: Uint8Array): Pixels {
  // a hostile file never reaches UTIF.js (loops, huge counts, huge pages)
  if (!tiffWithinLimits(bytes)) throw new Error('not a TIFF picture, or too large')
  const buffer = new Uint8Array(bytes).buffer
  // maker notes are camera data we never show (and a nested TIFF of their own)
  const decode = UTIF.decode as (
    buffer: ArrayBuffer,
    options: object,
  ) => ReturnType<typeof UTIF.decode>
  const pages = decode(buffer, { parseMN: false, debug: false })
  const size = (page: (typeof pages)[number]) =>
    Number((page.t256 as number[] | undefined)?.[0] ?? 0) *
    Number((page.t257 as number[] | undefined)?.[0] ?? 0)
  const page = pages.reduce<(typeof pages)[number] | undefined>(
    (best, next) => (!best || size(next) > size(best) ? next : best),
    undefined,
  )
  if (!page) throw new Error('not a TIFF picture')
  UTIF.decodeImage(buffer, page)
  const rgba = UTIF.toRGBA8(page)
  const pixels = {
    width: page.width,
    height: page.height,
    data: new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, page.width * page.height * 4),
  }
  // UTIF.js leaves the Orientation tag (274) to us
  return orient(pixels, Number((page.t274 as number[] | undefined)?.[0] ?? 1))
}

/** an RGBA TIFF, uncompressed or with LZW or Deflate strips and the horizontal predictor */
export function encodeTiff(p: Pixels, compression: TiffCompression = 'none'): Uint8Array {
  const rgba = new Uint8Array(p.data.buffer, p.data.byteOffset, p.data.length)
  if (compression === 'none') return new Uint8Array(UTIF.encodeImage(rgba, p.width, p.height))
  const row = p.width * 4
  // strips of about 128 KB before compression
  const rows = Math.max(1, Math.min(p.height, Math.floor((128 * 1024) / row)))
  const strips: Uint8Array[] = []
  for (let y = 0; y < p.height; y += rows) {
    const strip = rgba.slice(y * row, Math.min(p.height, y + rows) * row)
    // Predictor 2: each sample less the same sample of the pixel to its left, right to left
    for (let start = 0; start < strip.length; start += row)
      for (let i = start + row - 1; i >= start + 4; i--) strip[i] = (strip[i]! - strip[i - 4]!) & 0xff
    strips.push(compression === 'lzw' ? lzw(strip) : zlibSync(strip, { level: 9 }))
  }
  // the same tags as UTIF.encodeImage, with the strips' compression, predictor and places
  // UTIF.js's IFD type also names the decoded picture's fields, which a directory to write has not
  const ifd = (offsets: number[]): Parameters<typeof UTIF.encode>[0][number] => ({
    t256: [p.width],
    t257: [p.height],
    t258: [8, 8, 8, 8],
    t259: [compression === 'lzw' ? 5 : 8],
    t262: [2],
    t273: offsets,
    t277: [4],
    t278: [rows],
    t279: strips.map((s) => s.length),
    t282: [[72, 1]],
    t283: [[72, 1]],
    t284: [1],
    t286: [[0, 1]],
    t287: [[0, 1]],
    t296: [1],
    t317: [2],
    t338: [1],
  }) as unknown as Parameters<typeof UTIF.encode>[0][number]
  // the directory's size does not depend on the offsets' values: measured once, then written with them
  const head = UTIF.encode([ifd(strips.map(() => 0))]).byteLength
  const offsets: number[] = []
  let at = head + (head & 1)
  for (const s of strips) {
    offsets.push(at)
    at += s.length
  }
  const out = new Uint8Array(at)
  const directory = new Uint8Array(UTIF.encode([ifd(offsets)]))
  if (directory.length !== head) throw new Error('the TIFF directory changed size')
  out.set(directory)
  strips.forEach((s, i) => out.set(s, offsets[i]!))
  return out
}
