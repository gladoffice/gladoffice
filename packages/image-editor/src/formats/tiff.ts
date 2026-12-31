// SPDX-License-Identifier: Apache-2.0
// TIFF in and out with UTIF.js (utif2, MIT), loaded the first time a TIFF opens or saves
// (docs/spec/image-editor.md, Formats). UTIF.js writes uncompressed pictures only: LZW and
// Deflate strips are ours (Save options), with UTIF.js writing the directory.
import { zlibSync } from 'fflate'
import type { Rows16, Writer16 } from '@gladoffice/platform/png16'
import UTIF from 'utif2'
import type { Pixels } from '../pixels'
import { tiffWithinLimits } from './ifd'
import { tiffLayout16 } from './losses'
import { lzw } from './lzw'
import { orient } from './orient'
import type { TiffCompression } from './save-options'

/** the largest page of a TIFF, its samples unpacked (16-bit ones low byte first) */
function largestPage(bytes: Uint8Array) {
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
  return page
}

/** the largest page of a TIFF as RGBA, turned as its Orientation tag says */
export function decodeTiff(bytes: Uint8Array): Pixels {
  const page = largestPage(bytes)
  const photo = (page.t262 as number[] | undefined)?.[0]
  const alpha = (page.t338 as number[] | undefined)?.[0]
  const bits = (page.t258 as number[] | undefined)?.[0]
  const rgba = photo === 5 ? cmykToRgba(page) : UTIF.toRGBA8(page)
  const pixels = {
    width: page.width,
    height: page.height,
    data: new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, page.width * page.height * 4),
  }
  const { data } = pixels
  // UTIF.js assumes a single grey sample and returns associated RGB still premultiplied.
  if ((photo === 0 || photo === 1) && (alpha === 1 || alpha === 2) && (bits === 8 || bits === 16)) {
    const bytes = bits / 8
    const stride = bytes * (page.t277 as number[])[0]!
    for (let i = 0, at = bytes - 1; i < data.length; i += 4, at += stride) {
      const grey = page.data[at]!
      data[i] = data[i + 1] = data[i + 2] = photo === 0 ? 255 - grey : grey
      data[i + 3] = page.data[at + bytes]!
    }
  }
  if (alpha === 1 && (photo === 0 || photo === 1 || photo === 2)) {
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3]!
      if (a && a < 255) for (let c = i; c < i + 3; c++) data[c] = (data[c]! * 255) / a
    }
  }
  // UTIF.js leaves the Orientation tag (274) to us
  return orient(pixels, Number((page.t274 as number[] | undefined)?.[0] ?? 1))
}

/**
 * a CMYK page (Photometric 5, 8 bits a sample) as RGBA, by the simple formula UTIF.js uses
 * without a colour library: UTIF.js reads `window` there, which a worker and Node lack
 */
function cmykToRgba(page: {
  width: number
  height: number
  data: Uint8Array
  [tag: string]: unknown
}): Uint8Array {
  const samples = Number((page.t277 as number[] | undefined)?.[0] ?? 4)
  if (Number((page.t258 as number[] | undefined)?.[0] ?? 8) !== 8 || samples < 4)
    throw new Error('not a readable CMYK TIFF: only 8 bits a sample')
  const area = page.width * page.height
  const out = new Uint8Array(area * 4)
  const data = page.data
  for (let i = 0; i < area; i++) {
    const s = i * samples
    const k = (255 - data[s + 3]!) / 255
    out[i * 4] = Math.floor((255 - data[s]!) * k + 0.5)
    out[i * 4 + 1] = Math.floor((255 - data[s + 1]!) * k + 0.5)
    out[i * 4 + 2] = Math.floor((255 - data[s + 2]!) * k + 0.5)
    out[i * 4 + 3] = samples > 4 ? data[s + 4]! : 255
  }
  return out
}

/** a TIFF's rows of 16-bit samples; none for another layout (`tiffLayout16`) */
export function readTiff16(bytes: Uint8Array): Rows16 | undefined {
  const layout = tiffLayout16(bytes)
  if (!layout) return undefined
  const { channels, inverted, premultiplied } = layout
  const { width, height, data } = largestPage(bytes)
  const each: Rows16['each'] = (row) => {
    const size = width * channels
    const samples = new Uint16Array(size)
    for (let y = 0; y < height; y++) {
      for (let i = 0, at = y * size * 2; i < size; i++, at += 2)
        samples[i] = data[at]! | (data[at + 1]! << 8)
      if (inverted) for (let i = 0; i < size; i += channels) samples[i] = 65535 - samples[i]!
      if (premultiplied)
        for (let i = 0; i < size; i += channels) {
          const a = samples[i + channels - 1]!
          for (let c = i; a && c < i + channels - 1; c++)
            samples[c] = Math.min(65535, Math.round((samples[c]! * 65535) / a))
        }
      row(samples, y)
    }
  }
  return { width, height, channels, each }
}

/** writes a TIFF of 16 bits a channel */
export function writeTiff16(
  width: number,
  height: number,
  channels: Rows16['channels'],
  compression: TiffCompression = 'none',
): Writer16 {
  const size = width * channels
  const rows = stripRows(size * 2, height)
  const strips: Uint8Array[] = []
  let strip = new Uint8Array(size * 2 * rows)
  let at = 0
  const flush = () => {
    if (at) strips.push(packed(strip.subarray(0, at), compression))
    // an unpacked strip is kept as it is
    strip = new Uint8Array(strip.length)
    at = 0
  }
  return {
    row(samples) {
      for (let i = 0; i < size; i++) {
        // Predictor 2, as in encodeTiff
        const less = compression === 'none' || i < channels ? 0 : samples[i - channels]!
        const v = samples[i]! - less
        // high byte first, as UTIF.js writes the directory
        strip[at++] = v >> 8
        strip[at++] = v
      }
      if (at === strip.length) flush()
    },
    end() {
      flush()
      return tiffFile(strips, { width, height, rows, channels, bits: 16, compression })
    },
  }
}

/** rows in strips of about 128 KB before compression, and never more strips than UTIF.js has room for */
const stripRows = (row: number, height: number) =>
  Math.min(height, Math.max(1, Math.floor((128 * 1024) / row), Math.ceil(height / 2000)))

const packed = (strip: Uint8Array, compression: TiffCompression) =>
  compression === 'none'
    ? strip
    : compression === 'lzw'
      ? lzw(strip)
      : zlibSync(strip, { level: 9 })

/** an RGBA TIFF, uncompressed or with LZW or Deflate strips and the horizontal predictor */
export function encodeTiff(p: Pixels, compression: TiffCompression = 'none'): Uint8Array {
  const rgba = new Uint8Array(p.data.buffer, p.data.byteOffset, p.data.length)
  // ExtraSamples 2: the alpha is unassociated (UTIF.js says 1, premultiplied, which it is not)
  if (compression === 'none')
    return new Uint8Array(UTIF.encodeImage(rgba, p.width, p.height, { t338: [2] } as never))
  const row = p.width * 4
  const rows = stripRows(row, p.height)
  const strips: Uint8Array[] = []
  for (let y = 0; y < p.height; y += rows) {
    const strip = rgba.slice(y * row, Math.min(p.height, y + rows) * row)
    // Predictor 2: each sample less the same sample of the pixel to its left, right to left
    for (let start = 0; start < strip.length; start += row)
      for (let i = start + row - 1; i >= start + 4; i--)
        strip[i] = (strip[i]! - strip[i - 4]!) & 0xff
    strips.push(packed(strip, compression))
  }
  return tiffFile(strips, {
    width: p.width,
    height: p.height,
    rows,
    channels: 4,
    bits: 8,
    compression,
  })
}

/** the file of these strips, each of `rows` rows: grey or RGB, with straight alpha at 2 or 4 channels */
function tiffFile(
  strips: Uint8Array[],
  {
    width,
    height,
    rows,
    channels,
    bits,
    compression,
  }: {
    width: number
    height: number
    rows: number
    channels: number
    bits: number
    compression: TiffCompression
  },
): Uint8Array {
  // the same tags as UTIF.encodeImage, with the strips' compression, predictor and places
  // UTIF.js's IFD type also names the decoded picture's fields, which a directory to write has not
  const ifd = (offsets: number[]): Parameters<typeof UTIF.encode>[0][number] =>
    ({
      t256: [width],
      t257: [height],
      t258: Array.from({ length: channels }, () => bits),
      t259: [{ none: 1, lzw: 5, deflate: 8 }[compression]],
      t262: [channels > 2 ? 2 : 1],
      t273: offsets,
      t277: [channels],
      t278: [rows],
      t279: strips.map((s) => s.length),
      t282: [[72, 1]],
      t283: [[72, 1]],
      t284: [1],
      t286: [[0, 1]],
      t287: [[0, 1]],
      t296: [1],
      ...(compression === 'none' ? {} : { t317: [2] }),
      ...(channels % 2 ? {} : { t338: [2] }),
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
