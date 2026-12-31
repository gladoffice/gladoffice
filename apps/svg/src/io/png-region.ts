// SPDX-License-Identifier: Apache-2.0
// Parts of a texture atlas as pictures of their own, without a canvas, so the command line cuts
// them as the editor does (docs/spec/svg-bones.md, DragonBones import).
import { concat, encodePng, PNG_SIGNATURE } from '@gladoffice/platform/png'
import { inflateWithin } from '@gladoffice/platform/unzip-capped'

export interface Pixels {
  width: number
  height: number
  rgba: Uint8Array
}
export interface Region {
  x: number
  y: number
  width: number
  height: number
}

/** the largest atlas read: 8192 × 8192 */
const MAX_PIXELS = 2 ** 26

function paeth(left: number, up: number, corner: number): number {
  const guess = left + up - corner
  const [dl, du, dc] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)]
  return dl <= du && dl <= dc ? left : du <= dc ? up : corner
}

/** An 8-bit RGB or RGBA PNG without interlacing, what texture packers write; null for another. */
export function readPng(bytes: Uint8Array): Pixels | null {
  if (!PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 33) return null
  const [width, height] = [view.getUint32(16), view.getUint32(20)]
  const [depth, type, , , interlace] = bytes.subarray(24, 29)
  if (depth !== 8 || (type !== 2 && type !== 6) || interlace !== 0) return null
  if (width * height > MAX_PIXELS) return null
  const parts: Uint8Array[] = []
  for (let at = 8; at + 12 <= bytes.length; at += 12 + view.getUint32(at)) {
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    if (name === 'IDAT') parts.push(bytes.subarray(at + 8, at + 8 + view.getUint32(at)))
  }
  const size = type === 6 ? 4 : 3
  const line = width * size + 1
  const data = concat(parts)
  // without zlib's two bytes in front and its checksum behind
  const raw = inflateWithin(data.subarray(2, data.length - 4), line * height, 'PNG')
  const rgba = new Uint8Array(width * height * 4).fill(255)
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * line]
    for (let i = 1; i < line; i += 1) {
      const at = y * line + i
      const left = i > size ? raw[at - size]! : 0
      const up = y > 0 ? raw[at - line]! : 0
      const corner = i > size && y > 0 ? raw[at - line - size]! : 0
      if (filter === 1) raw[at]! += left
      else if (filter === 2) raw[at]! += up
      else if (filter === 3) raw[at]! += (left + up) >> 1
      else if (filter === 4) raw[at]! += paeth(left, up, corner)
      const channel = (i - 1) % size
      rgba[(y * width + (i - 1 - channel) / size) * 4 + channel] = raw[at]!
    }
  }
  return { width, height, rgba }
}

/** One part of a picture as a PNG; null where it does not lie inside. */
export function cutPng({ width, height, rgba }: Pixels, part: Region): Uint8Array | null {
  const { x, y, width: w, height: h } = part
  if (![x, y, w, h].every(Number.isInteger)) return null
  if (x < 0 || y < 0 || w < 1 || h < 1 || x + w > width || y + h > height) return null
  const out = new Uint8Array(w * h * 4)
  for (let row = 0; row < h; row += 1) {
    const from = ((y + row) * width + x) * 4
    out.set(rgba.subarray(from, from + w * 4), row * w * 4)
  }
  return encodePng(w, h, out)
}
