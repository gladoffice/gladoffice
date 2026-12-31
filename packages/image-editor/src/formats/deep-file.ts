// SPDX-License-Identifier: Apache-2.0
// A PNG or TIFF of 16 bits a channel from the opened file's samples (docs/spec/image-editor.md,
// 16 bits a channel): in the formats worker, and on the command line.
import { readPng16, writePng16 } from '@gladoffice/platform/png16'
import { DEEP_MAPS } from '../adjust/maps'
import type { Values } from '../adjust/registry'
import type { Pixels } from '../pixels'
import type { TiffCompression } from './save-options'
import { readTiff16, writeTiff16 } from './tiff'

/** an adjustment layer: one of `DEEP_MAPS`, and its mask as a weight a pixel */
export interface DeepStep {
  id: string
  values: Values
  opacity: number
  weights?: Uint8Array<ArrayBuffer> | undefined
}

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

type Row = { width: number; height: number; data: Float64Array }
/** RGBA of 0–255, unrounded */
const rowOf = (width: number): Row => ({ width, height: 1, data: new Float64Array(width * 4) })
/** every grey of 16 bits */
const greys = (): Row => {
  const row = rowOf(65536)
  return { ...row, data: row.data.map((_, i) => (i >> 2) / 257) }
}

/** changes a row whose first pixel is the picture's `at`th */
type Run = (row: Row, at: number) => void

function runOf({ id, values, opacity, weights }: DeepStep, width: number): Run {
  const map = DEEP_MAPS.get(id)!
  const tones = map.tones?.(values)
  const to = rowOf(width)
  return (row, at) => {
    const from = row.data
    const out = to.data
    if (!tones) map.apply!(values, row, to)
    else
      for (let i = 0; i < from.length; i++)
        if (i % 4 < 3) {
          let v = from[i]!
          for (const tone of tones) v = Math.min(255, Math.max(0, tone[i % 4]!(v)))
          out[i] = v
        }
    for (let i = 0, p = at; i < from.length; i += 4, p++) {
      const w = weights ? (opacity * weights[p]!) / 255 : opacity
      for (let c = i; c < i + 3; c++)
        from[c] = w === 1 ? out[c]! : from[c]! + (out[c]! - from[c]!) * w
    }
  }
}

/** whether a step makes a colour of a grey */
const tints = (steps: readonly DeepStep[]): boolean =>
  steps.some((step) => {
    const row = greys()
    runOf({ ...step, weights: undefined }, row.width)(row, 0)
    const at = (i: number) => Math.round(row.data[i]! * 257)
    for (let i = 0; i < row.data.length; i += 4)
      if (at(i) !== at(i + 1) || at(i) !== at(i + 2)) return true
    return false
  })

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
  // the first ones without a mask that take each channel by itself: a table, as what they get are
  // still the file's samples. A later one gets numbers between them, which a table would round away
  const mixes = steps.findIndex(({ id, weights }) => weights || !DEEP_MAPS.get(id)!.tones)
  const first = mixes < 0 ? steps.length : mixes
  const table = greys()
  for (const step of steps.slice(0, first)) runOf(step, table.width)(table, 0)
  const rest = steps.slice(first).map((step) => runOf(step, width))
  const line = new Uint16Array(width * channels)
  const row = rowOf(width)
  rows.each((samples, y) => {
    const start = y * width
    for (let x = 0; x < width; x++) {
      const from = x * rows.channels
      const shown = (start + x) * 4
      const a = alpha ? samples[from + colours]! : 65535
      for (let c = 0; c < 3; c++) {
        const v = samples[from + (colours === 3 ? c : 0)]!
        if (Math.abs(v / 257 - data[shown + c]!) * a > NEAR * 65535)
          throw new Error('not the samples shown')
        row.data[x * 4 + c] = table.data[v * 4 + c]!
      }
      if (alpha) line[x * channels + written] = a
    }
    for (const run of rest) run(row, start)
    for (let x = 0; x < width; x++) {
      const to = x * channels
      // a transparent pixel keeps no hidden colour
      const seen = !alpha || line[to + written]
      for (let c = 0; c < written; c++)
        line[to + c] = seen ? Math.round(row.data[x * 4 + c]! * 257) : 0
    }
    out.row(line)
  })
  return out.end()
}
