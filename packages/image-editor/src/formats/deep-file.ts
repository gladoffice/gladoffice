// SPDX-License-Identifier: Apache-2.0
// A PNG or TIFF of 16 bits a channel from the opened file's samples (docs/spec/image-editor.md,
// 16 bits a channel): in the formats worker, and on the command line.
import { readPng16, writePng16 } from '@gladoffice/platform/png16'
import { MIXING } from '../adjust/maps'
import type { Values } from '../adjust/registry'
import type { Pixels } from '../pixels'
import type { TiffCompression } from './save-options'
import { readTiff16, writeTiff16 } from './tiff'

/** what an adjustment layer, or several in one, makes of the samples: a row at a time */
export type DeepStep = {
  /** its mask, a weight a pixel */
  weights?: Uint8Array<ArrayBuffer> | undefined
} & (
  | {
      /** a table a channel: what each 16-bit sample becomes, 0–255 and unrounded */
      tables: Float64Array[]
    }
  /** one of `MIXING` */
  | { id: string; values: Values; opacity: number }
)

export interface DeepFile {
  /** the opened file */
  source: Uint8Array
  /** the same picture as the editor opened it */
  pixels: Pixels
  steps: DeepStep[]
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

/** RGBA of 0–255, unrounded, and the step's result beside it */
const rowOf = (width: number) => {
  const samples = () => ({ width, height: 1, data: new Float32Array(width * 4) })
  return { row: samples(), to: samples() }
}

/** the step on `row`, whose first pixel is the picture's `at`th */
function take(step: DeepStep, { row, to }: ReturnType<typeof rowOf>, at = 0, masked = true): void {
  const from = row.data
  const out = to.data
  let k = 1
  if ('tables' in step)
    for (let i = 0; i < from.length; i += 4)
      for (let c = 0; c < 3; c++) out[i + c] = step.tables[c]![Math.round(from[i + c]! * 257)]!
  else {
    MIXING.get(step.id)!.apply!(step.values, row, to)
    k = step.opacity
  }
  const weights = masked ? step.weights : undefined
  for (let i = 0, p = at; i < from.length; i += 4, p++) {
    const w = weights ? (k * weights[p]!) / 255 : k
    for (let c = 0; c < 3; c++) from[i + c]! += (out[i + c]! - from[i + c]!) * w
  }
}

/** whether a step makes a colour of a grey */
function tints(steps: readonly DeepStep[]): boolean {
  const greys = rowOf(65536)
  const { data } = greys.row
  return steps.some((step) => {
    for (let i = 0; i < data.length; i++) data[i] = (i >> 2) / 257
    take(step, greys, 0, false)
    const at = (i: number) => Math.round(data[i]! * 257)
    for (let i = 0; i < data.length; i += 4)
      if (at(i) !== at(i + 1) || at(i) !== at(i + 2)) return true
    return false
  })
}

function rewritten({ source, pixels, steps, type, compression }: DeepFile): Uint8Array | undefined {
  const rows = source[0] === 0x89 ? readPng16(source) : readTiff16(source)
  const { width, height, data } = pixels
  if (!rows || rows.width !== width || rows.height !== height) return undefined
  const alpha = rows.channels % 2 === 0
  const colours = rows.channels > 2 ? 3 : 1
  // grey stays grey unless an adjustment tints it
  const written = colours === 3 || tints(steps) ? 3 : 1
  const channels = (written + (alpha ? 1 : 0)) as 1 | 2 | 3 | 4
  const out =
    type === 'image/png'
      ? writePng16(width, height, channels)
      : writeTiff16(width, height, channels, compression)
  const line = new Uint16Array(width * channels)
  const work = rowOf(width)
  const values = work.row.data
  rows.each((samples, y) => {
    const first = y * width
    for (let x = 0; x < width; x++) {
      const from = x * rows.channels
      const shown = (first + x) * 4
      const a = alpha ? samples[from + colours]! : 65535
      for (let c = 0; c < 3; c++) {
        const v = samples[from + (colours === 3 ? c : 0)]! / 257
        if (Math.abs(v - data[shown + c]!) * a > NEAR * 65535)
          throw new Error('not the samples shown')
        values[x * 4 + c] = v
      }
      if (alpha) line[x * channels + written] = a
    }
    for (const step of steps) take(step, work, first)
    for (let x = 0; x < width; x++) {
      const to = x * channels
      // a transparent pixel keeps no hidden colour
      const seen = !alpha || line[to + written]
      for (let c = 0; c < written; c++)
        line[to + c] = seen ? Math.round(values[x * 4 + c]! * 257) : 0
    }
    out.row(line)
  })
  return out.end()
}
