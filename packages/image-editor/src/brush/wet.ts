// SPDX-License-Identifier: Apache-2.0
// Wet media (docs/spec/image-editor.md, Brush engine › Wet media): colour pickup (oil,
// gouache) and the watercolour wash. Pure functions over a layer's RGBA bytes, called once
// per dab by the dab engine, so tips, taper, spacing and pressure come from it unchanged.
import type { Pixels } from '../pixels'

/** the colour at (x, y) of a `width` × `height` RGBA buffer, bilinear and clamped to its edges, into `out` at `at` (the smudge's and the pickup's carried colour) */
export function bilinear(
  src: ArrayLike<number>,
  width: number,
  height: number,
  x: number,
  y: number,
  out: Float32Array,
  at: number,
): void {
  x = Math.min(width - 1, Math.max(0, x))
  y = Math.min(height - 1, Math.max(0, y))
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  const a = (y0 * width + x0) * 4
  const b = (y0 * width + Math.min(width - 1, x0 + 1)) * 4
  const c = (Math.min(height - 1, y0 + 1) * width + x0) * 4
  const d = (Math.min(height - 1, y0 + 1) * width + Math.min(width - 1, x0 + 1)) * 4
  for (let k = 0; k < 4; k++) {
    const top = src[a + k]! + (src[b + k]! - src[a + k]!) * fx
    out[at + k] = top + (src[c + k]! + (src[d + k]! - src[c + k]!) * fx - top) * fy
  }
}

/**
 * a dab's coverage, 0–1, at offset (dx, dy) from its centre for radius r; (px, py) is how far
 * the tip stands from the dab's centre, so the paper read stays under the pixel
 */
type Cover = (dx: number, dy: number, r: number, px?: number, py?: number) => number

/** the round tip the Brush has had from the start: full inside `hardness` of the radius, then a linear falloff */
function roundCover(hardness: number): Cover {
  const hard = Math.min(0.99, Math.max(0, hardness))
  return (dx, dy, r) => {
    // sqrt, not Math.hypot: this runs for every pixel of every dab, and hypot is several times slower
    const d = Math.sqrt(dx * dx + dy * dy) / r
    return d >= 1 ? 0 : d <= hard ? 1 : (1 - d) / (1 - hard)
  }
}

/** a tiled grey paper grain anchored to the canvas, 255 a peak */
export interface Grain {
  width: number
  height: number
  data: ArrayLike<number>
}

/** reads the layer as it was before the stroke: row `y` from `x0` to `x1` (exclusive), RGBA, into `out` from 0 (TileEdit.originalRow) */
export type Original = (x0: number, x1: number, y: number, out: Uint8ClampedArray) => void

/** an Original over a copy of the layer taken now */
function snapshot(target: Pixels): Original {
  const copy = new Uint8ClampedArray(target.data)
  const w = target.width
  return (x0, x1, y, out) => out.set(copy.subarray((y * w + x0) * 4, (y * w + x1) * 4))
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

interface MixOptions extends WetOptions {
  /** 0–1: the share of the canvas colour taken into the brush per brush diameter of way */
  pickup: number
  /** 0–1: the share of picked-up colour still in the brush after a brush diameter of way */
  wetness: number
}

interface WashOptions extends WetOptions {
  /** 0–1 */
  edgeDarkening: number
  /** 0–1; needs `grain` */
  granulation: number
  grain?: Grain | null
}

/** which wet engine a brush's `wet` fields ask for; null: the plain brush (no medium switch, Brush engine › Wet media) */
export function wetKind(wet: {
  pickup?: number
  edgeDarkening?: number
  granulation?: number
}): 'wash' | 'mix' | null {
  if ((wet.edgeDarkening ?? 0) > 0 || (wet.granulation ?? 0) > 0) return 'wash'
  return (wet.pickup ?? 0) > 0 ? 'mix' : null
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** the most a granulating wash's density moves with the grain, either way */
const GRANULE = 0.3

/** the most places a pickup dab lays its paint from along its way (WetMix.dab) */
const SUBSTEPS = 2

/** a rate per brush diameter for a share left after one diameter; capped, so 0 left means nearly all gone in a small step */
const rate = (left: number) => -Math.log(Math.max(1e-4, Math.min(1, left)))

/** the dab's box [x0, y0, x1, y1) on the canvas, or null when it is off the canvas */
function dabBox(
  p: Pixels,
  cx: number,
  cy: number,
  r: number,
): [number, number, number, number] | null {
  const x0 = Math.max(0, Math.floor(cx - r))
  const y0 = Math.max(0, Math.floor(cy - r))
  const x1 = Math.min(p.width, Math.ceil(cx + r) + 1)
  const y1 = Math.min(p.height, Math.ceil(cy + r) + 1)
  return x0 < x1 && y0 < y1 ? [x0, y0, x1, y1] : null
}

/**
 * Colour pickup: the brush's reservoir, a premultiplied colour per tip pixel, moves with
 * the tip. Each dab lays it down, then moves each covered reservoir pixel towards the
 * layer's colour under it (as it was before the stroke, selected pixels only) and every
 * reservoir pixel back towards the brush's colour. Both are rates per way travelled,
 * solved exactly over the dab's step, so the dab spacing does not change the result.
 */
export class WetMix {
  private readonly side: number
  private readonly carry: Float32Array
  private readonly paint: [number, number, number, number]
  private readonly cover: Cover
  private readonly original: Original
  private readonly mix = new Float32Array(4)
  private readonly under = new Float32Array(4)
  private row = new Uint8ClampedArray(0)
  /** the layer before the stroke under the dab, premultiplied, and its selection share */
  private patch = new Float32Array(0)
  private patchSel = new Float32Array(0)
  private last: [number, number] | null = null

  constructor(
    private target: Pixels,
    private o: MixOptions,
    /** a copy of `target` when left out */
    original?: Original,
  ) {
    this.side = Math.ceil(Math.max(1, o.size) + 2)
    this.paint = [o.color[0], o.color[1], o.color[2], 255]
    this.carry = new Float32Array(this.side * this.side * 4)
    for (let k = 0; k < this.carry.length; k += 4) this.carry.set(this.paint, k)
    this.cover = o.cover ?? roundCover(o.hardness)
    this.original = original ?? (o.pickup > 0 ? snapshot(target) : () => {})
  }

  /** a dab reaching `r` px from (cx, cy); `radius` is the brush's own (a turned tip reaches further), which sets the rates per way */
  dab(cx: number, cy: number, r: number, radius = r): void {
    const step = this.last ? Math.hypot(cx - this.last[0], cy - this.last[1]) : 0
    // a dab lays paint for the way since the last one, at the full share every quarter of
    // the radius: a bitmap tip's dabs, far closer, would each repaint the band and leave
    // the edge of every dab as a tick across the stroke
    const lay = this.last ? Math.min(1, step / Math.max(0.5, radius / 4)) : 1
    // and it lays it from two places along that way when the way is over half a pixel: a
    // part of the tip a few dabs wide (the palette knife's thin edge) would otherwise be
    // under two dabs at one pixel and three at the next, a periodic tick (four places
    // measured no smoother, at twice the cost)
    const n = lay < 1 ? Math.min(SUBSTEPS, Math.ceil(step * 2)) : 1
    const ux = step ? (cx - this.last![0]) / step : 0
    const uy = step ? (cy - this.last![1]) / step : 0
    this.last = [cx, cy]
    const { width, data } = this.target
    const box = dabBox(this.target, cx, cy, r)
    if (!box) return
    const [x0, y0, x1, y1] = box
    this.o.touch?.(x0, y0, x1, y1)
    const { side, carry, cover, mix } = this
    const h = side / 2 - 0.5
    const opacity = clamp01(this.o.opacity)
    const mask = this.o.mask
    const k = lay < 1 ? lay / n : 1
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const p = y * width + x
        const sel = mask ? mask[p]! / 255 : 1
        if (sel <= 0) continue
        const i = p * 4
        let a = data[i + 3]! / 255
        let r0 = data[i]! * a
        let g0 = data[i + 1]! * a
        let b0 = data[i + 2]! * a
        let laid = false
        for (let j = 0; j < n; j++) {
          // the places end at the dab itself: a single one is the dab
          const t = (step * (j + 1 - n)) / n
          const dx = x + 0.5 - cx - ux * t
          const dy = y + 0.5 - cy - uy * t
          let s = cover(dx, dy, r, ux * t, uy * t) * opacity * sel
          if (s <= 0) continue
          if (k < 1) s = 1 - Math.pow(1 - Math.min(s, 0.999), k)
          bilinear(carry, side, side, dx + h, dy + h, mix, 0)
          laid = true
          a += (mix[3]! / 255 - a) * s
          r0 += (mix[0]! - r0) * s
          g0 += (mix[1]! - g0) * s
          b0 += (mix[2]! - b0) * s
        }
        if (!laid) continue
        if (a <= 0) {
          data[i + 3] = 0
          continue
        }
        data[i] = r0 / a
        data[i + 1] = g0 / a
        data[i + 2] = b0 / a
        data[i + 3] = a * 255
      }
    const way = step / Math.max(1, 2 * radius)
    if (way > 0) this.soak(cx, cy, r, way)
  }

  /**
   * The reservoir over a way of `way` brush diameters. A covered pixel C moves towards both
   * the layer's colour U (rate lp) and the paint P (rate lw); exactly, towards their
   * balance E = (lp·U + lw·P) / (lp + lw) by the share 1 − e^−(lp+lw)·way. Uncovered pixels
   * only thin back towards P.
   */
  private soak(cx: number, cy: number, r: number, way: number): void {
    const { side, carry, paint, cover, under } = this
    const h = side / 2 - 0.5
    const lp = this.o.pickup > 0 ? rate(1 - this.o.pickup) : 0
    const lw = rate(this.o.wetness)
    const thin = Math.exp(-lw * way)
    const full = Math.exp(-(lp + lw) * way)
    const reach = Math.min(h, r + 1)
    const j0 = Math.max(0, Math.floor(h - reach))
    const j1 = Math.min(side, Math.ceil(h + reach) + 1)
    // cell i sits at canvas x = cx - h + i; its sample, in pixel-centre units, 0.5 less
    const ox = cx - h - 0.5
    const oy = cy - h - 0.5
    const patch =
      lp > 0
        ? this.readPatch(
            Math.floor(ox + j0),
            Math.floor(oy + j0),
            Math.floor(ox + j1 - 1) + 2,
            Math.floor(oy + j1 - 1) + 2,
          )
        : null
    for (let j = 0; j < side; j++)
      for (let i = 0; i < side; i++) {
        const k = (j * side + i) * 4
        let sel = 0
        if (patch && j >= j0 && j < j1 && i >= j0 && i < j1 && cover(i - h, j - h, r) > 0)
          sel = this.sample(patch, ox + i, oy + j)
        const lu = lp * sel
        if (lu <= 0) {
          if (thin < 1)
            for (let c = 0; c < 4; c++)
              carry[k + c] = paint[c]! + (carry[k + c]! - paint[c]!) * thin
          continue
        }
        const total = lu + lw
        const f = sel === 1 ? full : Math.exp(-total * way)
        for (let c = 0; c < 4; c++) {
          const e = (lu * under[c]! + lw * paint[c]!) / total
          carry[k + c] = e + (carry[k + c]! - e) * f
        }
      }
  }

  private px0 = 0
  private py0 = 0
  private pw = 0
  private ph = 0

  /** the layer before the stroke over [x0, x1) × [y0, y1), clamped to the canvas, premultiplied, read a row at a time */
  private readPatch(x0: number, y0: number, x1: number, y1: number): Float32Array {
    const { width, height } = this.target
    x0 = Math.max(0, x0)
    y0 = Math.max(0, y0)
    x1 = Math.min(width, x1)
    y1 = Math.min(height, y1)
    const w = Math.max(0, x1 - x0)
    const hgt = Math.max(0, y1 - y0)
    this.px0 = x0
    this.py0 = y0
    this.pw = w
    this.ph = hgt
    if (this.patch.length < w * hgt * 4) {
      this.patch = new Float32Array(w * hgt * 4)
      this.patchSel = new Float32Array(w * hgt)
    }
    if (this.row.length < w * 4) this.row = new Uint8ClampedArray(w * 4)
    const { patch, patchSel, row } = this
    const mask = this.o.mask
    for (let y = 0; y < hgt; y++) {
      this.original(x0, x1, y0 + y, row)
      for (let x = 0; x < w; x++) {
        const a = row[x * 4 + 3]! / 255
        const o = (y * w + x) * 4
        patch[o] = row[x * 4]! * a
        patch[o + 1] = row[x * 4 + 1]! * a
        patch[o + 2] = row[x * 4 + 2]! * a
        patch[o + 3] = row[x * 4 + 3]!
        patchSel[y * w + x] = mask ? mask[(y0 + y) * width + x0 + x]! / 255 : 1
      }
    }
    return patch
  }

  /**
   * The patch's premultiplied colour at canvas (x, y) in pixel-centre units, bilinear over
   * the selected taps only, into `under`; returns the selected share of the taps (0: none).
   */
  private sample(patch: Float32Array, x: number, y: number): number {
    const { pw, ph, patchSel, under } = this
    if (!pw || !ph) return 0
    x = Math.min(pw - 1, Math.max(0, x - this.px0))
    y = Math.min(ph - 1, Math.max(0, y - this.py0))
    const xa = Math.floor(x)
    const ya = Math.floor(y)
    const fx = x - xa
    const fy = y - ya
    under[0] = under[1] = under[2] = under[3] = 0
    let sel = 0
    for (let t = 0; t < 4; t++) {
      const q = Math.min(ph - 1, ya + (t >> 1)) * pw + Math.min(pw - 1, xa + (t & 1))
      const w = (t & 1 ? fx : 1 - fx) * (t & 2 ? fy : 1 - fy) * patchSel[q]!
      if (w <= 0) continue
      sel += w
      for (let c = 0; c < 4; c++) under[c] = under[c]! + patch[q * 4 + c]! * w
    }
    if (sel > 0) for (let c = 0; c < 4; c++) under[c] = under[c]! / sel
    return sel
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
  private readonly row: Uint8ClampedArray

  constructor(
    private target: Pixels,
    private o: WashOptions,
    /** read only inside touched boxes; a copy of `target` when left out */
    original?: Original,
  ) {
    this.coverage = new Uint8Array(target.width * target.height)
    this.rowStart = new Int32Array(target.height).fill(target.width)
    this.rowEnd = new Int32Array(target.height)
    this.row = new Uint8ClampedArray(target.width * 4)
    this.cover = o.cover ?? roundCover(o.hardness)
    this.original = original ?? snapshot(target)
  }

  dab(cx: number, cy: number, r: number): void {
    const box = dabBox(this.target, cx, cy, r)
    if (!box) return
    const [x0, y0, x1, y1] = box
    this.o.touch?.(x0, y0, x1, y1)
    this.box = [
      Math.min(this.box[0], x0),
      Math.min(this.box[1], y0),
      Math.max(this.box[2], x1),
      Math.max(this.box[3], y1),
    ]
    const { width } = this.target
    const mask = this.o.mask
    for (let y = y0; y < y1; y++) {
      this.rowStart[y] = Math.min(this.rowStart[y]!, x0)
      this.rowEnd[y] = Math.max(this.rowEnd[y]!, x1)
      let read = false
      for (let x = x0; x < x1; x++) {
        const p = y * width + x
        let c = this.cover(x + 0.5 - cx, y + 0.5 - cy, r)
        if (mask) c *= mask[p]! / 255
        const c8 = Math.round(c * 255)
        if (c8 <= this.coverage[p]!) continue
        this.coverage[p] = c8
        if (!read) {
          this.original(x0, x1, y, this.row)
          read = true
        }
        this.compose(p, x, y, 1, (x - x0) * 4)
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
  private darken(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    yb: number,
    ye: number,
    r: number,
    edge: number,
  ): void {
    const width = this.target.width
    const coverage = this.coverage
    const w = x1 - x0
    const h = y1 - y0
    const sw = w + 1
    // a band's sum is at most 255 × its area (8192 × (64 + 2 × 90) px at the size limits): within an Int32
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
      const start = Math.max(x0, this.rowStart[y]!)
      const end = Math.min(x1, this.rowEnd[y]!)
      let read = false
      for (let x = start; x < end; x++) {
        const c = coverage[y * width + x]!
        if (!c) continue
        const lx = Math.max(0, x - x0 - r)
        const rx = Math.min(w, x - x0 + r + 1)
        const sum =
          sat[by * sw + rx]! - sat[ty * sw + rx]! - sat[by * sw + lx]! + sat[ty * sw + lx]!
        // relative to the pixel's own coverage, so a wash laid at a low flow dries to as
        // dark a rim, for its depth, as a full one
        const rise = (2 * edge * (c - sum / ((rx - lx) * (by - ty)))) / c
        // the inside (density 1) already shows the plain wash the dabs drew; 1/512 of
        // density is under a byte's step at any opacity
        if (rise < 1 / 512) continue
        if (!read) {
          this.original(start, end, y, this.row)
          read = true
        }
        this.compose(y * width + x, x, y, 1 + rise, (x - start) * 4)
      }
    }
  }

  /** pixel `p` from its original (`this.row` at `at`) with the wash over it at the stroke's coverage × `density` × the grain */
  private compose(p: number, x: number, y: number, density: number, at: number): void {
    const { color, opacity, granulation, grain } = this.o
    if (grain && granulation > 0) {
      const g = grain.data[(y % grain.height) * grain.width + (x % grain.width)]! / 255
      // half the grain's range at most: at full strength the paper's cells read as a sponge
      density *= 1 + GRANULE * clamp01(granulation) * (1 - 2 * g)
    }
    const alpha = Math.min(1, clamp01(opacity) * (this.coverage[p]! / 255) * density)
    const i = p * 4
    const src = this.row
    const data = this.target.data
    const ab = src[at + 3]! / 255
    const ao = alpha + ab * (1 - alpha)
    if (ao <= 0) {
      data[i] = src[at]!
      data[i + 1] = src[at + 1]!
      data[i + 2] = src[at + 2]!
      data[i + 3] = 0
      return
    }
    for (let c = 0; c < 3; c++) {
      const s = color[c]! / 255
      const back = src[at + c]! / 255
      // W3C compositing: the multiply blend weighted by the backdrop's alpha, then source-over
      const blended = (1 - ab) * s + ab * back * s
      data[i + c] = ((alpha * blended + ab * back * (1 - alpha)) / ao) * 255
    }
    data[i + 3] = ao * 255
  }
}
