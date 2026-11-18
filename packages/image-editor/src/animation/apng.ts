// SPDX-License-Identifier: Apache-2.0
// APNG in where the browser has no ImageDecoder (docs/spec/image-editor.md, Animation →
// Formats in): each frame's `fcTL` and its `IDAT` or `fdAT` data become a still PNG of the
// frame's own size, the browser decodes it, and the stills are composed with the file's
// offsets, blend and dispose operations.
import { concat, pngChunk } from '@gladoffice/platform/animated-image'
import type { Pixels } from '../pixels'
import { composeFrames, decodeStill, type Part, type StillDecoder } from './stills'

const be32 = (b: Uint8Array, at: number) => ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0
const be16 = (b: Uint8Array, at: number) => (b[at]! << 8) | b[at + 1]!
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
/** the chunks every frame's still needs besides its image data */
const SHARED = new Set(['PLTE', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT'])

interface Control {
  w: number
  h: number
  x: number
  y: number
  delay: number
  dispose: Part['dispose']
  blend: boolean
  data: Uint8Array[]
}

/** an APNG's frames as whole pictures with their delays (ms) and how many times it plays (0: forever) */
export async function apngFrames(
  bytes: Uint8Array,
  still: StillDecoder = decodeStill,
): Promise<{ width: number; height: number; plays: number; frames: { pixels: Pixels; delay: number }[] }> {
  let ihdr: Uint8Array | null = null
  let plays = 0
  const shared: Uint8Array[] = []
  const controls: Control[] = []
  let current: Control | null = null
  for (let at = 8; at + 8 <= bytes.length;) {
    const n = be32(bytes, at)
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    const data = bytes.subarray(at + 8, at + 8 + n)
    if (type === 'IHDR') ihdr = data
    else if (type === 'acTL') plays = be32(data, 4)
    else if (SHARED.has(type)) shared.push(pngChunk(type, data))
    else if (type === 'fcTL') {
      const den = be16(data, 22) || 100
      current = {
        w: be32(data, 4),
        h: be32(data, 8),
        x: be32(data, 12),
        y: be32(data, 16),
        delay: (be16(data, 20) * 1000) / den,
        dispose: data[24] === 1 ? 'background' : data[24] === 2 ? 'previous' : 'none',
        blend: data[25] === 1,
        data: [],
      }
      controls.push(current)
    } else if (type === 'IDAT') current?.data.push(data)
    // an IDAT with no fcTL before it is a default image outside the animation
    else if (type === 'fdAT') current?.data.push(data.subarray(4))
    else if (type === 'IEND') break
    at += 12 + n
  }
  if (!ihdr) throw new Error('not a PNG')
  const width = be32(ihdr, 0)
  const height = be32(ihdr, 4)
  const parts: Part[] = []
  for (const [i, c] of controls.entries()) {
    if (!c.data.length) continue
    const header = new Uint8Array(ihdr)
    header.set([(c.w >>> 24) & 255, (c.w >>> 16) & 255, (c.w >>> 8) & 255, c.w & 255], 0)
    header.set([(c.h >>> 24) & 255, (c.h >>> 16) & 255, (c.h >>> 8) & 255, c.h & 255], 4)
    const png = concat([SIGNATURE, pngChunk('IHDR', header), ...shared, ...c.data.map((d) => pngChunk('IDAT', d)), pngChunk('IEND', [])])
    parts.push({
      pixels: await still(png, 'image/png'),
      x: c.x,
      y: c.y,
      delay: c.delay,
      blend: c.blend,
      // the first frame's "previous" is the empty canvas
      dispose: i === 0 && c.dispose === 'previous' ? 'background' : c.dispose,
    })
  }
  return { width, height, plays, frames: composeFrames(parts, width, height) }
}
