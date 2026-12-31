// SPDX-License-Identifier: Apache-2.0
// What each layer's picture covers and at what scale (docs/spec/editors.md, Video and
// animated GIF export, Capture extent and scale): planned from the frames the export draws,
// so a layer resting outside the page is captured where a move brings it in, a zoom is
// captured at the scale it reaches, and a dive deeper than the pixel caps allow is captured
// again for those frames, the part they show at their scale. Pure: the draw ops of each
// frame and the layers' drawn boxes (layers.ts measures them on the rendered page).
import { invert, type DeepPicture, type DrawOp, type Mat, type PageMeta } from './scene'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** page px of overscan around a layer's drawn box and the part a frame shows */
export const OVERSCAN = 64
/** the most px one layer's picture has (4096 × 4096) */
export const LAYER_PIXELS = 4096 * 4096
/** the longest side of a layer's picture, px */
export const MAX_SIDE = 16384
/** the most px a page's pictures have together (256 MB of RGBA) */
export const PAGE_PIXELS = 64 * 1024 * 1024
/** a picture drawn up to this much larger than it was captured still looks sharp */
export const SHARP = 1.15

/**
 * a layer's picture: the part of the page it covers (page px; 0 × 0: nothing of it is ever on
 * the page, so it has none) and output px per page px
 */
interface LayerCapture {
  rect: Rect
  scale: number
}

interface CapturePlan {
  layers: LayerCapture[]
  /** per layer, the frames its picture is too coarse for, and theirs (LayerMeta.deep) */
  deep: DeepPicture[][]
}

/** the draw ops of the page at one of the export's frame times (ms on the page's clock) */
export interface FrameOps {
  local: number
  ops: DrawOp[]
}

/** a matrix's largest stretch (its largest singular value) */
export function stretch(m: Mat): number {
  const [a, b, c, d] = m
  const t = a * a + b * b + c * c + d * d
  const det = a * d - b * c
  return Math.sqrt((t + Math.sqrt(Math.max(0, t * t - 4 * det * det))) / 2)
}

const grow = (r: Rect, by: number): Rect => ({
  x: r.x - by,
  y: r.y - by,
  w: r.w + 2 * by,
  h: r.h + 2 * by,
})

function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  const w = Math.min(a.x + a.w, b.x + b.w) - x
  const h = Math.min(a.y + a.h, b.y + b.h) - y
  return w > 0 && h > 0 ? { x, y, w, h } : null
}

function union(a: Rect | null, b: Rect): Rect {
  if (!a) return b
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
  }
}

/** a node's rendered box, and how far past it its stroke is drawn (`strokeReach`), page px */
export interface Box extends Rect {
  reach?: number
}

/**
 * The bounds of a layer's rendered boxes with their overscan; null when there are none. A
 * stroke that reaches past the overscan widens its box; a thinner one lies in the overscan,
 * which keeps the picture's place, and so its pixels, as they are without it.
 */
export function extentOf(boxes: Box[]): Rect | null {
  let out: Rect | null = null
  for (const b of boxes)
    if (b.w > 0 || b.h > 0)
      out = union(out, (b.reach ?? 0) > OVERSCAN ? grow(b, Math.ceil(b.reach!)) : b)
  return out && grow(out, OVERSCAN)
}

/**
 * The most an SVG node's stroke is drawn past its box, page px, from its computed style: half
 * its width, more at a mitred corner or a square cap; 0 without a stroke. `stretch`: page px
 * per px of its own, which a non-scaling stroke leaves out.
 */
export function strokeReach(
  s: Pick<
    CSSStyleDeclaration,
    | 'stroke'
    | 'strokeWidth'
    | 'strokeLinejoin'
    | 'strokeMiterlimit'
    | 'strokeLinecap'
    | 'vectorEffect'
  >,
  stretch = 1,
): number {
  if (!s.stroke || s.stroke === 'none') return 0
  const corner = s.strokeLinejoin === 'miter' ? parseFloat(s.strokeMiterlimit) || 4 : 1
  const cap = s.strokeLinecap === 'square' ? Math.SQRT2 : 1
  const k = s.vectorEffect === 'non-scaling-stroke' ? 1 : stretch
  return ((parseFloat(s.strokeWidth) || 0) / 2) * Math.max(1, corner, cap) * k
}

/** the bounds of `r` mapped through `m` */
function mapRect(m: Mat, r: Rect): Rect {
  const xs: number[] = []
  const ys: number[] = []
  for (const [x, y] of [
    [r.x, r.y],
    [r.x + r.w, r.y],
    [r.x, r.y + r.h],
    [r.x + r.w, r.y + r.h],
  ] as const) {
    xs.push(m[0] * x + m[2] * y + m[4])
    ys.push(m[1] * x + m[3] * y + m[5])
  }
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

/** the largest scale ≤ `k` at which `r` fits one layer's caps at `scale` output px */
function layerCap(r: Rect, scale: number, k: number): number {
  const area = r.w * r.h * scale * scale
  return Math.min(
    k,
    area > 0 ? Math.sqrt(LAYER_PIXELS / area) : k,
    MAX_SIDE / (Math.max(r.w, r.h, 1e-9) * scale),
  )
}

/**
 * Each layer's picture and its deep-zoom frames. `extents` are the layers' drawn boxes in
 * page px with their overscan (null: not measured, the page is used); `scale` is output px
 * per page px; `copies` the pictures a layer is captured as (a count up's numbers, a
 * boil's frames; 1 by default). Layer 0 (the background) always covers the page.
 */
export function planCapture(
  meta: PageMeta,
  frames: FrameOps[],
  extents: (Rect | null)[],
  scale: number,
  copies: number[] = [],
): CapturePlan {
  const page: Rect = { x: 0, y: 0, w: meta.width, h: meta.height }
  const n = meta.layers.length
  const regions: (Rect | null)[] = new Array(n).fill(null)
  const zoom: number[] = new Array(n).fill(1)
  /** per layer, the frames it is on screen: when, until when, its stretch and its op */
  const shown: { from: number; to: number; z: number; op: DrawOp }[][] = meta.layers.map(() => [])
  frames.forEach((f, k) => {
    const next = frames[k + 1]?.local
    const to = next ?? f.local + (k > 0 ? f.local - frames[k - 1]!.local : 1)
    for (const op of f.ops) {
      // the player's pictures are the page as it shows them, not this picture
      if (op.layer === 0 || op.sample !== undefined) continue
      const z = stretch(op.matrix)
      if (z < 1e-6) continue
      const extent = extents[op.layer] ?? page
      // the part of the layer's picture the page shows in this frame
      const seen = intersect(grow(mapRect(invert(op.matrix), page), OVERSCAN), extent)
      if (!seen) continue
      regions[op.layer] = union(regions[op.layer]!, seen)
      // text laid out from its glyphs is captured over the same part (layers.ts), at
      // twice the output size, and never as the player shows it
      if (op.glyphs !== undefined) continue
      zoom[op.layer] = Math.max(zoom[op.layer]!, z)
      shown[op.layer]!.push({ from: f.local, to, z, op })
    }
  })
  // never on screen as a picture: the part of it on the page. One that waits outside takes
  // no px: forty of them, a page each, once shrank every other layer under the page cap
  const rects = meta.layers.map((_, i) =>
    i === 0
      ? page
      : (regions[i] ??
        intersect(extents[i] ?? page, grow(page, OVERSCAN)) ?? { x: 0, y: 0, w: 0, h: 0 }),
  )
  const wanted = rects.map((r, i) => (i === 0 ? 1 : layerCap(r, scale, zoom[i]!)))
  const base = rects.map((r, i) => r.w * r.h * scale * scale * (copies[i] ?? 1))
  const total = (cap: number) =>
    base.reduce((sum, px, i) => sum + px * Math.min(wanted[i]!, cap) ** 2, 0)
  let ks = wanted
  if (total(Infinity) > PAGE_PIXELS) {
    if (total(1) <= PAGE_PIXELS) {
      // the largest zooms come down first, to a common ceiling that fits
      let lo = 1
      let hi = Math.max(...wanted)
      for (let k = 0; k < 40; k++) {
        const mid = (lo + hi) / 2
        if (total(mid) <= PAGE_PIXELS) lo = mid
        else hi = mid
      }
      ks = wanted.map((w) => Math.min(w, lo))
    } else {
      const f = Math.sqrt(PAGE_PIXELS / total(1))
      ks = wanted.map((w) => Math.min(w, 1) * f)
    }
  }
  const deep = meta.layers.map((layer, i) => {
    const out: DeepPicture[] = []
    // a clip's frames are its own; it is not captured again
    if (layer.media || layer.artwork) return out
    let held = ''
    for (const { from, to, z, op } of shown[i]!) {
      if (z <= ks[i]! * SHARP) continue
      const rect = intersect(mapRect(invert(op.matrix), grow(page, OVERSCAN)), extents[i] ?? page)
      if (!rect) continue
      const last = out.at(-1)
      const { boil } = op
      const tint = layer.recolour ? undefined : op.tint
      // while nothing the picture is taken from changes, one serves: the frame's op fades,
      // clips, filters and strokes it
      const sig = JSON.stringify([op.matrix, boil, tint])
      if (last?.to === from && sig === held) last.to = to
      else {
        out.push({ from, to, rect, scale: scale * layerCap(rect, scale, z), boil, tint })
      }
      held = sig
    }
    return out
  })
  return {
    layers: rects.map((rect, i) => ({ rect, scale: scale * ks[i]! })),
    deep,
  }
}
