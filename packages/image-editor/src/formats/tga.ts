// SPDX-License-Identifier: Apache-2.0
// TGA in and out (docs/spec/image-editor.md, Full image editor → Formats): true colour
// (15/16, 24, 32 bit), grey (8, 16 bit with alpha) and colour-mapped, plain or run-length,
// either row order, in; run-length 32-bit (24-bit without transparency) out.
import type { Pixels } from '../pixels'

const broken = (why: string) => new Error(`broken TGA file: ${why}`)

/** a TGA file's picture as RGBA */
export function decodeTga(bytes: Uint8Array): Pixels {
  if (bytes.length < 18) throw broken('too short')
  const u16 = (at: number) => bytes[at]! | (bytes[at + 1]! << 8)
  const idLength = bytes[0]!
  const mapType = bytes[1]!
  const type = bytes[2]!
  const mapFirst = u16(3)
  const mapLength = u16(5)
  const mapDepth = bytes[7]!
  const width = u16(12)
  const height = u16(14)
  const depth = bytes[16]!
  const descriptor = bytes[17]!
  const kind = type & 7 // 1 colour-mapped, 2 true colour, 3 grey; +8 run-length
  if (kind < 1 || kind > 3 || (type & ~11) !== 0 || mapType > 1) throw broken(`image type ${type}`)
  if (!width || !height) throw broken('no picture')
  if (kind === 1 && (!mapType || depth !== 8)) throw broken('colour map')
  if (kind === 2 && ![15, 16, 24, 32].includes(depth)) throw broken(`${depth}-bit true colour`)
  if (kind === 3 && depth !== 8 && depth !== 16) throw broken(`${depth}-bit grey`)

  // one source pixel (`size` bytes at `at`) as RGBA
  const colour = (at: number, bits: number, out: Uint8ClampedArray, to: number) => {
    if (bits === 8) out.set([bytes[at]!, bytes[at]!, bytes[at]!, 255], to)
    else if (bits === 16 && kind === 3)
      out.set([bytes[at]!, bytes[at]!, bytes[at]!, bytes[at + 1]!], to)
    else if (bits <= 16) {
      const v = u16(at)
      const five = (s: number) => (((v >> s) & 31) * 255 + 15) / 31
      const transparent = bits === 16 && (descriptor & 15) === 1 && !(v & 0x8000)
      out.set([five(10), five(5), five(0), transparent ? 0 : 255], to)
    } else
      out.set([bytes[at + 2]!, bytes[at + 1]!, bytes[at]!, bits === 32 ? bytes[at + 3]! : 255], to)
  }

  let at = 18 + idLength
  let palette: Uint8ClampedArray | undefined
  if (mapType) {
    const size = Math.ceil(mapDepth / 8)
    if (![15, 16, 24, 32].includes(mapDepth)) throw broken(`${mapDepth}-bit colour map`)
    if (at + mapLength * size > bytes.length) throw broken('colour map cut short')
    if (kind === 1) {
      palette = new Uint8ClampedArray(mapLength * 4)
      for (let i = 0; i < mapLength; i++) colour(at + i * size, mapDepth, palette, i * 4)
    }
    at += mapLength * size
  }

  // the pixels in file order (decoded, then placed by the row order)
  const size = Math.ceil(depth / 8)
  const count = width * height
  const flat = new Uint8ClampedArray(count * 4)
  const put = (from: number, i: number) => {
    if (!palette) return colour(from, depth, flat, i * 4)
    const index = bytes[from]! - mapFirst
    if (index < 0 || index >= mapLength) throw broken('colour index out of the map')
    flat.set(palette.subarray(index * 4, index * 4 + 4), i * 4)
  }
  if (type & 8) {
    for (let i = 0; i < count;) {
      if (at >= bytes.length) throw broken('data cut short')
      const head = bytes[at++]!
      const n = Math.min((head & 127) + 1, count - i)
      if (head & 128) {
        if (at + size > bytes.length) throw broken('data cut short')
        for (let k = 0; k < n; k++) put(at, i + k)
        at += size
      } else {
        if (at + n * size > bytes.length) throw broken('data cut short')
        for (let k = 0; k < n; k++) put(at + k * size, i + k)
        at += n * size
      }
      i += n
    }
  } else {
    if (at + count * size > bytes.length) throw broken('data cut short')
    for (let i = 0; i < count; i++) put(at + i * size, i)
  }

  // 32-bit files whose alpha is all zero are old writers' opaque pictures
  if (kind === 2 && depth === 32 && !(descriptor & 15)) {
    let any = false
    for (let i = 3; i < flat.length && !any; i += 4) any = flat[i] !== 0
    if (!any) for (let i = 3; i < flat.length; i += 4) flat[i] = 255
  }

  const topDown = (descriptor & 0x20) !== 0
  const rightToLeft = (descriptor & 0x10) !== 0
  if (topDown && !rightToLeft) return { width, height, data: flat }
  const data = new Uint8ClampedArray(count * 4)
  for (let y = 0; y < height; y++) {
    const row = topDown ? y : height - 1 - y
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4
      const to = (row * width + (rightToLeft ? width - 1 - x : x)) * 4
      data.set(flat.subarray(from, from + 4), to)
    }
  }
  return { width, height, data }
}

/** a run-length TGA, top-down, with the TGA 2.0 footer */
export function encodeTga(p: Pixels): Uint8Array {
  const { width, height, data } = p
  let alpha = false
  for (let i = 3; i < data.length && !alpha; i += 4) alpha = data[i] !== 255
  const size = alpha ? 4 : 3
  // worst case: a packet byte for every pixel
  const out = new Uint8Array(18 + width * height * (size + 1) + 26)
  out.set([
    0,
    0,
    10,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    width & 255,
    width >> 8,
    height & 255,
    height >> 8,
    size * 8,
    (alpha ? 8 : 0) | 0x20,
  ])
  let at = 18
  const same = (a: number, b: number) =>
    data[a] === data[b] &&
    data[a + 1] === data[b + 1] &&
    data[a + 2] === data[b + 2] &&
    (!alpha || data[a + 3] === data[b + 3])
  const pixel = (i: number) => {
    out[at++] = data[i + 2]!
    out[at++] = data[i + 1]!
    out[at++] = data[i]!
    if (alpha) out[at++] = data[i + 3]!
  }
  // packets stay within a row (TGA 2.0)
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width;) {
      let run = 1
      while (x + run < width && run < 128 && same((row + x) * 4, (row + x + run) * 4)) run++
      if (run > 1) {
        out[at++] = 128 | (run - 1)
        pixel((row + x) * 4)
        x += run
        continue
      }
      // raw: up to the next pair of equal pixels
      let n = 1
      while (
        x + n < width &&
        n < 128 &&
        !(x + n + 1 < width && same((row + x + n) * 4, (row + x + n + 1) * 4))
      )
        n++
      out[at++] = n - 1
      for (let k = 0; k < n; k++) pixel((row + x + k) * 4)
      x += n
    }
  }
  // footer: no extension or developer area
  at += 8
  for (const c of 'TRUEVISION-XFILE.') out[at++] = c.charCodeAt(0)
  out[at++] = 0
  return out.slice(0, at)
}
