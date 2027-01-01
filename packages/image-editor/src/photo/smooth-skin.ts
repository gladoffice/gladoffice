// SPDX-License-Identifier: Apache-2.0
// Smooth Skin's pixels (docs/spec/image-editor.md, Smooth Skin and Replace Sky): the uneven tones
// between the pores and the features are evened out by an edge-keeping (guided) filter on a
// reduced copy, and only the difference goes back to the picture, so all finer detail stays.
import { guidedFeather } from '@gladoffice/living-photo/analyse'
import { blank, type Pixels } from '../pixels'

/** the filter's tolerance: tones that differ by less than about its root (0–1) are evened out */
const EPS = 0.0022
const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/**
 * how much a colour (0–1) is a skin colour, 0–1: the red-blue chroma of skin, which light and dark
 * skin share, with soft limits (Cr about 137–172, Cb about 80–124); near black says nothing
 */
function skinColour(r: number, g: number, b: number): number {
  const y = 0.299 * r + 0.587 * g + 0.114 * b
  const cr = 128 + 182 * (r - y)
  const cb = 128 + 144 * (b - y)
  return (
    smoothstep(133, 141, cr) *
    (1 - smoothstep(168, 178, cr)) *
    smoothstep(76, 86, cb) *
    (1 - smoothstep(121, 127, cb)) *
    smoothstep(0.08, 0.18, y)
  )
}

/**
 * `src` smoothed everywhere, its alpha the share of skin in each pixel (0–255). `size` is the
 * reach of the smoothing in % of the longer side: marks up to about that size go.
 */
export function smoothedSkin(src: Pixels, size: number): Pixels {
  const { width: W, height: H, data } = src
  const reach = Math.max(1, (Math.max(W, H) * size) / 100)
  // at least 2: on the picture's own pixels the pores would be smoothed too
  const n = Math.max(2, Math.round(reach / 4))
  const w = Math.ceil(W / n)
  const h = Math.ceil(H / n)
  const planes = [0, 1, 2].map(() => new Float32Array(w * h))
  const count = new Float32Array(w * h)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4
      const a = data[i + 3]! / 255 + 1e-6
      const cell = Math.floor(y / n) * w + Math.floor(x / n)
      for (let c = 0; c < 3; c++) planes[c]![cell]! += data[i + c]! * a
      count[cell]! += a * 255
    }
  for (const p of planes) for (let q = 0; q < p.length; q++) p[q]! /= count[q]!
  const [r, g, b] = planes as [Float32Array, Float32Array, Float32Array]
  const luma = r.map((v, q) => 0.299 * v + 0.587 * g[q]! + 0.114 * b[q]!)
  const radius = Math.max(1, Math.round(reach / n))
  // what the smoothing adds to each channel, and the skin along the picture's own edges
  const add = planes.map((p) =>
    guidedFeather(p, p, w, h, radius, EPS).map((v, q) => (v - p[q]!) * 255),
  )
  const colour = r.map((v, q) => skinColour(v, g[q]!, b[q]!))
  // its reach is the default Size's, so a larger Size does not blur the mask's edge
  const near = Math.max(1, Math.round((Math.max(W, H) * 0.008) / n))
  const skin = guidedFeather(luma, colour, w, h, near, EPS)
  const out = blank(W, H)
  const grids = [...add, skin.map((v) => v * 255)]
  for (let y = 0; y < H; y++) {
    const sy = Math.min(h - 1, Math.max(0, (y + 0.5) / n - 0.5))
    const y0 = Math.floor(sy)
    const y1 = Math.min(h - 1, y0 + 1)
    const fy = sy - y0
    for (let x = 0; x < W; x++) {
      const sx = Math.min(w - 1, Math.max(0, (x + 0.5) / n - 0.5))
      const x0 = Math.floor(sx)
      const x1 = Math.min(w - 1, x0 + 1)
      const fx = sx - x0
      const i = (y * W + x) * 4
      for (let c = 0; c < 4; c++) {
        const p = grids[c]!
        const top = p[y0 * w + x0]! * (1 - fx) + p[y0 * w + x1]! * fx
        const low = p[y1 * w + x0]! * (1 - fx) + p[y1 * w + x1]! * fx
        out.data[i + c] = (c < 3 ? data[i + c]! : 0) + top * (1 - fy) + low * fy
      }
    }
  }
  return out
}
