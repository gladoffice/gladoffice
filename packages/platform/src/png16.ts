// SPDX-License-Identifier: Apache-2.0
/**
 * A PNG of 16 bits a channel read and written row by row on fflate, as every browser's decoder
 * and canvas gives and takes 8 (docs/spec/image-editor.md, 16 bits a channel). A picture of
 * 144 MB of samples is never held whole: one row at a time, and the compressed file.
 */
import { Unzlib, Zlib } from 'fflate'
import { concat, PNG_SIGNATURE, pngChunk, pngHeader } from './png'

/** a picture as rows of 16-bit samples: grey, grey and alpha, RGB, or RGBA (straight alpha) */
export interface Rows16 {
  width: number
  height: number
  channels: 1 | 2 | 3 | 4
  /** every row from the top; `samples` is used again for the next one. Throws on a damaged file */
  each(row: (samples: Uint16Array, y: number) => void): void
}

/** takes rows from the top and gives the file */
export interface Writer16 {
  row(samples: Uint16Array): void
  end(): Uint8Array
}

const CHANNELS: Partial<Record<number, Rows16['channels']>> = { 0: 1, 2: 3, 4: 2, 6: 4 }
const COLOUR_TYPE = { 1: 0, 2: 4, 3: 2, 4: 6 } as const

/** the predictor of filter 4 */
function paeth(a: number, b: number, c: number): number {
  const pa = Math.abs(b - c)
  const pb = Math.abs(a - c)
  const pc = Math.abs(a + b - 2 * c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

/** `line` with `filter` taken off, in place; `up` is the row above, `step` the bytes of a pixel */
function unfilter(filter: number, line: Uint8Array, up: Uint8Array, step: number): void {
  if (filter > 4) throw new Error('not a PNG filter')
  if (filter === 0) return
  for (let i = 0; i < line.length; i++) {
    const a = i < step ? 0 : line[i - step]!
    const b = up[i]!
    line[i]! +=
      filter === 1
        ? a
        : filter === 2
          ? b
          : filter === 3
            ? (a + b) >> 1
            : paeth(a, b, i < step ? 0 : up[i - step]!)
  }
}

/** the PNG's rows; none for another depth, an interlaced PNG or one with a transparent colour */
export function readPng16(png: Uint8Array): Rows16 | undefined {
  if (png.length < 33 || PNG_SIGNATURE.some((b, i) => png[i] !== b)) return undefined
  const channels = CHANNELS[png[25]!]
  if (png[24] !== 16 || png[28] || !channels) return undefined
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const [width, height] = [view.getUint32(16), view.getUint32(20)]
  const data: Uint8Array[] = []
  for (let at = 8; at + 12 <= png.length; at += 12 + view.getUint32(at)) {
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8))
    if (type === 'tRNS') return undefined
    if (type === 'IDAT') data.push(png.subarray(at + 8, at + 8 + view.getUint32(at)))
  }
  const each: Rows16['each'] = (row) => {
    const step = channels * 2
    let line = new Uint8Array(width * step)
    let up = new Uint8Array(width * step)
    const samples = new Uint16Array(width * channels)
    let filter = -1
    let filled = 0
    let y = 0
    const unzip = new Unzlib((bytes) => {
      for (let i = 0; i < bytes.length && y < height;) {
        if (filter < 0) {
          filter = bytes[i++]!
          continue
        }
        const part = bytes.subarray(i, i + line.length - filled)
        line.set(part, filled)
        filled += part.length
        i += part.length
        if (filled < line.length) return
        unfilter(filter, line, up, step)
        for (let k = 0; k < samples.length; k++) samples[k] = (line[k * 2]! << 8) | line[k * 2 + 1]!
        row(samples, y++)
        ;[line, up] = [up, line]
        filter = -1
        filled = 0
      }
    })
    // pieces, so that one push never unpacks a whole picture
    for (const part of data)
      for (let at = 0; at < part.length && y < height; at += 0x10000)
        unzip.push(part.subarray(at, at + 0x10000))
    // fflate holds the last bytes back until it is told that none follow
    if (y < height) unzip.push(new Uint8Array(), true)
    if (y < height) throw new Error('the PNG is cut short')
  }
  return { width, height, channels, each }
}

/** writes a PNG of 16 bits a channel; every row takes filter 4 (Paeth), the best single one for photos */
export function writePng16(width: number, height: number, channels: Rows16['channels']): Writer16 {
  const packed: Uint8Array[] = []
  const zip = new Zlib({ level: 6 }, (bytes) => packed.push(bytes))
  const step = channels * 2
  let up = new Uint8Array(width * step)
  let line = new Uint8Array(width * step)
  return {
    row(samples) {
      const out = new Uint8Array(1 + line.length)
      out[0] = 4
      for (let i = 0; i < line.length; i++) {
        const sample = samples[i >> 1]!
        const v = i & 1 ? sample & 255 : sample >> 8
        line[i] = v
        out[i + 1] = i < step ? v - up[i]! : v - paeth(line[i - step]!, up[i]!, up[i - step]!)
      }
      zip.push(out)
      ;[line, up] = [up, line]
    },
    end() {
      zip.push(new Uint8Array(), true)
      return concat([
        PNG_SIGNATURE,
        pngChunk('IHDR', pngHeader(width, height, 16, COLOUR_TYPE[channels])),
        pngChunk('IDAT', concat(packed)),
        pngChunk('IEND', []),
      ])
    },
  }
}
