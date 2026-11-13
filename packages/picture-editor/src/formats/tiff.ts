// SPDX-License-Identifier: Apache-2.0
// TIFF in and out with UTIF.js (utif2, MIT), loaded the first time a TIFF opens or saves
// (docs/spec/picture-editor.md, Formats).
import UTIF from 'utif2'
import type { Pixels } from '../pixels'
import { tiffWithinLimits } from './ifd'
import { orient } from './orient'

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

/** an uncompressed RGBA TIFF */
export function encodeTiff(p: Pixels): Uint8Array {
  return new Uint8Array(
    UTIF.encodeImage(
      new Uint8Array(p.data.buffer, p.data.byteOffset, p.data.length),
      p.width,
      p.height,
    ),
  )
}
