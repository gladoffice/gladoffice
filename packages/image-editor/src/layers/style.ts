// SPDX-License-Identifier: Apache-2.0
// Layer styles (docs/spec/image-editor.md, Layer styles): a pixel layer's drop shadow,
// outer glow, stroke and colour overlay, drawn from its alpha (times its mask) each time it is
// composited, only for the box asked for, grown by the effects' reach.
import { blurValues } from '../filters/blur'
import { partIn, type Layer, type LayerStyle } from '../pixels'

type Box = [number, number, number, number]
export type EffectName = keyof LayerStyle

/** each effect's values when it is turned on without them */
export const STYLE_DEFAULTS: { [K in EffectName]-?: NonNullable<LayerStyle[K]> } = {
  dropShadow: { color: '#000000', opacity: 75, angle: 120, distance: 5, size: 5 },
  stroke: { color: '#000000', size: 3, position: 'outside', opacity: 100 },
  outerGlow: { color: '#ffffbe', opacity: 75, size: 10 },
  colorOverlay: { color: '#ff0000', opacity: 100 },
}
export const EFFECTS = Object.keys(STYLE_DEFAULTS) as EffectName[]

const rgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255,
]

/** the shadow's offset: away from the light at `angle` degrees (120: light from the upper left) */
function shadowOffset({ angle, distance }: { angle: number; distance: number }): [number, number] {
  const a = (angle * Math.PI) / 180
  return [-Math.cos(a) * distance, Math.sin(a) * distance]
}

/** how far outside the layer's pixels its effects reach, px */
function reach(style: LayerStyle): number {
  let r = 0
  const s = style.dropShadow
  if (s) r = Math.max(r, s.distance + 2 * s.size)
  if (style.outerGlow) r = Math.max(r, 2 * style.outerGlow.size)
  if (style.stroke) r = Math.max(r, style.stroke.size)
  return Math.ceil(r) + 2
}

/** far: no seed in reach (finite, so the parabolas stay numbers) */
const FAR = 1e20

/** 1-D squared distance transform (Felzenszwalb and Huttenlocher) of `f` (length n) into `d` */
function edt1(f: Float32Array, n: number, d: Float32Array, v: Int32Array, z: Float32Array): void {
  let k = 0
  v[0] = 0
  z[0] = -FAR
  z[1] = FAR
  for (let q = 1; q < n; q++) {
    let s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!)
    while (k > 0 && s <= z[k]!) {
      k--
      s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!)
    }
    k++
    v[k] = q
    z[k] = s
    z[k + 1] = FAR
  }
  k = 0
  for (let q = 0; q < n; q++) {
    while (z[k + 1]! < q) k++
    const p = v[k]!
    d[q] = (q - p) * (q - p) + f[p]!
  }
}

/** the distance (px) from each cell to the nearest cell where `seed` is true, within the w × h grid */
function distanceTo(seed: (q: number) => boolean, w: number, h: number): Float32Array {
  const g = new Float32Array(w * h)
  for (let q = 0; q < g.length; q++) g[q] = seed(q) ? 0 : FAR
  const n = Math.max(w, h)
  const f = new Float32Array(n)
  const d = new Float32Array(n)
  const v = new Int32Array(n)
  const z = new Float32Array(n + 1)
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = g[y * w + x]!
    edt1(f, h, d, v, z)
    for (let y = 0; y < h; y++) g[y * w + x] = d[y]!
  }
  for (let y = 0; y < h; y++) {
    f.set(g.subarray(y * w, y * w + w))
    edt1(f, w, d, v, z)
    for (let x = 0; x < w; x++) g[y * w + x] = Math.sqrt(d[x]!)
  }
  return g
}

const clamp01 = (v: number) => (v <= 0 ? 0 : v >= 1 ? 1 : v)

/**
 * The layer as it looks with its style (before its opacity and blend mode), inside `box` of
 * a `width` × `height` picture: box-sized RGBA, the layer's mask already in its alpha.
 */
export function styledBox(
  layer: Layer,
  width: number,
  height: number,
  box: Box,
): Uint8ClampedArray {
  const style = layer.style ?? {}
  const r = reach(style)
  const ex0 = Math.max(0, box[0] - r)
  const ey0 = Math.max(0, box[1] - r)
  const ex1 = Math.min(width, box[2] + r)
  const ey1 = Math.min(height, box[3] + r)
  const w = ex1 - ex0
  const h = ey1 - ey0
  const n = w * h
  const held = partIn(layer.pixels, [ex0, ey0, ex1, ey1])
  // nothing in reach draws nothing
  if (!held) return new Uint8ClampedArray((box[2] - box[0]) * (box[3] - box[1]) * 4)
  const { data: src, width: stride } = held.from
  // the source's pixel at (x, y) of the reach, inside its part
  const [left, top] = [held.at[0] - ex0, held.at[1] - ey0]
  const [right, bottom] = [held.at[2] - ex0, held.at[3] - ey0]
  const at = (x: number, y: number) => ((held.y + y - top) * stride + held.x + x - left) * 4
  const mask = layer.mask?.visible ? layer.mask.pixels.data : null
  // the shape: alpha × mask, 0–1
  const shape = new Float32Array(n)
  for (let y = top; y < bottom; y++)
    for (let x = left; x < right; x++) {
      const p = (ey0 + y) * width + ex0 + x
      let a = src[at(x, y) + 3]! / 255
      if (mask && a > 0)
        a *=
          ((0.299 * mask[p * 4]! + 0.587 * mask[p * 4 + 1]! + 0.114 * mask[p * 4 + 2]!) / 255) *
          (mask[p * 4 + 3]! / 255)
      shape[y * w + x] = a
    }
  // premultiplied RGBA, 0–1
  const out = new Float32Array(n * 4)
  const draw = (field: Float32Array, color: string, k: number) => {
    const c = rgb(color)
    for (let q = 0; q < n; q++) {
      const a = clamp01(field[q]! * k)
      if (!a) continue
      const i = q * 4
      for (let j = 0; j < 3; j++) out[i + j] = c[j]! * a + out[i + j]! * (1 - a)
      out[i + 3] = a + out[i + 3]! * (1 - a)
    }
  }
  const s = style.dropShadow
  if (s) {
    const [dx, dy] = shadowOffset(s)
    const field = new Float32Array(n)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const sx = Math.round(x - dx)
        const sy = Math.round(y - dy)
        if (sx >= 0 && sy >= 0 && sx < w && sy < h) field[y * w + x] = shape[sy * w + sx]!
      }
    if (s.size > 0) blurValues(field, w, h, s.size / 2)
    draw(field, s.color, s.opacity / 100)
  }
  const g = style.outerGlow
  if (g) {
    const field = Float32Array.from(shape)
    if (g.size > 0) blurValues(field, w, h, g.size / 2)
    // the softened shape, twice as strong, so the glow reaches about `size` past the edge
    for (let q = 0; q < n; q++) field[q] = clamp01(field[q]! * 2)
    draw(field, g.color, g.opacity / 100)
  }
  const st = style.stroke
  let inner: Float32Array | null = null
  if (st) {
    const outerWidth =
      st.position === 'outside' ? st.size : st.position === 'center' ? st.size / 2 : 0
    const innerWidth =
      st.position === 'inside' ? st.size : st.position === 'center' ? st.size / 2 : 0
    if (outerWidth > 0) {
      const d = distanceTo((q) => shape[q]! >= 0.5, w, h)
      for (let q = 0; q < n; q++) d[q] = clamp01(outerWidth + 1 - d[q]!)
      draw(d, st.color, st.opacity / 100)
    }
    if (innerWidth > 0) {
      inner = distanceTo((q) => shape[q]! < 0.5, w, h)
      for (let q = 0; q < n; q++) inner[q] = clamp01(innerWidth + 1 - inner[q]!) * shape[q]!
    }
  }
  // the layer itself, recoloured by the overlay
  const o = style.colorOverlay
  const oc = o ? rgb(o.color) : null
  const ok = o ? o.opacity / 100 : 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const q = y * w + x
      const a = shape[q]!
      if (!a) continue
      const p = at(x, y)
      const i = q * 4
      for (let j = 0; j < 3; j++) {
        const c = src[p + j]! / 255
        out[i + j] = (oc ? c + (oc[j]! - c) * ok : c) * a + out[i + j]! * (1 - a)
      }
      out[i + 3] = a + out[i + 3]! * (1 - a)
    }
  if (st && inner) draw(inner, st.color, st.opacity / 100)
  // the box, straight alpha
  const [x0, y0, x1, y1] = box
  const bw = x1 - x0
  const result = new Uint8ClampedArray(bw * (y1 - y0) * 4)
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = ((y - ey0) * w + x - ex0) * 4
      const a = out[i + 3]!
      if (!a) continue
      const t = ((y - y0) * bw + x - x0) * 4
      for (let j = 0; j < 3; j++) result[t + j] = (out[i + j]! / a) * 255
      result[t + 3] = a * 255
    }
  return result
}
