// SPDX-License-Identifier: Apache-2.0
// PNG with a palette (docs/spec/image-editor.md, Save options): our own small writer, in the
// format worker. Colour type 3 with PLTE, tRNS for the palette's alpha (its translucent
// entries first, so the chunk stays short), 1-, 2-, 4- or 8-bit indices, deflate by fflate.
import { zlibSync } from 'fflate'
import { concat, PNG_SIGNATURE, pngChunk as chunk, pngHeader } from '@gladoffice/platform/png'
import type { Pixels } from '../pixels'
import { reduce } from './palette'

/** `p` as a PNG of at most `colors` colors */
export function indexedPng(p: Pixels, colors: number, dither = false): Uint8Array {
  const { palette, index } = reduce(p, colors, { dither })
  return encodeIndexedPng(p.width, p.height, palette, index)
}

/** a PNG of `index` (one palette entry a pixel) and its `palette` ([r, g, b, a] each, at most 256) */
function encodeIndexedPng(
  width: number,
  height: number,
  palette: readonly number[][],
  index: Uint8Array,
): Uint8Array {
  // translucent entries first: tRNS lists alpha up to the last translucent one
  const order = palette
    .map((_, i) => i)
    .sort((a, b) => Number(palette[a]![3] === 255) - Number(palette[b]![3] === 255))
  const place = new Uint8Array(palette.length)
  order.forEach((from, to) => (place[from] = to))
  const sorted = order.map((i) => palette[i]!)
  const depth = sorted.length <= 2 ? 1 : sorted.length <= 4 ? 2 : sorted.length <= 16 ? 4 : 8
  const perByte = 8 / depth
  const stride = Math.ceil(width / perByte)
  // each row: filter type 0 (none, best for indices), then the packed indices
  const raw = new Uint8Array((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1) + 1
    for (let x = 0; x < width; x++) {
      const v = place[index[y * width + x]!]!
      const k = row + Math.floor(x / perByte)
      raw[k] = raw[k]! | (v << (8 - depth * ((x % perByte) + 1)))
    }
  }
  const header = pngHeader(width, height, depth, 3)
  const translucent = sorted.filter((c) => c[3] !== 255).length
  return concat([
    PNG_SIGNATURE,
    chunk('IHDR', header),
    chunk('PLTE', Uint8Array.from(sorted.flatMap((c) => [c[0]!, c[1]!, c[2]!]))),
    ...(translucent
      ? [chunk('tRNS', Uint8Array.from(sorted.slice(0, translucent).map((c) => c[3]!)))]
      : []),
    chunk('IDAT', zlibSync(raw, { level: 9 })),
    chunk('IEND', new Uint8Array(0)),
  ])
}
