// SPDX-License-Identifier: Apache-2.0
// The approach (fields on a torus, combined into materials) is from uilianks/loom (MIT); see NOTICE.
/**
 * Procedural textures (docs/spec/editors.md, Shades and procedural textures): seamless
 * tiles made from periodic fields, deterministic from their settings, encoded as small
 * 4-bit indexed PNGs. Pure code with no DOM: the editor loads it as its own chunk
 * (`textures/index.ts`), Node and workers import it directly.
 */
import { zlibSync } from 'fflate'
import type { BackgroundImage, TextureKind, TextureSpec } from '../types'
import { toBase64 } from '@gladoffice/platform/base64'
import { parseColor } from '../utils/color'

/** a tile's edge, px */
export const TILE = 256
/** mark strengths are quantised to this many levels */
export const LEVELS = 16

// ── seeded hashing and periodic fields (u, v in 0..1 on a torus)

/** a repeatable value in 0..1 for integer coordinates */
function hash(x: number, y: number, seed: number): number {
  let h =
    Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

const wrap = (i: number, n: number) => ((i % n) + n) % n
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t)
const smooth = (a: number, b: number, t: number) => {
  const x = clamp01((t - a) / (b - a))
  return x * x * (3 - 2 * x)
}

/** value noise repeating once across the tile: `px` × `py` lattice cells */
function noise(u: number, v: number, px: number, py: number, seed: number): number {
  const fx = u * px
  const fy = v * py
  const x0 = Math.floor(fx)
  const y0 = Math.floor(fy)
  const sx = fade(fx - x0)
  const sy = fade(fy - y0)
  const x1 = wrap(x0 + 1, px)
  const y1 = wrap(y0 + 1, py)
  const xa = wrap(x0, px)
  const ya = wrap(y0, py)
  const a = hash(xa, ya, seed)
  const b = hash(x1, ya, seed)
  const c = hash(xa, y1, seed)
  const d = hash(x1, y1, seed)
  const top = a + (b - a) * sx
  return top + (c + (d - c) * sx - top) * sy
}

/** layered noise, 0..1, each octave twice the periods of the one before */
function fbm(
  u: number,
  v: number,
  px: number,
  py: number,
  octaves: number,
  seed: number,
  gain = 0.5,
): number {
  let sum = 0
  let weight = 0
  let w = 1
  for (let o = 0; o < octaves; o++) {
    sum += noise(u, v, px << o, py << o, seed + o * 101) * w
    weight += w
    w *= gain
  }
  return sum / weight
}

/** ridged noise: bright creases where the noise crosses its middle */
const ridged = (u: number, v: number, p: number, octaves: number, seed: number) =>
  1 - Math.abs(fbm(u, v, p, p, octaves, seed) * 2 - 1)

/**
 * periodic cells: one jittered point per cell of an n × n grid that wraps; the distance
 * (in cell units) to the nearest point and that point's cell, for its own random values
 */
function cells(u: number, v: number, n: number, seed: number): { d: number; id: number } {
  const fx = u * n
  const fy = v * n
  const cx = Math.floor(fx)
  const cy = Math.floor(fy)
  let best = Infinity
  let id = 0
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const gx = wrap(cx + i, n)
      const gy = wrap(cy + j, n)
      const px = cx + i + hash(gx, gy, seed)
      const py = cy + j + hash(gx, gy, seed + 7)
      const d = Math.hypot(fx - px, fy - py)
      if (d < best) {
        best = d
        id = gy * n + gx
      }
    }
  return { d: best, id }
}

/** fine grain: one random value per pixel (the pixel grid is the tile's own, so it wraps) */
const grain = (x: number, y: number, seed: number) => hash(x, y, seed + 9001)

// ── the kinds: a mark strength 0..1 per pixel (0 = ground)

type Field = (size: number, seed: number) => Float32Array

/** a field from a function of (u, v, x, y), sampled at pixel centres */
const sampled =
  (f: (u: number, v: number, x: number, y: number, seed: number) => number): Field =>
  (size, seed) => {
    const out = new Float32Array(size * size)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++)
        out[y * size + x] = f((x + 0.5) / size, (y + 0.5) / size, x, y, seed)
    return out
  }

const paper = (u: number, v: number, x: number, y: number, seed: number) =>
  0.16 + (fbm(u, v, 4, 4, 5, seed) - 0.5) * 0.28 + (grain(x, y, seed) - 0.5) * 0.2

/** short curved strands drawn with wrap-around, added onto a paper ground */
const fibre: Field = (size, seed) => {
  const out = sampled((u, v, x, y, s) => paper(u, v, x, y, s) * 0.7)(size, seed)
  const count = 420
  for (let k = 0; k < count; k++) {
    let px = hash(k, 1, seed) * size
    let py = hash(k, 2, seed) * size
    let angle = hash(k, 3, seed) * Math.PI * 2
    const length = (0.03 + hash(k, 4, seed) * 0.1) * size
    const bend = (hash(k, 5, seed) - 0.5) * 0.08
    const strength = 0.12 + hash(k, 6, seed) * 0.3
    const steps = Math.ceil(length * 2)
    for (let t = 0; t < steps; t++) {
      px += Math.cos(angle) * 0.5
      py += Math.sin(angle) * 0.5
      angle += bend
      // a soft dot split over the four pixels around it, wrapped
      const ix = Math.floor(px)
      const iy = Math.floor(py)
      const ax = px - ix
      const ay = py - iy
      const put = (dx: number, dy: number, w: number) => {
        const i = wrap(iy + dy, size) * size + wrap(ix + dx, size)
        out[i] = out[i]! + w * strength * 0.7
      }
      put(0, 0, (1 - ax) * (1 - ay))
      put(1, 0, ax * (1 - ay))
      put(0, 1, (1 - ax) * ay)
      put(1, 1, ax * ay)
    }
  }
  return out
}

const KINDS: Record<TextureKind, Field> = {
  paper: sampled(paper),
  fibre,
  concrete: sampled((u, v, x, y, seed) => {
    const blotch = fbm(u, v, 3, 3, 6, seed)
    const crease = ridged(u, v, 5, 3, seed + 31) ** 6
    const pit = cells(u, v, 22, seed + 53)
    const r = 0.08 + hash(pit.id, 1, seed) * 0.16
    const hole = hash(pit.id, 2, seed) < 0.55 ? smooth(r, r * 0.55, pit.d) : 0
    return (
      0.24 + (blotch - 0.5) * 0.6 + crease * 0.18 + hole * 0.5 + (grain(x, y, seed) - 0.5) * 0.3
    )
  }),
  linen: sampled((u, v, x, y, seed) => {
    const n = 32
    const tx = u * n
    const ty = v * n
    // which thread is on top alternates cell by cell (plain weave)
    const weftOnTop = (Math.floor(tx) + Math.floor(ty)) % 2 === 0
    const slubX = noise(u, v, 12, n, seed)
    const slubY = noise(u, v, n, 12, seed + 17)
    const weft = Math.sin(Math.PI * (ty - Math.floor(ty))) ** (0.6 + slubX)
    const warp = Math.sin(Math.PI * (tx - Math.floor(tx))) ** (0.6 + slubY)
    const thread = weftOnTop ? weft * (0.85 + 0.15 * slubX) : warp * (0.85 + 0.15 * slubY)
    return 0.12 + (1 - thread) * 0.55 + (grain(x, y, seed) - 0.5) * 0.12
  }),
  wood: sampled((u, v, x, y, seed) => {
    // rings across the tile (a whole number of them), bent by noise; fibres along them
    const rings = 9
    const warp = fbm(u, v, 2, 3, 4, seed) - 0.5
    const t = v * rings + warp * 3.2
    const f = t - Math.floor(t)
    const late = smooth(0.55, 0.85, f) * (1 - smooth(0.9, 1, f))
    const streak = fbm(u, v, 3, 96, 2, seed + 41)
    return 0.12 + late * 0.5 + (streak - 0.5) * 0.5 + (grain(x, y, seed) - 0.5) * 0.06
  }),
  metal: sampled((u, v, x, y, seed) => {
    // long horizontal brush strokes: noise stretched along x
    const strokes = fbm(u, v, 2, 128, 3, seed, 0.6)
    const row = hash(0, y, seed + 3)
    const sheen = fbm(u, v, 1, 2, 2, seed + 61)
    return (
      0.3 +
      (strokes - 0.5) * 0.7 +
      (row - 0.5) * 0.12 +
      (sheen - 0.5) * 0.25 +
      (grain(x, y, seed) - 0.5) * 0.05
    )
  }),
  noise: sampled((u, v, x, y, seed) => {
    const g = (grain(x, y, seed) + grain(x, y, seed + 1) + grain(x, y, seed + 2)) / 3
    return 0.3 + (g - 0.5) * 1.1 + (fbm(u, v, 8, 8, 2, seed) - 0.5) * 0.15
  }),
  terrazzo: sampled((u, v, x, y, seed) => {
    const edge = (noise(u, v, 48, 48, seed + 5) - 0.5) * 0.12
    const chip = (n: number, s: number, rMin: number, rMax: number) => {
      const c = cells(u, v, n, s)
      if (hash(c.id, 9, s) < 0.25) return 0
      const r = rMin + hash(c.id, 1, s) * (rMax - rMin)
      const inside = smooth(r + 0.02, r - 0.02, c.d + edge)
      const tone = [0.85, 0.6, 0.4][Math.floor(hash(c.id, 2, s) * 3)]!
      return inside * tone
    }
    const big = chip(9, seed, 0.18, 0.36)
    const small = chip(24, seed + 77, 0.12, 0.28)
    const ground = 0.05 + (fbm(u, v, 4, 4, 3, seed + 3) - 0.5) * 0.1
    return Math.max(ground + (grain(x, y, seed) - 0.5) * 0.06, big, small * 0.85)
  }),
  halftone: (size, seed) => {
    // dots on a 45° screen: lattice points (a, b) / n with a + b even, n even, so it wraps
    const n = 32
    const out = new Float32Array(size * size)
    const px = size / n // pixels per lattice unit
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const u = (x + 0.5) / size
        const v = (y + 0.5) / size
        const p = Math.round((u * n + v * n) / 2)
        const q = Math.round((u * n - v * n) / 2)
        const cu = (p + q) / n
        const cv = (p - q) / n
        const d = Math.hypot(u - cu, v - cv) * n // in lattice units
        const tone = fbm(wrap(cu, 1), wrap(cv, 1), 2, 2, 3, seed)
        const radius = 0.25 + tone * 0.5
        out[y * size + x] = clamp01((radius - d) * px + 0.5)
      }
    return out
  },
  riso: sampled((u, v, x, y, seed) => {
    const density = fbm(u, v, 5, 5, 4, seed)
    const speck = grain(x, y, seed) < 0.08 + (density - 0.35) * 0.6 ? 0.85 : 0
    const ink = (fbm(u, v, 12, 12, 2, seed + 13) - 0.5) * 0.2
    return Math.max(speck, 0.08 + ink)
  }),
}

const fields = new Map<string, Float32Array>()

/**
 * A texture's field before contrast, cached: a change of colour, blend, opacity or contrast
 * re-encodes the tile without working the field out again.
 */
export function textureField(kind: TextureKind, seed: number, size = TILE): Float32Array {
  const key = `${kind} ${seed} ${size}`
  let field = fields.get(key)
  if (field) {
    // most recently used last
    fields.delete(key)
  } else {
    field = KINDS[kind](size, seed)
    // the picker's tile and its ten thumbnails, and a few more
    if (fields.size >= 24) fields.delete(fields.keys().next().value!)
  }
  fields.set(key, field)
  return field
}

/**
 * The texture's marks, one level 0..LEVELS-1 per pixel row by row, with contrast applied:
 * strength × 2 × contrast, clamped.
 */
export function textureLevels(
  spec: Pick<TextureSpec, 'kind' | 'seed' | 'contrast'>,
  size = TILE,
): Uint8Array {
  const field = textureField(spec.kind, spec.seed, size)
  const gain = 2 * spec.contrast
  const out = new Uint8Array(size * size)
  for (let i = 0; i < out.length; i++) out[i] = Math.round(clamp01(field[i]! * gain) * (LEVELS - 1))
  return out
}

// ── colour

type Rgba = [number, number, number, number]

/** a colour as 0–1 channels and alpha; names, rgb() and #rrggbbaa as `parseColor` reads them */
const rgbaOf = (c: string, fallback: Rgba): Rgba => {
  const p = parseColor(c)
  return p ? [p.r / 255, p.g / 255, p.b / 255, clamp01(p.a)] : fallback
}

const blendChannel = (mode: TextureSpec['blend'], base: number, top: number) =>
  mode === 'multiply'
    ? base * top
    : mode === 'overlay'
      ? base < 0.5
        ? 2 * base * top
        : 1 - 2 * (1 - base) * (1 - top)
      : top

/**
 * The colour (RGBA, 0–255) of each level. The colours' own alpha counts: a translucent
 * ink or ground marks less, and a base with no alpha (or `transparent`) gives a
 * translucent tile.
 */
export function texturePalette(spec: TextureSpec): Uint8Array {
  const [ink, ground] = spec.colors
    ? [rgbaOf(spec.colors[0], [0, 0, 0, 1]), rgbaOf(spec.colors[1], [1, 1, 1, 1])]
    : ([
        [0, 0, 0, 1],
        [1, 1, 1, 1],
      ] as Rgba[])
  const base: Rgba = spec.base === 'transparent' ? [0, 0, 0, 0] : rgbaOf(spec.base, [1, 1, 1, 1])
  const translucent = base[3] === 0
  const out = new Uint8Array(LEVELS * 4)
  for (let k = 0; k < LEVELS; k++) {
    const m = k / (LEVELS - 1)
    let mark = [0, 1, 2, 3].map((i) => ground[i]! + (ink[i]! - ground[i]!) * m)
    // no colour under it: tinted marks are ink by their strength, two colours are opaque
    if (translucent && !spec.colors) mark = [ink[0]!, ink[1]!, ink[2]!, ink[3]! * m]
    // the marks over the base: blended with it where there is one, then composited
    const top = translucent ? mark : [0, 1, 2].map((i) => blendChannel(spec.blend, base[i]!, mark[i]!))
    const over = clamp01(spec.opacity) * mark[3]!
    const alpha = over + base[3]! * (1 - over)
    for (let i = 0; i < 3; i++) {
      const v = alpha ? (top[i]! * over + base[i]! * base[3]! * (1 - over)) / alpha : 0
      out[k * 4 + i] = Math.round(clamp01(v) * 255)
    }
    out[k * 4 + 3] = Math.round(clamp01(alpha) * 255)
  }
  return out
}

// ── PNG (4-bit indexed, no filtering)

const CRC = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  let c = 0xffffffff
  for (const b of out.subarray(4, 8 + data.length)) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8)
  view.setUint32(8 + data.length, (c ^ 0xffffffff) >>> 0)
  return out
}

/** levels (one per pixel, < 16) as a 4-bit indexed PNG with the given RGBA palette */
export function encodeIndexedPng(
  size: number,
  levels: Uint8Array,
  palette: Uint8Array,
): Uint8Array {
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, size)
  view.setUint32(4, size)
  header.set([4, 3, 0, 0, 0], 8)
  const stride = Math.ceil(size / 2)
  const raw = new Uint8Array(size * (stride + 1))
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const at = y * (stride + 1) + 1 + (x >> 1)
      raw[at] = raw[at]! | (x & 1 ? levels[y * size + x]! : levels[y * size + x]! << 4)
    }
  const plte = new Uint8Array(LEVELS * 3)
  const trns = new Uint8Array(LEVELS)
  for (let k = 0; k < LEVELS; k++) {
    plte.set(palette.subarray(k * 4, k * 4 + 3), k * 3)
    trns[k] = palette[k * 4 + 3]!
  }
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('PLTE', plte),
    ...(trns.every((a) => a === 255) ? [] : [chunk('tRNS', trns)]),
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

/** the texture's tile as PNG bytes */
export function texturePng(spec: TextureSpec, size = TILE): Uint8Array {
  return encodeIndexedPng(size, textureLevels(spec, size), texturePalette(spec))
}

const cache = new Map<string, string>()
const keyOf = (spec: TextureSpec, size: number) =>
  JSON.stringify([
    spec.kind,
    spec.seed,
    spec.contrast,
    spec.colors,
    spec.blend,
    spec.opacity,
    spec.base,
    size,
  ])

/** the tile as a PNG data URL, cached by its settings */
export function textureSrc(spec: TextureSpec, size = TILE): string {
  const key = keyOf(spec, size)
  let src = cache.get(key)
  if (!src) {
    src = `data:image/png;base64,${toBase64(texturePng(spec, size))}`
    if (cache.size > 64) cache.delete(cache.keys().next().value!)
    cache.set(key, src)
  }
  return src
}

/** the texture as a tiled picture fill; `designScale` sizes the tile to the document */
export function textureFill(spec: TextureSpec, designScale = 1): BackgroundImage {
  const edge = Math.max(8, Math.round(TILE * spec.scale * designScale))
  return {
    src: textureSrc(spec),
    mode: 'tile',
    tile: { width: edge, height: edge },
    texture: { ...spec, ...(spec.colors ? { colors: [...spec.colors] } : {}) },
  }
}
