// SPDX-License-Identifier: Apache-2.0
// A PNG or TIFF of 16 bits a channel from the opened file's samples (docs/spec/image-editor.md,
// 16 bits a channel): in the formats worker, and on the command line.
import { readPng16, writePng16 } from '@gladoffice/platform/png16'
import type { Pixels } from '../pixels'
import type { Tables16 } from './deep'
import type { TiffCompression } from './save-options'
import { readTiff16, writeTiff16 } from './tiff'

export interface DeepFile {
  /** the opened file */
  source: Uint8Array
  /** the same picture as the editor opened it */
  pixels: Pixels
  tables: Tables16
  type: 'image/png' | 'image/tiff'
  compression?: TiffCompression | undefined
}

/** how far a decoder's rounding, also of premultiplied colour, may lie from the file's samples */
const NEAR = 3

/**
 * the file, or none where the source does not read to its end, its samples are not what the
 * editor shows, or the memory is short: a save then has 8 bits
 */
export function deepFile(request: DeepFile): Uint8Array | undefined {
  try {
    return rewritten(request)
  } catch {
    return undefined
  }
}

function rewritten({
  source,
  pixels,
  tables,
  type,
  compression,
}: DeepFile): Uint8Array | undefined {
  const rows = source[0] === 0x89 ? readPng16(source) : readTiff16(source)
  const { width, height, data } = pixels
  if (!rows || rows.width !== width || rows.height !== height) return undefined
  const alpha = rows.channels % 2 === 0
  const colours = rows.channels > 2 ? 3 : 1
  // grey stays grey unless an adjustment tints it
  const [red, ...others] = tables
  const written =
    colours === 3 || others.some((table) => table.some((v, i) => v !== red[i])) ? 3 : 1
  const channels = (written + (alpha ? 1 : 0)) as 1 | 2 | 3 | 4
  const out =
    type === 'image/png'
      ? writePng16(width, height, channels)
      : writeTiff16(width, height, channels, compression)
  const line = new Uint16Array(width * channels)
  rows.each((samples, y) => {
    for (let x = 0; x < width; x++) {
      const from = x * rows.channels
      const to = x * channels
      const shown = (y * width + x) * 4
      const a = alpha ? samples[from + colours]! : 65535
      for (let c = 0; c < 3; c++) {
        const v = samples[from + (colours === 3 ? c : 0)]!
        if (Math.abs(v / 257 - data[shown + c]!) * a > NEAR * 65535)
          throw new Error('not the samples shown')
        // a transparent pixel keeps no hidden colour
        if (c < written) line[to + c] = a ? tables[c]![v]! : 0
      }
      if (alpha) line[to + written] = a
    }
    out.row(line)
  })
  return out.end()
}
