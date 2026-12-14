// SPDX-License-Identifier: Apache-2.0
// Wet media (docs/spec/image-editor.md, Brush engine › Wet media): colour pickup (oil,
// gouache) and the watercolour wash. Pure functions over a layer's RGBA bytes, called once
// per dab by the dab engine, so tips, taper, spacing and pressure come from it unchanged.
import { bilinear } from '../paint'
import type { Pixels } from '../pixels'

/** a dab's coverage, 0–1, at offset (dx, dy) from its centre for radius r */
export type Cover = (dx: number, dy: number, r: number) => number

/** the round tip the Brush has had from the start: full inside `hardness` of the radius, then a linear falloff */
export function roundCover(hardness: number): Cover {
  const hard = Math.min(0.99, Math.max(0, hardness))
  return (dx, dy, r) => {
    const d = Math.hypot(dx, dy) / r
    return d >= 1 ? 0 : d <= hard ? 1 : (1 - d) / (1 - hard)
  }
}

/** a tiled grey paper grain anchored to the canvas, 255 a peak */
export interface Grain {
  width: number
  height: number
  data: ArrayLike<number>
}

interface WetOptions {
  color: [number, number, number]
  /** diameter in picture pixels */
  size: number
  /** 0–1 */
  opacity: number
  /** 0–1, for the default round tip */
  hardness: number
  /** the dab's shape; round with `hardness` when left out */
  cover?: Cover
  /** the selection, 0–255 a pixel, or null */
  mask?: Uint8Array | null
  /** called with a box [x0, y0, x1, y1) before any pixel in it changes (the undo tiles) */
  touch?: (x0: number, y0: number, x1: number, y1: number) => void
}

export interface MixOptions extends WetOptions {
  /** 0–1: the share of the canvas colour taken into the brush per brush diameter of way */
  pickup: number
  /** 0–1: the share of picked-up colour still in the brush after a brush diameter of way */
  wetness: number
}

export interface WashOptions extends WetOptions {
  /** 0–1 */
  edgeDarkening: number
  /** 0–1; needs `grain` */
  granulation: number
  grain?: Grain | null
}

/** which wet engine a brush's `wet` fields ask for; null: the plain brush (no medium switch, Brush engine › Wet media) */
export function wetKind(wet: { pickup?: number; edgeDarkening?: number; granulation?: number }): 'wash' | 'mix' | null {
  if ((wet.edgeDarkening ?? 0) > 0 || (wet.granulation ?? 0) > 0) return 'wash'
  return (wet.pickup ?? 0) > 0 ? 'mix' : null
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** the dab's box [x0, y0, x1, y1) on the canvas, or null when it is off the canvas */
function dabBox(p: Pixels, cx: number, cy: number, r: number): [number, number, number, number] | null {
  const x0 = Math.max(0, Math.floor(cx - r))
  const y0 = Math.max(0, Math.floor(cy - r))
  const x1 = Math.min(p.width, Math.ceil(cx + r) + 1)
  const y1 = Math.min(p.height, Math.ceil(cy + r) + 1)
  return x0 < x1 && y0 < y1 ? [x0, y0, x1, y1] : null
}

/** reads the pixel at (x, y) as it was before the stroke (TileEdit.original) */
export type Original = (x: number, y: number, out: number[]) => void

/** an Original over a copy of the layer taken now */
function snapshot(target: Pixels): Original {
  const copy = new Uint8ClampedArray(target.data)
  const w = target.width
  return (x, y, out) => {
    const i = (y * w + x) * 4
    out[0] = copy[i]!
    out[1] = copy[i + 1]!
    out[2] = copy[i + 2]!
    out[3] = copy[i + 3]!
  }
}

/**
 * The colour premultiplied by its alpha at (x, y), in pixel-centre units, bilinear and
 * clamped to the edges, into `out` at `at`. Premultiplied per tap, so a transparent
 * neighbour's RGB never bleeds in.
 */
function samplePremul(read: Original, width: number, height: number, x: number, y: number, out: Float32Array, at: number, px: number[]) {
  x = Math.min(width - 1, Math.max(0, x))
  y = Math.min(height - 1, Math.max(0, y))
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  out[at] = out[at + 1] = out[at + 2] = out[at + 3] = 0
  for (let t = 0; t < 4; t++) {
    const w = (t & 1 ? fx : 1 - fx) * (t & 2 ? fy : 1 - fy)
    if (w <= 0) continue
    read(Math.min(width - 1, x0 + (t & 1)), Math.min(height - 1, y0 + (t >> 1)), px)
    const k = (w * px[3]!) / 255
    out[at] += px[0]! * k
    out[at + 1] += px[1]! * k
    out[at + 2] += px[2]! * k
    out[at + 3] += w * px[3]!
  }
}

/**
 * Colour pickup: the brush's reservoir, a premultiplied colour per tip pixel, moves with
 * the tip. Each dab lays it down, then takes up the layer's colour under the tip as it was
 * before the stroke and thins back towards the brush's colour, both by the way travelled.
 * Reading the layer before the stroke, not the paint this stroke just laid, is what keeps
 * the pickup independent of the dab spacing: denser dabs would otherwise cover the canvas
 * with the brush's own paint before it could be picked up.
 */
export class WetMix {
  private readonly side: number
  private readonly carry: Float32Array
  private readonly under: Float32Array
  private readonly paint: [number, number, number, number]
  private readonly cover: Cover
  private readonly original: Original
  private readonly mix = new Float32Array(4)
  private readonly px = [0, 0, 0, 0]
  private last: [number, number] | null = null

  constructor(
    private target: Pixels,
    private o: MixOptions,
    /** read only inside touched boxes or untouched pixels; a copy of `target` when left out */
    original?: Original,
  ) {
    this.side = Math.ceil(Math.max(1, o.size) + 2)
    this.paint = [o.color[0], o.color[1], o.color[2], 255]
    this.carry = new Float32Array(this.side * this.side * 4)
    for (let k = 0; k < this.carry.length; k += 4) this.carry.set(this.paint, k)
    this.under = new Float32Array(this.carry.length)
    this.cover = o.cover ?? roundCover(o.hardness)
    this.original = original ?? (o.pickup > 0 ? snapshot(target) : () => {})
  }

  dab(cx: number, cy: number, r: number): void {
    const step = this.last ? Math.hypot(cx - this.last[0], cy - this.last[1]) : 0
    this.last = [cx, cy]
    const { width, height, data } = this.target
    const box = dabBox(this.target, cx, cy, r)
    if (!box) return
    const [x0, y0, x1, y1] = box
    this.o.touch?.(x0, y0, x1, y1)
    const { side, carry, under, cover, mix } = this
    const h = side / 2 - 0.5
    const reach = Math.min(h, r + 1)
    // the layer before the stroke under the reservoir's cells the dab reaches
    const j0 = Math.max(0, Math.floor(h - reach))
    const j1 = Math.min(side, Math.ceil(h + reach) + 1)
    if (this.o.pickup > 0 && step > 0)
      for (let j = j0; j < j1; j++)
        for (let i = j0; i < j1; i++)
          samplePremul(this.original, width, height, cx - h + i - 0.5, cy - h + j - 0.5, under, (j * side + i) * 4, this.px)

    const opacity = clamp01(this.o.opacity)
    const mask = this.o.mask
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const dx = x + 0.5 - cx
        const dy = y + 0.5 - cy
        let s = cover(dx, dy, r) * opacity
        const p = y * width + x
        if (mask) s *= mask[p]! / 255
        if (s <= 0) continue
        bilinear(carry, side, side, dx + h, dy + h, mix, 0)
        const i = p * 4
        const da = data[i + 3]! / 255
        const a = da + (mix[3]! / 255 - da) * s
        if (a <= 0) {
          data[i + 3] = 0
          continue
        }
        for (let c = 0; c < 3; c++) {
          const prem = data[i + c]! * da
          data[i + c] = (prem + (mix[c]! - prem) * s) / a
        }
        data[i + 3] = a * 255
      }

    // pickup and thinning by the way travelled, in brush diameters, so spacing does not matter
    const way = step / Math.max(1, 2 * r)
    const take = 1 - Math.pow(1 - clamp01(this.o.pickup), way)
    const keep = Math.pow(clamp01(this.o.wetness), way)
    if (take <= 0 && keep >= 1) return
    const paint = this.paint
    for (let j = 0; j < side; j++)
      for (let i = 0; i < side; i++) {
        const k = (j * side + i) * 4
        if (keep < 1) for (let c = 0; c < 4; c++) carry[k + c] = paint[c]! + (carry[k + c]! - paint[c]!) * keep
        if (take <= 0 || j < j0 || j >= j1 || i < j0 || i >= j1) continue
        const t = cover(i - h, j - h, r) > 0 ? take : 0
        if (t > 0) for (let c = 0; c < 4; c++) carry[k + c] = carry[k + c]! + (under[k + c]! - carry[k + c]!) * t
      }
  }
}

/**
 * The watercolour wash: the stroke's coverage map (the most any dab gave a pixel) over the
 * original pixels. Granulation from the first dab; edge darkening once, on the whole
 * footprint, in `finish` (per dab it would leave rings).
 */
export class Wash {
  /** the box the stroke has painted, [x0, y0, x1, y1) */
  box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
  private readonly coverage: Uint8Array
  /** each row's painted columns [rowStart, rowEnd) */
  private readonly rowStart: Int32Array
  private readonly rowEnd: Int32Array
  private readonly original: Original
  private readonly cover: Cover
  private readonly px = [0, 0, 0, 0]

  constructor(
    private target: Pixels,
    private o: WashOptions,
    /** read only inside touched boxes; a copy of `target` when left out */
    original?: Original,
  ) {
    this.coverage = new Uint8Array(target.width * target.height)
    this.rowStart = new Int32Array(target.height).fill(target.width)
    this.rowEnd = new Int32Array(target.height)
    this.cover = o.cover ?? roundCover(o.hardness)
    this.original = original ?? snapshot(target)
  }

  dab(cx: number, cy: number, r: number): void {
    const box = dabBox(this.target, cx, cy, r)
    if (!box) return
    const [x0, y0, x1, y1] = box
    this.o.touch?.(x0, y0, x1, y1)
    this.box = [Math.min(this.box[0], x0), Math.min(this.box[1], y0), Math.max(this.box[2], x1), Math.max(this.box[3], y1)]
    const { width } = this.target
    const mask = this.o.mask
    for (let y = y0; y < y1; y++) {
      this.rowStart[y] = Math.min(this.rowStart[y]!, x0)
      this.rowEnd[y] = Math.max(this.rowEnd[y]!, x1)
      for (let x = x0; x < x1; x++) {
        const p = y * width + x
        let c = this.cover(x + 0.5 - cx, y + 0.5 - cy, r)
        if (mask) c *= mask[p]! / 255
        const c8 = Math.round(c * 255)
        if (c8 <= this.coverage[p]!) continue
        this.coverage[p] = c8
        this.compose(p, x, y, 1)
      }
    }
  }

  /**
   * Dries the wash: darkens the footprint's border once. Done in bands of rows, each over
   * the columns its rows were painted in, so a long diagonal or zigzag stroke costs its
   * footprint, not its whole bounding box.
   */
  finish(): void {
    const edge = clamp01(this.o.edgeDarkening)
    const [, by0, , by1] = this.box
    if (!(by0 < by1) || edge <= 0) return
    const { width, height } = this.target
    const pad = Math.max(1, Math.round(0.3 * this.o.size))
    const band = 64
    for (let yb = by0; yb < by1; yb += band) {
      const ye = Math.min(by1, yb + band)
      const y0 = Math.max(0, yb - pad)
      const y1 = Math.min(height, ye + pad)
      let lo = Infinity
      let hi = -Infinity
      for (let y = y0; y < y1; y++) {
        lo = Math.min(lo, this.rowStart[y]!)
        hi = Math.max(hi, this.rowEnd[y]!)
      }
      if (!(lo < hi)) continue
      this.darken(Math.max(0, lo - pad), y0, Math.min(width, hi + pad), y1, yb, ye, pad, edge)
    }
  }

  /**
   * The edge darkening of rows [yb, ye): each painted pixel's coverage less the mean
   * coverage within `r` of it, from a summed-area table of the region [x0, x1) × [y0, y1).
   * The region reaches `r` past every painted pixel unless the canvas ends first; there the
   * window is cut to the canvas and the mean taken over what is left, so a wash running off
   * the canvas does not darken along the canvas edge.
   */
  private darken(x0: number, y0: number, x1: number, y1: number, yb: number, ye: number, r: number, edge: number): void {
    const width = this.target.width
    const coverage = this.coverage
    const w = x1 - x0
    const h = y1 - y0
    const sw = w + 1
    // at most 255 × 4 M for a whole 2000 × 2000 canvas: within an Int32
    const sat = new Int32Array(sw * (h + 1))
    for (let y = 0; y < h; y++) {
      let row = 0
      const src = (y0 + y) * width + x0
      const at = (y + 1) * sw
      for (let x = 0; x < w; x++) {
        row += coverage[src + x]!
        sat[at + x + 1] = sat[at - sw + x + 1]! + row
      }
    }
    for (let y = yb; y < ye; y++) {
      const ty = Math.max(0, y - y0 - r)
      const by = Math.min(h, y - y0 + r + 1)
      for (let x = Math.max(x0, this.rowStart[y]!); x < Math.min(x1, this.rowEnd[y]!); x++) {
        const c = coverage[y * width + x]!
        if (!c) continue
        const lx = Math.max(0, x - x0 - r)
        const rx = Math.min(w, x - x0 + r + 1)
        const sum = sat[by * sw + rx]! - sat[ty * sw + rx]! - sat[by * sw + lx]! + sat[ty * sw + lx]!
        const rise = (2 * edge * (c - sum / ((rx - lx) * (by - ty)))) / 255
        // the inside (density 1) already shows the plain wash the dabs drew; 1/512 of
        // density is under a byte's step at any opacity
        if (rise < 1 / 512) continue
        this.compose(y * width + x, x, y, 1 + rise)
      }
    }
  }

  /** the original pixel `p` with the wash over it at the stroke's coverage × `density` × the grain */
  private compose(p: number, x: number, y: number, density: number): void {
    const { color, opacity, granulation, grain } = this.o
    if (grain && granulation > 0) {
      const g = grain.data[(y % grain.height) * grain.width + (x % grain.width)]! / 255
      density *= Math.max(0, 1 + clamp01(granulation) * (1 - 2 * g))
    }
    const alpha = Math.min(1, clamp01(opacity) * (this.coverage[p]! / 255) * density)
    const i = p * 4
    const src = this.px
    this.original(x, y, src)
    const data = this.target.data
    const ab = src[3]! / 255
    const ao = alpha + ab * (1 - alpha)
    if (ao <= 0) {
      data[i] = src[0]!
      data[i + 1] = src[1]!
      data[i + 2] = src[2]!
      data[i + 3] = 0
      return
    }
    for (let c = 0; c < 3; c++) {
      const s = color[c]! / 255
      const back = src[c]! / 255
      // W3C compositing: the multiply blend weighted by the backdrop's alpha, then source-over
      const blended = (1 - ab) * s + ab * back * s
      data[i + c] = ((alpha * blended + ab * back * (1 - alpha)) / ao) * 255
    }
    data[i + 3] = ao * 255
  }
}
