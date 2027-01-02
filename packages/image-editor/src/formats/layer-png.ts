// SPDX-License-Identifier: Apache-2.0
// A layer's PNG in a `.gladimage` (docs/spec/gladimage.md, Entries): encodePng's file, its rows
// filtered where that makes it smaller. A large one is compressed a few rows at a time, so it
// needs no second copy of its pixels (docs/spec/image-editor.md, A save in parts).
import { Zlib, zlibSync } from 'fflate'
import { concat, PNG_SIGNATURE, pngChunk, pngHeader, pngRows } from '@gladoffice/platform/png'
import type { Pixels } from '../pixels'

type Rows = (p: Pixels, from: number, to: number) => Uint8Array
type Level = 4 | 6

const plainRows: Rows = ({ width, data }, from, to) =>
  pngRows(width, to - from, data.subarray(from * width * 4, to * width * 4))

/**
 * each row behind the filter (none, left, above or Paeth) whose bytes are nearest to 0 in sum,
 * the PNG specification's advice, by every eighth pixel: all of them chose no better and took
 * three times as long
 */
const filteredRows: Rows = ({ width, data }, from, to) => {
  const stride = width * 4
  const out = new Uint8Array((stride + 1) * (to - from))
  // one pixel of zeros in front of each row, as the filters see it
  let up = new Uint8Array(stride + 4)
  let row = new Uint8Array(stride + 4)
  if (from) up.set(data.subarray((from - 1) * stride, from * stride), 4)
  const paeth = (i: number) => {
    const [a, b, c] = [row[i - 4]!, up[i]!, up[i - 4]!]
    const pa = b > c ? b - c : c - b
    const pb = a > c ? a - c : c - a
    const pc = Math.abs(a + b - 2 * c)
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
  }
  const far = (d: number) => ((d & 255) < 128 ? d & 255 : 256 - (d & 255))
  for (let y = from, o = 0; y < to; y++) {
    row.set(data.subarray(y * stride, (y + 1) * stride), 4)
    const sums = [0, 0, 0, 0]
    for (let p = 4; p < stride + 4; p += 32)
      for (let i = p; i < p + 3; i++) {
        sums[0]! += far(row[i]!)
        sums[1]! += far(row[i]! - row[i - 4]!)
        sums[2]! += far(row[i]! - up[i]!)
        sums[3]! += far(row[i]! - paeth(i))
      }
    const filter = [0, 1, 2, 4][sums.indexOf(Math.min(...sums))]!
    out[o++] = filter
    if (filter === 0) for (let i = 4; i < stride + 4; i++) out[o++] = row[i]!
    else if (filter === 1) for (let i = 4; i < stride + 4; i++) out[o++] = row[i]! - row[i - 4]!
    else if (filter === 2) for (let i = 4; i < stride + 4; i++) out[o++] = row[i]! - up[i]!
    else for (let i = 4; i < stride + 4; i++) out[o++] = row[i]! - paeth(i)
    ;[up, row] = [row, up]
  }
  return out
}

/** up to this many bytes of pixels both ways are made whole, and the smaller kept */
const SMALL = 16_000_000
/** the bytes of rows a larger one compresses at a time, and the bands it chooses the way by */
const PART = 8_000_000
const BANDS = 8
const BAND_ROWS = 64

// filtered rows compress at level 4 to within 2 % of level 6, in the time plain ones take at 6
const ways: [Rows, Level][] = [
  [plainRows, 6],
  [filteredRows, 4],
]

function idatOf(p: Pixels): Uint8Array {
  const { height } = p
  const stride = p.width * 4 + 1
  const whole = ([rows, level]: [Rows, Level], from = 0, to = height) =>
    zlibSync(rows(p, from, to), { level })
  if (stride * height <= SMALL) {
    const [plain, filtered] = ways.map((way) => whole(way))
    return filtered!.length < plain!.length ? filtered! : plain!
  }
  const rows = Math.min(BAND_ROWS, height)
  const size = (way: [Rows, Level]) => {
    let sum = 0
    for (let i = 0; i < BANDS; i++) {
      const from = Math.floor(((height - rows) * i) / (BANDS - 1))
      sum += whole(way, from, from + rows).length
    }
    return sum
  }
  const [make, level] = size(ways[1]!) < size(ways[0]!) ? ways[1]! : ways[0]!
  const parts: Uint8Array[] = []
  const zlib = new Zlib({ level }, (part) => parts.push(part))
  const step = Math.max(1, Math.floor(PART / stride))
  for (let y = 0; y < height; y += step)
    zlib.push(make(p, y, Math.min(height, y + step)), y + step >= height)
  return concat(parts)
}

export const layerPng = (p: Pixels): Uint8Array =>
  concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', pngHeader(p.width, p.height, 8, 6)),
    pngChunk('IDAT', idatOf(p)),
    pngChunk('IEND', []),
  ])
