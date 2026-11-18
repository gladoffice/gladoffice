// SPDX-License-Identifier: Apache-2.0
// Animated WebP in where the browser has no ImageDecoder (docs/spec/image-editor.md,
// Animation → Formats in): each `ANMF` frame's image chunks become a still WebP, the browser
// decodes it, and the stills are composed with the file's offsets, blend and dispose
// operations.
import { riffChunk, riffWebp } from '@gladoffice/platform/animated-image'
import type { Pixels } from '../pixels'
import { composeFrames, decodeStill, type Part, type StillDecoder } from './stills'

const le24 = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16)
const le32 = (b: Uint8Array, at: number) => (le24(b, at) | (b[at + 3]! << 24)) >>> 0
const ascii = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4))

/** an animated WebP's frames as whole pictures with their delays (ms) and how many times it plays (0: forever) */
export async function webpFrames(
  bytes: Uint8Array,
  still: StillDecoder = decodeStill,
): Promise<{ width: number; height: number; plays: number; frames: { pixels: Pixels; delay: number }[] }> {
  let width = 0
  let height = 0
  let plays = 0
  const parts: Part[] = []
  for (let at = 12; at + 8 <= bytes.length;) {
    const type = ascii(bytes, at)
    const n = le32(bytes, at + 4)
    const data = bytes.subarray(at + 8, at + 8 + n)
    if (type === 'VP8X') {
      width = le24(data, 4) + 1
      height = le24(data, 7) + 1
    } else if (type === 'ANIM') plays = data[4]! | (data[5]! << 8)
    else if (type === 'ANMF') {
      const w = le24(data, 6) + 1
      const h = le24(data, 9) + 1
      const image = data.subarray(16)
      const alpha = ascii(image, 0) === 'ALPH'
      const webp = riffWebp([
        riffChunk('VP8X', [alpha ? 0x10 : 0, 0, 0, 0, (w - 1) & 255, ((w - 1) >> 8) & 255, (w - 1) >> 16, (h - 1) & 255, ((h - 1) >> 8) & 255, (h - 1) >> 16]),
        image,
      ])
      parts.push({
        pixels: await still(webp, 'image/webp'),
        x: le24(data, 0) * 2,
        y: le24(data, 3) * 2,
        delay: le24(data, 12),
        blend: !(data[15]! & 0x02),
        dispose: data[15]! & 0x01 ? 'background' : 'none',
      })
    }
    at += 8 + n + (n % 2)
  }
  return { width, height, plays, frames: composeFrames(parts, width, height) }
}
