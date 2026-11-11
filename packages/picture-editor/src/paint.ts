// SPDX-License-Identifier: Apache-2.0
// Brush, eraser and smudge (docs/spec/picture-editor.md, Tools): round dabs a quarter of
// the size apart along a smoothed path; a pen's pressure scales the size. A stroke never
// paints a pixel twice over (its coverage is the most any dab gave it), so opacity holds
// along overlapping dabs. The selection mask limits every dab. The brush-like paint tools
// (blur, sharpen, dodge, burn) use the same dabs with a filter of their own.
import type { TileEdit } from './history'
import type { Pixels } from './pixels'

/** the pen trails the pointer by `amount` (0–0.9) of the way each event */
export class Smoother {
  private x = NaN
  private y = NaN
  constructor(private amount: number) {}
  push(x: number, y: number): [number, number] {
    if (Number.isNaN(this.x)) {
      this.x = x
      this.y = y
    } else {
      const k = 1 - Math.min(0.9, Math.max(0, this.amount))
      this.x += (x - this.x) * k
      this.y += (y - this.y) * k
    }
    return [this.x, this.y]
  }
}

type PaintMode = 'brush' | 'eraser' | 'smudge' | 'filter'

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
  /** 0–255 a pixel, or null */
  mask?: Uint8Array | null
  /** mode 'filter': the tool's change of the pixels */
  filter?: DabFilter
}

/** dab radius for a size and a pen pressure (0–1; 1 for a mouse) */
export function dabRadius(size: number, pressure = 1): number {
  return Math.max(0.5, (size / 2) * (0.2 + 0.8 * Math.min(1, Math.max(0, pressure))))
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
    this.coverage = new Uint8Array(o.mode === 'brush' || o.mode === 'eraser' ? target.width * target.height : 0)
  }

  /** continues the stroke to (x, y) with a pressure */
  to(x: number, y: number, pressure = 1): void {
    const r = dabRadius(this.o.size, pressure)
    if (!this.last) {
      this.last = [x, y, r]
      this.dab(x, y, r)
      return
    }
    const [lx, ly, lr] = this.last
    const dist = Math.hypot(x - lx, y - ly)
    const spacing = Math.max(1, Math.min(lr, r) * 0.5)
    const steps = Math.floor(dist / spacing)
    for (let s = 1; s <= steps; s++) {
      const t = (s * spacing) / dist
      this.dab(lx + (x - lx) * t, ly + (y - ly) * t, lr + (r - lr) * t)
    }
    if (steps) {
      const t = (steps * spacing) / dist
      this.last = [lx + (x - lx) * t, ly + (y - ly) * t, lr + (r - lr) * t]
    }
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
    if (mode === 'smudge' && !this.carry) {
      // the first dab picks up the colour under it
      this.carry = new Float32Array(Math.ceil(2 * r + 2) ** 2 * 4)
      this.carrySide = Math.ceil(2 * r + 2)
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const i = (y * width + x) * 4
          const k = this.carryIndex(x - cx, y - cy)
          if (k >= 0) for (let c = 0; c < 4; c++) this.carry[k + c] = data[i + c]!
        }
      return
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
        if (mode === 'smudge') {
          const k = this.carryIndex(x - cx, y - cy)
          if (k < 0) continue
          const s = Math.min(1, Math.max(0, this.o.strength ?? 0.6)) * cov
          const carry = this.carry!
          for (let c = 0; c < 4; c++) {
            const cur = data[i + c]!
            data[i + c] = cur + (carry[k + c]! - cur) * s
            carry[k + c] = carry[k + c]! + (cur - carry[k + c]!) * (1 - s)
          }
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
  }

  private carrySide = 0
  /** where an offset from the dab centre lives in the carried colour */
  private carryIndex(dx: number, dy: number): number {
    const h = this.carrySide / 2
    const x = Math.floor(dx + h)
    const y = Math.floor(dy + h)
    if (x < 0 || y < 0 || x >= this.carrySide || y >= this.carrySide) return -1
    return (y * this.carrySide + x) * 4
  }
}
