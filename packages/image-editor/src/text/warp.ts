// SPDX-License-Identifier: Apache-2.0
// Warp Text (docs/spec/image-editor.md, Tools › Text: Warp Text): Photoshop's warp styles as
// envelopes, each a map from the unit box of the lettering to the warped one; the lettering
// is drawn through a fine mesh of the envelope with the Mesh warp's sampler. Loaded with the
// commit.
import { blank, sample, type Pixels } from '../pixels'
import type { Box } from '../transform'
import { rasterMesh } from '../warp/raster'
import { applied, translate, type Affine } from './affine'

export const WARP_STYLES = [
  'arc',
  'arcLower',
  'arcUpper',
  'arch',
  'bulge',
  'shellLower',
  'shellUpper',
  'flag',
  'wave',
  'fish',
  'rise',
  'fisheye',
  'inflate',
  'squeeze',
  'twist',
] as const
export type WarpStyle = (typeof WARP_STYLES)[number]

/** a text's warp: Bend and the two Distortions in percent (−100 to 100), Photoshop's */
export interface TextWarp {
  style: WarpStyle
  bend: number
  h: number
  v: number
  /** Photoshop's Vertical: the envelope runs down the lettering */
  vertical?: boolean
}

/** where the point (u, v) of the unit box goes; `b` the bend, −1 to 1 */
function envelope(style: WarpStyle, b: number, u: number, v: number): [number, number] {
  const t = u - 0.5
  // 1 in the middle, 0 at the ends: how far a column bows
  const bow = 1 - 4 * t * t
  switch (style) {
    case 'arc':
      return [u, v - b * 0.5 * bow]
    case 'arcLower':
      return [u, v - b * 0.5 * bow * v]
    case 'arcUpper':
      return [u, v - b * 0.5 * bow * (1 - v)]
    case 'arch':
      // the whole text bows, its sides leaning in at the top
      return [0.5 + t * (1 - b * 0.3 * (1 - v)), v - b * 0.5 * bow]
    case 'bulge':
      return [u, v + b * 0.5 * bow * (2 * v - 1)]
    case 'shellLower':
      return [0.5 + t * (1 - b * 0.3 * v), v + b * 0.5 * bow * v]
    case 'shellUpper':
      return [0.5 + t * (1 - b * 0.3 * (1 - v)), v - b * 0.5 * bow * (1 - v)]
    case 'flag':
      return [u, v + b * 0.25 * Math.sin(2 * Math.PI * u)]
    case 'wave':
      return [u, v + b * 0.25 * Math.sin(2 * Math.PI * u + Math.PI * v)]
    case 'fish':
      return [u, 0.5 + (v - 0.5) * (1 + b * 0.5 * Math.sin(2 * Math.PI * u))]
    case 'rise':
      return [u, v - b * 0.5 * Math.sin(Math.PI * t)]
    case 'fisheye':
    case 'inflate': {
      const [dx, dy] = [t, v - 0.5]
      const r = Math.hypot(dx, dy)
      const grow = style === 'inflate' ? Math.max(0, 1 - 2 * r * r) : Math.max(0, 1 - 2 * r)
      const k = 1 + b * 0.5 * grow
      return [0.5 + dx * k, 0.5 + dy * k]
    }
    case 'squeeze':
      return [0.5 + t * (1 - b * 0.5 * (1 - 4 * (v - 0.5) ** 2)), v]
    case 'twist': {
      const [dx, dy] = [t, v - 0.5]
      const a = b * (Math.PI / 2) * Math.max(0, 1 - 2 * Math.hypot(dx, dy))
      return [0.5 + dx * Math.cos(a) - dy * Math.sin(a), 0.5 + dx * Math.sin(a) + dy * Math.cos(a)]
    }
  }
}

/** where (u, v) goes with the whole warp: the style's envelope, then the two distortions' perspective */
export function warpPoint(w: TextWarp, u: number, v: number): [number, number] {
  const b = Math.max(-1, Math.min(1, w.bend / 100))
  let [x, y] = envelope(w.style, b, w.vertical ? v : u, w.vertical ? u : v)
  if (w.vertical) [x, y] = [y, x]
  const h = Math.max(-1, Math.min(1, w.h / 100))
  const d = Math.max(-1, Math.min(1, w.v / 100))
  // Horizontal Distortion grows one side taller, Vertical one end wider
  y = 0.5 + (y - 0.5) * (1 + h * (x - 0.5))
  x = 0.5 + (x - 0.5) * (1 + d * (y - 0.5))
  return [x, y]
}

/** no warp: the preview of None */
export const FLAT: TextWarp = { style: 'arc', bend: 0, h: 0, v: 0 }

/** the fine mesh's patches a side: enough for the curves to look smooth */
const FINE = 24

export const sameWarp = (a: TextWarp | null, b: TextWarp | null): boolean =>
  a === b ||
  (!!a &&
    !!b &&
    a.style === b.style &&
    a.bend === b.bend &&
    a.h === b.h &&
    a.v === b.v &&
    !!a.vertical === !!b.vertical)

/** `pixels` with the lettering in `box` drawn through the warp; a picture of the same size */
export function warpPixels(pixels: Pixels, box: Box, w: TextWarp): Pixels {
  const out = blank(pixels.width, pixels.height)
  warpInto(pixels, box, w, out)
  return out
}

/** the lettering in `box` drawn through the warp, then `to`, onto `out` (clear where it lands); the box it may have drawn in */
export function warpInto(
  pixels: Pixels,
  box: Box,
  w: TextWarp,
  out: Pixels,
  to: Affine = translate(0, 0),
): Box | null {
  const [x0, y0, x1, y1] = box
  const [bw, bh] = [x1 - x0, y1 - y0]
  if (bw <= 0 || bh <= 0) return null
  const lifted = blank(bw, bh)
  for (let y = 0; y < bh; y++)
    lifted.data.set(
      pixels.data.subarray(((y + y0) * pixels.width + x0) * 4, ((y + y0) * pixels.width + x1) * 4),
      y * bw * 4,
    )
  const n = (FINE + 1) ** 2
  const xs = new Float64Array(n)
  const ys = new Float64Array(n)
  for (let j = 0; j <= FINE; j++)
    for (let i = 0; i <= FINE; i++) {
      const [x, y] = warpPoint(w, i / FINE, j / FINE)
      const [px, py] = applied(to, x0 + x * bw, y0 + y * bh)
      xs[j * (FINE + 1) + i] = px
      ys[j * (FINE + 1) + i] = py
    }
  rasterMesh(out.width, out.height, FINE, xs, ys, bw, bh, (x, y, u, v) =>
    out.data.set(sample(lifted, u, v), (y * out.width + x) * 4),
  )
  const clip = (v: number, max: number) => Math.max(0, Math.min(max, v))
  return [
    clip(Math.floor(Math.min(...xs)), out.width),
    clip(Math.floor(Math.min(...ys)), out.height),
    clip(Math.ceil(Math.max(...xs)) + 1, out.width),
    clip(Math.ceil(Math.max(...ys)) + 1, out.height),
  ]
}
