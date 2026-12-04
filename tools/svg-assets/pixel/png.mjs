// SPDX-License-Identifier: Apache-2.0
// A small PNG and APNG writer for the pixel tools (README.md in this folder): RGBA, 8 bits,
// filter 0 on every row, zlib level 9 and no time or text chunk, so the same pixels always
// give the same bytes. Zero dependencies on purpose (the tools travel alone in the drawers'
// packages), so it has its own CRC-32 rather than packages/viewer-paged's encodePng.

import { deflateSync } from 'node:zlib'

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'latin1')
  data.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
  return out
}
const u32 = (...values) => {
  const out = Buffer.alloc(values.length * 4)
  values.forEach((v, i) => out.writeUInt32BE(v, i * 4))
  return out
}

/** RGBA rows (`width` × 4 bytes each) deflated with filter 0 on every row. */
function deflateRgba(rgba, width, height) {
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++)
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  return deflateSync(raw, { level: 9 })
}

const header = (width, height) => {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return chunk('IHDR', ihdr)
}

/** An RGBA PNG of `rgba` (`width` × `height` × 4 bytes, row by row). */
export function encodePng(rgba, width, height) {
  return Buffer.concat([
    SIGNATURE,
    header(width, height),
    chunk('IDAT', deflateRgba(rgba, width, height)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/**
 * An RGBA APNG that loops `plays` times (0: forever). `frames` are `{ rgba, delay: [num, den] }`
 * (seconds as a fraction), each covering the whole picture and replacing the one before
 * (`dispose_op` 0, `blend_op` 0); the first is also the default image.
 * @param {{ rgba: Buffer, delay: [number, number] }[]} frames
 */
export function encodeApng(frames, width, height, plays = 0) {
  let sequence = 0
  const parts = [SIGNATURE, header(width, height), chunk('acTL', u32(frames.length, plays))]
  frames.forEach(({ rgba, delay: [num, den] }, i) => {
    const fctl = Buffer.alloc(26)
    u32(sequence++, width, height, 0, 0).copy(fctl)
    fctl.writeUInt16BE(num, 20)
    fctl.writeUInt16BE(den, 22)
    parts.push(chunk('fcTL', fctl))
    const data = deflateRgba(rgba, width, height)
    parts.push(i ? chunk('fdAT', Buffer.concat([u32(sequence++), data])) : chunk('IDAT', data))
  })
  parts.push(chunk('IEND', Buffer.alloc(0)))
  return Buffer.concat(parts)
}
