// SPDX-License-Identifier: Apache-2.0
/**
 * A texture tile's colours (docs/spec/editors.md, Shades and procedural textures; Light and
 * dark colours, Textures): the palette of its levels and the PNG chunks, and a tile retinted
 * to new colours by rewriting its palette. No fields and no compression, so the editor and
 * the scheme swap use it without loading the generator.
 */
import type { TextureSpec } from '../types'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import { parseColor } from '../utils/color'

/** mark strengths are quantised to this many levels */
export const LEVELS = 16

const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t)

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
    const top = translucent
      ? mark
      : [0, 1, 2].map((i) => blendChannel(spec.blend, base[i]!, mark[i]!))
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

export function chunk(type: string, data: Uint8Array): Uint8Array {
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

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]
const PREFIX = 'data:image/png;base64,'

/** a PNG's chunks (type and data), or null when the bytes are not a PNG */
function pngChunks(
  bytes: Uint8Array<ArrayBuffer>,
): { type: string; data: Uint8Array<ArrayBuffer> }[] | null {
  if (bytes.length < 8 || SIGNATURE.some((b, i) => bytes[i] !== b)) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const out: { type: string; data: Uint8Array<ArrayBuffer> }[] = []
  for (let at = 8; at + 12 <= bytes.length;) {
    const length = view.getUint32(at)
    if (at + 12 + length > bytes.length) return null
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    out.push({ type, data: bytes.subarray(at + 8, at + 8 + length) })
    at += 12 + length
  }
  return out
}

/** a generator tile (a 4-bit indexed PNG data URL) as its chunks; null for any other picture */
export function indexedTile(src: string): { type: string; data: Uint8Array<ArrayBuffer> }[] | null {
  if (!src.startsWith(PREFIX)) return null
  let chunks: ReturnType<typeof pngChunks>
  try {
    chunks = pngChunks(fromBase64(src.slice(PREFIX.length)))
  } catch {
    return null
  }
  const header = chunks?.[0]
  if (!chunks || header?.type !== 'IHDR' || header.data[8] !== 4 || header.data[9] !== 3)
    return null
  return chunks
}

/**
 * The tile `src` with the colours of `spec`: the same marks, its palette rewritten. The bytes
 * are those `textureSrc` makes for `spec` when `src` came from the generator. Null when `src`
 * is not a generator tile (a 4-bit indexed PNG).
 */
export function retintTile(src: string, spec: TextureSpec): string | null {
  const chunks = indexedTile(src)
  if (!chunks) return null
  const palette = texturePalette(spec)
  const plte = new Uint8Array(LEVELS * 3)
  const trns = new Uint8Array(LEVELS)
  for (let k = 0; k < LEVELS; k++) {
    plte.set(palette.subarray(k * 4, k * 4 + 3), k * 3)
    trns[k] = palette[k * 4 + 3]!
  }
  const parts: Uint8Array[] = [new Uint8Array(SIGNATURE)]
  for (const { type, data } of chunks) {
    if (type === 'PLTE' || type === 'tRNS') continue
    parts.push(chunk(type, data))
    if (type === 'IHDR') {
      parts.push(chunk('PLTE', plte))
      if (!trns.every((a) => a === 255)) parts.push(chunk('tRNS', trns))
    }
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return PREFIX + toBase64(out)
}
