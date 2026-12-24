// SPDX-License-Identifier: Apache-2.0
// The retouch brushes' stroke (docs/spec/image-editor.md, Paint tools: the brush-like
// tools share the brush's dabs, smoothing and pen pressure): round dabs a quarter of the
// size apart along the smoothed path, the size scaled by the pen's pressure, limited by
// the selection. Each pixel's coverage is the most any dab gave it; `paint` hears of every
// rise, so a stroke never paints a pixel twice over.
import { Smoother } from '../../paint'
import type { ToolPointer } from '../context'

type Box = [number, number, number, number]

/** dab radius for a size and a pen pressure (0–1; 1 for a mouse): DYNAMICS's Pressure › Size (../../stroke.ts), linear from 20 % */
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

/** what a stroke reads of the editor: the picture's size and selection, the brush (a ToolContext has them) */
interface DabsContext {
  doc: { width: number; height: number; selection: Uint8Array | null }
  brush: { size: number; hardness: number; smoothing: number }
  /** the view's zoom sets the smoothing string's length in picture pixels (none: 1, the agent's) */
  view?: { zoom: number }
}

export class Dabs {
  /** 0–255 a pixel: how much of it the stroke covers (a soft mask) */
  readonly coverage: Uint8Array
  /** the box the dabs reached, [x0, y0, x1, y1) */
  box: Box = [Infinity, Infinity, -Infinity, -Infinity]
  /** every dab as x, y, radius */
  readonly trail: number[] = []
  private last: [number, number, number] | null = null
  private smoother: Smoother
  private size: number
  private hard: number
  private mask: Uint8Array | null
  private width: number
  private height: number

  constructor(
    ctx: DabsContext,
    /** called when the pixel's coverage rises to `c` (1–255), after `touch` of its dab */
    private paint: (x: number, y: number, c: number) => void = () => {},
    /** a dab's box, before any of its pixels changes */
    private touch: (x0: number, y0: number, x1: number, y1: number) => void = () => {},
    hardness = ctx.brush.hardness / 100,
  ) {
    const { doc, brush } = ctx
    this.width = doc.width
    this.height = doc.height
    this.coverage = new Uint8Array(doc.width * doc.height)
    this.smoother = new Smoother(brush.smoothing / 100, ctx.view?.zoom)
    this.size = brush.size
    this.hard = Math.min(0.99, Math.max(0, hardness))
    this.mask = doc.selection
  }

  /** continues the stroke through the pointer's positions */
  follow(p: Pick<ToolPointer, 'points'>): void {
    for (const q of p.points) {
      const [x, y] = this.smoother.push(q.x, q.y, q.pressure)
      this.to(x, y, q.pressure)
    }
  }

  /** lifts the pen (the agent's path, which has no smoothing): the next point starts a new run of dabs, the coverage kept */
  lift(): void {
    this.last = null
  }

  /** ends the stroke: the pen catches up with the pointer (Smoothing) */
  end(): void {
    const end = this.smoother.end()
    if (end) this.to(...end)
  }

  private to(x: number, y: number, pressure: number): void {
    this.last = dabsTo(this.last, x, y, dabRadius(this.size, pressure), 0.5, (cx, cy, r) =>
      this.dab(cx, cy, r),
    )
  }

  private dab(cx: number, cy: number, r: number): void {
    const { width, height, mask, hard, coverage } = this
    const x0 = Math.max(0, Math.floor(cx - r))
    const y0 = Math.max(0, Math.floor(cy - r))
    const x1 = Math.min(width, Math.ceil(cx + r) + 1)
    const y1 = Math.min(height, Math.ceil(cy + r) + 1)
    if (x0 >= x1 || y0 >= y1) return
    this.touch(x0, y0, x1, y1)
    const b = this.box
    this.box = [Math.min(b[0], x0), Math.min(b[1], y0), Math.max(b[2], x1), Math.max(b[3], y1)]
    this.trail.push(cx, cy, r)
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r
        if (d >= 1) continue
        const q = y * width + x
        const c = Math.round((d <= hard ? 1 : (1 - d) / (1 - hard)) * (mask ? mask[q]! : 255))
        if (c <= coverage[q]!) continue
        coverage[q] = c
        this.paint(x, y, c)
      }
  }
}
