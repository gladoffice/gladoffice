// SPDX-License-Identifier: Apache-2.0
// Brush, eraser and smudge (docs/spec/image-editor.md, Tools): round dabs a quarter of
// the size apart along a smoothed path; a pen's pressure scales the size. A stroke never
// paints a pixel twice over (its coverage is the most any dab gave it), so opacity holds
// along overlapping dabs. The selection mask limits every dab. The brush-like paint tools
// (blur, sharpen, dodge, burn) use the same dabs with a filter of their own.
import type { TileEdit } from './history'
import type { Pixels } from './pixels'

/** the string's length in screen pixels per unit of smoothing (90 %: 54 px) */
export const STRING_PX = 60

/**
 * Smoothing (docs/spec/image-editor.md, Tools › Smoothing): the pen hangs on a string behind
 * the pointer. Inside the string's radius the pointer moves alone; past it the pen is pulled
 * along at the radius. `amount` 0–0.9 sets the radius, `amount` × STRING_PX screen pixels,
 * which is `zoom` times fewer picture pixels. The string starts slack: its radius is at most
 * half the way the pointer has travelled, so the pen moves from the first move; `end` gives
 * the pointer's last point for the pen to catch up with on release.
 */
export class Smoother {
  private x = NaN
  private y = NaN
  /** the pointer's last point and pressure */
  private last: [number, number, number] = [NaN, NaN, 1]
  /** the way the pointer has travelled since the press */
  private travelled = 0
  private readonly radius: number
  constructor(amount: number, zoom = 1) {
    this.radius = (Math.min(0.9, Math.max(0, amount)) * STRING_PX) / Math.max(1e-6, zoom)
  }
  push(x: number, y: number, pressure = 1): [number, number] {
    const [lx, ly] = this.last
    this.last = [x, y, pressure]
    if (Number.isNaN(this.x)) {
      this.x = x
      this.y = y
      return [x, y]
    }
    this.travelled += Math.hypot(x - lx, y - ly)
    const radius = Math.min(this.radius, this.travelled / 2)
    const d = Math.hypot(x - this.x, y - this.y)
    if (d > radius) {
      const k = (d - radius) / d
      this.x += (x - this.x) * k
      this.y += (y - this.y) * k
    }
    return [this.x, this.y]
  }
  /** the pointer's last point and pressure when the pen trails it (the stroke's catch-up on release), else null */
  end(): [number, number, number] | null {
    const [x, y] = this.last
    // NaN before the first point: no catch-up
    return this.x - x || this.y - y ? this.last : null
  }
}

type PaintMode = 'brush' | 'eraser' | 'smudge' | 'filter'

/** the smudge's Finger painting option (its checkbox loads with the warp pack): each stroke starts with the foreground colour */
export const smudgeFeel = { finger: false }

/** what a brush-like tool does to the pixels under each dab (mode 'filter') */
export interface DabFilter {
  /** before a dab changes the box [x0, y0, x1, y1) */
  start?(x0: number, y0: number, x1: number, y1: number): void
  /** changes pixel `p` (y · width + x) by `cov`: the dab's falloff × the selection × opacity, 0–1 */
  pixel(p: number, x: number, y: number, cov: number): void
}

interface PaintOptions {
  mode: PaintMode
  /** diameter in picture pixels */
  size: number
  /** 0–1 */
  opacity: number
  /** 0–1: the share of the radius at full strength */
  hardness: number
  color: [number, number, number]
  /** smudge: how much colour the stroke carries along, 0–1 */
  strength?: number
  /** smudge: start with `color` (Finger painting); `smudgeFeel.finger` by default */
  finger?: boolean
  /** 0–255 a pixel, or null */
  mask?: Uint8Array | null
  /** mode 'filter': the tool's change of the pixels */
  filter?: DabFilter
}

/** dab radius for a size and a pen pressure (0–1; 1 for a mouse) */
export function dabRadius(size: number, pressure = 1): number {
  return Math.max(0.5, (size / 2) * (0.2 + 0.8 * Math.min(1, Math.max(0, pressure))))
}

/**
 * The dabs from `last` (x, y, radius; null: a new run, one dab at the point) to (x, y) with
 * radius `r`, `share` of the smaller radius apart; returns the last dab, the next run's start.
 */
export function dabsTo(
  last: [number, number, number] | null,
  x: number,
  y: number,
  r: number,
  share: number,
  dab: (x: number, y: number, r: number) => void,
): [number, number, number] {
  if (!last) {
    dab(x, y, r)
    return [x, y, r]
  }
  const [lx, ly, lr] = last
  const dist = Math.hypot(x - lx, y - ly)
  const spacing = Math.max(1, Math.min(lr, r) * share)
  const steps = Math.floor(dist / spacing)
  for (let s = 1; s <= steps; s++) {
    const t = (s * spacing) / dist
    dab(lx + (x - lx) * t, ly + (y - ly) * t, lr + (r - lr) * t)
  }
  if (!steps) return last
  const t = (steps * spacing) / dist
  return [lx + (x - lx) * t, ly + (y - ly) * t, lr + (r - lr) * t]
}

export class Stroke {
  private last: [number, number, number] | null = null
  private coverage: Uint8Array
  private carry: Float32Array | null = null
  private px = [0, 0, 0, 0]
  /** the box the stroke has painted, [x0, y0, x1, y1) */
  box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]

  constructor(
    private target: Pixels,
    private edit: TileEdit,
    private o: PaintOptions,
  ) {
    this.coverage = new Uint8Array(
      o.mode === 'brush' || o.mode === 'eraser' ? target.width * target.height : 0,
    )
  }

  /** lifts the pen: the next point starts a new run of dabs (no line from the last one), the coverage kept */
  lift(): void {
    this.last = null
  }

  /** continues the stroke to (x, y) with a pressure */
  to(x: number, y: number, pressure = 1): void {
    // dabs a quarter of the size apart, the smudge's an eighth
    this.last = dabsTo(
      this.last,
      x,
      y,
      dabRadius(this.o.size, pressure),
      this.o.mode === 'smudge' ? 0.25 : 0.5,
      (cx, cy, r) => this.dab(cx, cy, r),
    )
  }

  private dab(cx: number, cy: number, r: number): void {
    const { width, height, data } = this.target
    const x0 = Math.max(0, Math.floor(cx - r))
    const y0 = Math.max(0, Math.floor(cy - r))
    const x1 = Math.min(width, Math.ceil(cx + r) + 1)
    const y1 = Math.min(height, Math.ceil(cy + r) + 1)
    if (x0 >= x1 || y0 >= y1) return
    this.edit.touch(x0, y0, x1, y1)
    this.box = [
      Math.min(this.box[0], x0),
      Math.min(this.box[1], y0),
      Math.max(this.box[2], x1),
      Math.max(this.box[3], y1),
    ]
    const { mode, opacity, color, mask } = this.o
    const hard = Math.min(0.99, Math.max(0, this.o.hardness))
    const filter = mode === 'filter' ? this.o.filter! : null
    filter?.start?.(x0, y0, x1, y1)
    let under: Float32Array | null = null
    if (mode === 'smudge') {
      // the picture under the carried colour's cells, sampled at their sub-pixel places
      const side = (this.carrySide ||= Math.ceil(2 * r + 2))
      const h = side / 2 - 0.5
      under = new Float32Array(side * side * 4)
      for (let j = 0; j < side; j++)
        for (let i = 0; i < side; i++)
          bilinear(
            data,
            width,
            height,
            cx - h + i - 0.5,
            cy - h + j - 0.5,
            under,
            (j * side + i) * 4,
          )
      if (!this.carry) {
        // the first dab picks up the colour under it (or, finger painting, the foreground colour)
        this.carry = under
        if (!(this.o.finger ?? smudgeFeel.finger)) return
        this.carry = new Float32Array(under.length)
        for (let k = 0; k < under.length; k += 4) this.carry.set([...color, 255], k)
      }
    }
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r
        if (d >= 1) continue
        let cov = d <= hard ? 1 : (1 - d) / (1 - hard)
        const p = y * width + x
        if (mask) cov *= mask[p]! / 255
        if (cov <= 0) continue
        if (filter) {
          filter.pixel(p, x, y, cov * opacity)
          continue
        }
        const i = p * 4
        if (under) {
          // the carried colour at this pixel's sub-pixel place
          const side = this.carrySide
          const h = side / 2 - 0.5
          bilinear(this.carry!, side, side, x + 0.5 - cx + h, y + 0.5 - cy + h, this.mix, 0)
          const s = Math.min(1, Math.max(0, this.o.strength ?? 0.6)) * cov
          for (let c = 0; c < 4; c++) data[i + c] = data[i + c]! + (this.mix[c]! - data[i + c]!) * s
          continue
        }
        const c8 = Math.round(cov * 255)
        if (c8 <= this.coverage[p]!) continue
        this.coverage[p] = c8
        const a = (c8 / 255) * opacity
        const px = this.px
        this.edit.original(x, y, px)
        if (mode === 'eraser') {
          data[i] = px[0]!
          data[i + 1] = px[1]!
          data[i + 2] = px[2]!
          data[i + 3] = px[3]! * (1 - a)
        } else {
          const da = px[3]! / 255
          const oa = a + da * (1 - a)
          for (let c = 0; c < 3; c++) data[i + c] = (color[c]! * a + px[c]! * da * (1 - a)) / oa
          data[i + 3] = oa * 255
        }
      }
    if (!under) return
    // the carried colour takes up what was under it, as much as the dab did not leave behind
    const carry = this.carry!
    const side = this.carrySide
    const h = side / 2 - 0.5
    const s = Math.min(1, Math.max(0, this.o.strength ?? 0.6))
    for (let j = 0; j < side; j++)
      for (let i = 0; i < side; i++) {
        const d = Math.hypot(i - h, j - h) / r
        if (d >= 1) continue
        const k = s * (d <= hard ? 1 : (1 - d) / (1 - hard))
        for (let c = (j * side + i) * 4, e = c + 4; c < e; c++)
          carry[c] = carry[c]! + (under[c]! - carry[c]!) * (1 - k)
      }
  }

  private carrySide = 0
  private mix = new Float32Array(4)
}

/** the colour at (x, y) of a `width` × `height` RGBA buffer, bilinear and clamped to its edges, into `out` at `at` */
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
