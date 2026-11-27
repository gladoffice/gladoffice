// SPDX-License-Identifier: Apache-2.0
// Test helper: the test pictures. The icon, logo and scan are drawn in code (scenes.ts);
// the real pictures (packages/trace-wasm/README.md, Tests) are read from TRACE_FIXTURES, a
// folder outside git, as 8-bit non-interlaced PNGs (grey, grey+alpha, RGB, RGBA).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import type { Rgba } from '../src/types'
import { syntheticIcon, syntheticLogo, syntheticScan } from './scenes'

export const FIXTURES = ['logo', 'icon', 'cartoon', 'photo', 'scan'] as const
export type Fixture = (typeof FIXTURES)[number]
export type Scene = 'logo' | 'icon' | 'scan'

const drawn = new Map<Scene, Rgba>()
const DRAW = { logo: syntheticLogo, icon: syntheticIcon, scan: syntheticScan }

/** a picture drawn in code, always there (drawn once, shared: do not change it) */
export function scene(name: Scene): Rgba {
  let picture = drawn.get(name)
  if (!picture) drawn.set(name, (picture = DRAW[name]()))
  return picture
}

/** the folder of real pictures, or undefined (then their tests skip) */
export const REAL = process.env.TRACE_FIXTURES

/** a real picture from TRACE_FIXTURES; only call it in a test that skips without REAL */
export function fixture(name: Fixture): Rgba {
  const file = join(REAL ?? '', `${name}.png`)
  if (!REAL || !existsSync(file)) throw new Error(`${file} is missing (TRACE_FIXTURES)`)
  return decodePng(readFileSync(file))
}

export function decodePng(bytes: Uint8Array): Rgba {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let pos = 8
  let width = 0
  let height = 0
  let colorType = 0
  const idat: Uint8Array[] = []
  while (pos < bytes.length) {
    const length = view.getUint32(pos)
    const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8))
    const body = bytes.subarray(pos + 8, pos + 8 + length)
    if (type === 'IHDR') {
      width = view.getUint32(pos + 8)
      height = view.getUint32(pos + 12)
      if (body[8] !== 8 || body[12] !== 0) throw new Error('only 8-bit non-interlaced PNGs')
      colorType = body[9]!
    } else if (type === 'IDAT') idat.push(body)
    else if (type === 'IEND') break
    pos += 12 + length
  }
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[colorType]
  if (!channels) throw new Error(`unsupported PNG colour type ${colorType}`)
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const pixels = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    const out = pixels.subarray(y * stride, (y + 1) * stride)
    const prev = y > 0 ? pixels.subarray((y - 1) * stride, y * stride) : new Uint8Array(stride)
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? out[i - channels]! : 0
      const b = prev[i]!
      const c = i >= channels ? prev[i - channels]! : 0
      let v = line[i]!
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      out[i] = v & 255
    }
  }
  const data = new Uint8ClampedArray(width * height * 4)
  for (let p = 0; p < width * height; p++) {
    const s = p * channels
    const grey = channels < 3
    data[p * 4] = pixels[s]!
    data[p * 4 + 1] = grey ? pixels[s]! : pixels[s + 1]!
    data[p * 4 + 2] = grey ? pixels[s]! : pixels[s + 2]!
    data[p * 4 + 3] = channels === 2 ? pixels[s + 1]! : channels === 4 ? pixels[s + 3]! : 255
  }
  return { width, height, data }
}
