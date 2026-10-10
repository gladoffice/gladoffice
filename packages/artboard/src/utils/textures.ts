// SPDX-License-Identifier: Apache-2.0
import { zlibSync } from 'fflate'
import type { BackgroundImage } from '../types'

/**
 * Built-in textures for picture fills (docs/spec/editors.md, Picture and texture fill):
 * small seamless tiles drawn here from seeded noise and encoded as PNG data URLs, so no
 * asset ships and nothing is fetched.
 */

export const TEXTURES = [
  'canvas',
  'denim',
  'paper',
  'sand',
  'marble',
  'granite',
  'cork',
  'wood',
] as const
export type TextureId = (typeof TEXTURES)[number]

/** a tile's edge, px */
const SIZE = 128

// ── PNG (8-bit RGB, no filtering)

const CRC = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const b of bytes) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

/** RGB pixels (row by row) as PNG bytes */
export function encodePng(width: number, height: number, rgb: Uint8Array): Uint8Array {
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header.set([8, 2, 0, 0, 0], 8)
  const raw = new Uint8Array(height * (width * 3 + 1))
  for (let y = 0; y < height; y++)
    raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1)
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', zlibSync(raw, { level: 9 })),
    chunk('IEND', new Uint8Array()),
  ]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

// ── seeded, seamless noise

/** a repeatable random value in 0..1 for a lattice point */
function hash(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

/** smooth value noise that repeats every SIZE px (`cells` lattice cells across) */
function noise(x: number, y: number, cells: number, seed: number): number {
  const fx = (x / SIZE) * cells
  const fy = (y / SIZE) * cells
  const x0 = Math.floor(fx)
  const y0 = Math.floor(fy)
  const tx = fx - x0
  const ty = fy - y0
  const sx = tx * tx * (3 - 2 * tx)
  const sy = ty * ty * (3 - 2 * ty)
  const at = (i: number, j: number) =>
    hash(((i % cells) + cells) % cells, ((j % cells) + cells) % cells, seed)
  const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx
  const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx
  return a + (b - a) * sy
}

/** layered noise, 0..1 */
function fractal(x: number, y: number, seed: number, from = 4, octaves = 4): number {
  let sum = 0
  let weight = 0
  for (let o = 0; o < octaves; o++) {
    const w = 1 / 2 ** o
    sum += noise(x, y, from * 2 ** o, seed + o) * w
    weight += w
  }
  return sum / weight
}

type Rgb = [number, number, number]
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
]
const shade = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k]
const TAU = Math.PI * 2

/** each texture's colour at a pixel */
const DRAW: Record<TextureId, (x: number, y: number) => Rgb> = {
  canvas: (x, y) => {
    const weave = (Math.sin((x / SIZE) * TAU * 32) + Math.sin((y / SIZE) * TAU * 32)) / 4
    return shade([217, 203, 176], 0.92 + weave * 0.08 + (fractal(x, y, 1, 16, 2) - 0.5) * 0.12)
  },
  denim: (x, y) => {
    const twill = Math.sin(((x + y) / SIZE) * TAU * 24) * 0.5 + 0.5
    const grain = fractal(x, y, 2, 32, 2)
    return mix([45, 70, 110], [92, 120, 160], twill * 0.45 + grain * 0.35)
  },
  paper: (x, y) => shade([243, 238, 226], 0.94 + fractal(x, y, 3, 16, 3) * 0.08),
  sand: (x, y) =>
    shade([216, 192, 138], 0.82 + fractal(x, y, 4, 32, 2) * 0.16 + hash(x, y, 9) * 0.08),
  marble: (x, y) => {
    const turbulence = fractal(x, y, 5, 4, 4) * 6
    const vein = Math.abs(Math.sin(((x + y) / SIZE) * TAU + turbulence))
    return mix([150, 148, 146], [238, 236, 232], Math.min(1, vein ** 0.35))
  },
  granite: (x, y) => {
    const speck = hash(x, y, 11)
    const base = mix([110, 110, 112], [176, 174, 172], fractal(x, y, 6, 16, 2))
    return speck > 0.93 ? shade(base, 0.45) : speck < 0.05 ? mix(base, [235, 232, 228], 0.7) : base
  },
  cork: (x, y) => {
    const blot = fractal(x, y, 7, 16, 3)
    const pit = hash(x, y, 13) > 0.96 ? 0.7 : 1
    return shade(mix([150, 104, 60], [205, 160, 108], blot), pit)
  },
  wood: (x, y) => {
    // grain runs across the tile; rings bend with the noise
    const rings = Math.sin((y / SIZE) * TAU * 6 + fractal(x, y, 8, 2, 3) * 8) * 0.5 + 0.5
    const fibre = fractal(x, y, 10, 32, 2)
    return mix([135, 86, 45], [190, 136, 82], rings * 0.7 + fibre * 0.3)
  },
}

/** a texture's tile as PNG bytes */
export function texturePng(id: TextureId): Uint8Array {
  const rgb = new Uint8Array(SIZE * SIZE * 3)
  const draw = DRAW[id]
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const c = draw(x, y)
      const i = (y * SIZE + x) * 3
      rgb[i] = Math.max(0, Math.min(255, Math.round(c[0])))
      rgb[i + 1] = Math.max(0, Math.min(255, Math.round(c[1])))
      rgb[i + 2] = Math.max(0, Math.min(255, Math.round(c[2])))
    }
  return encodePng(SIZE, SIZE, rgb)
}

const cache = new Map<TextureId, string>()

/** a texture as a tiled picture fill, its tile `scale` times its own size */
export function textureFill(id: TextureId, scale = 1): BackgroundImage {
  let src = cache.get(id)
  if (!src) {
    let bin = ''
    for (const b of texturePng(id)) bin += String.fromCharCode(b)
    src = `data:image/png;base64,${btoa(bin)}`
    cache.set(id, src)
  }
  const edge = Math.round(SIZE * scale)
  return { src, mode: 'tile', tile: { width: edge, height: edge } }
}
