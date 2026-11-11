// SPDX-License-Identifier: Apache-2.0
// Shapes (docs/spec/picture-editor.md, Paint tools): a drag draws a rectangle, rounded
// rectangle, ellipse, polygon, star, line or arrow in the dragged box as antialiased pixels
// in the foreground colour, filled or outlined; Shift keeps the box square (a line or arrow:
// to multiples of 45°). Every shape is a polygon filled by one rasteriser.
import { fillSelected, lassoMask } from '../selection'
import type { ToolContext, ToolFactory, ToolHandler } from './context'
import ShapeOptions from './paint/ShapeOptions.svelte'
import { boxOf, dragTool, snap45, square, type Point } from './paint/drag'

export type ShapeKind = 'shapeRect' | 'shapeRounded' | 'shapeEllipse' | 'shapePolygon' | 'shapeStar' | 'shapeLine' | 'shapeArrow'
export const SHAPES: readonly ShapeKind[] = ['shapeRect', 'shapeRounded', 'shapeEllipse', 'shapePolygon', 'shapeStar', 'shapeLine', 'shapeArrow']

export interface ShapeState {
  /** Outline instead of Fill */
  outline: boolean
  /** the outline's width, or the line's and the arrow's, 1–100 px */
  width: number
  /** the rounded rectangle's corner radius */
  radius: number
  /** the polygon's sides, 3–12 */
  sides: number
  /** the star's points, 3–12 */
  points: number
}
export interface ShapeHandler extends ToolHandler {
  kind: ShapeKind
  state: ShapeState
}

/** whether the shape is a line (Width only, no Fill or Outline) */
export const isLine = (kind: ShapeKind) => kind === 'shapeLine' || kind === 'shapeArrow'

/** a regular polygon (a star: every other corner at half the radius), its first corner at the top */
function regular(n: number, star: boolean): Point[] {
  const count = star ? n * 2 : n
  return Array.from({ length: count }, (_, k) => {
    const angle = -Math.PI / 2 + (k * 2 * Math.PI) / count
    const r = star && k % 2 ? 0.5 : 1
    return [Math.cos(angle) * r, Math.sin(angle) * r]
  })
}

/** the shape's outline as a polygon in picture pixels, for a drag from a to b; empty when too small */
export function shapeOutline(kind: ShapeKind, s: ShapeState, a: Point, b: Point): Point[] {
  if (isLine(kind)) {
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const len = Math.hypot(dx, dy)
    if (len < 0.5) return []
    const at = (along: number, across: number): Point => [
      a[0] + (dx * along - dy * across) / len,
      a[1] + (dy * along + dx * across) / len,
    ]
    const hw = s.width / 2
    if (kind === 'shapeLine') return [at(0, -hw), at(len, -hw), at(len, hw), at(0, hw)]
    // the head: three widths long and three wide, at the end
    const base = Math.max(0, len - 3 * s.width)
    const head = 1.5 * s.width
    return [at(0, -hw), at(base, -hw), at(base, -head), at(len, 0), at(base, head), at(base, hw), at(0, hw)]
  }
  const x0 = Math.min(a[0], b[0])
  const y0 = Math.min(a[1], b[1])
  const w = Math.abs(b[0] - a[0])
  const h = Math.abs(b[1] - a[1])
  if (w < 0.5 || h < 0.5) return []
  if (kind === 'shapeRounded') {
    const r = Math.min(Math.max(0, s.radius), w / 2, h / 2)
    const steps = Math.min(64, Math.max(4, Math.ceil(r)))
    const corners: [number, number, number][] = [
      [x0 + w - r, y0 + r, -Math.PI / 2],
      [x0 + w - r, y0 + h - r, 0],
      [x0 + r, y0 + h - r, Math.PI / 2],
      [x0 + r, y0 + r, Math.PI],
    ]
    return corners.flatMap(([cx, cy, from]) =>
      Array.from({ length: steps + 1 }, (_, k): Point => {
        const angle = from + (k * Math.PI) / 2 / steps
        return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]
      }),
    )
  }
  // a unit shape, stretched so that its box is the dragged one
  const unit: Point[] =
    kind === 'shapeRect'
      ? [[0, 0], [1, 0], [1, 1], [0, 1]]
      : kind === 'shapeEllipse'
        ? regular(Math.min(512, Math.max(24, 4 * Math.ceil((w + h) / 2))), false)
        : regular(Math.min(12, Math.max(3, Math.round(kind === 'shapeStar' ? s.points : s.sides))), kind === 'shapeStar')
  const xs = unit.map((q) => q[0])
  const ys = unit.map((q) => q[1])
  const [ux, uy] = [Math.min(...xs), Math.min(...ys)]
  const [uw, uh] = [Math.max(...xs) - ux, Math.max(...ys) - uy]
  return unit.map(([x, y]) => [x0 + ((x - ux) / uw) * w, y0 + ((y - uy) / uh) * h])
}

/**
 * The polygon's coverage, 0–255 a pixel: its inside (antialiased), or with `outline` the band
 * of that width inside its edge.
 */
export function rasterise(width: number, height: number, polygon: readonly Point[], outline = 0): Uint8Array {
  const fill = lassoMask(width, height, polygon)
  if (!outline) return fill
  const band = new Uint8Array(fill.length)
  polygon.forEach(([ax, ay], i) => {
    const [bx, by] = polygon[(i + 1) % polygon.length]!
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy || 1
    const [x0, y0, x1, y1] = boxOf([[ax, ay], [bx, by]], outline + 1, width, height)
    for (let y = y0!; y < y1!; y++)
      for (let x = x0!; x < x1!; x++) {
        // the distance from the pixel's centre to the edge
        const t = Math.min(1, Math.max(0, ((x + 0.5 - ax) * dx + (y + 0.5 - ay) * dy) / len2))
        const d = Math.hypot(x + 0.5 - ax - t * dx, y + 0.5 - ay - t * dy)
        const q = y * width + x
        band[q] = Math.max(band[q]!, Math.round(Math.min(1, Math.max(0, outline - d + 0.5)) * 255))
      }
  })
  for (let q = 0; q < band.length; q++) band[q] = Math.min(band[q]!, fill[q]!)
  return band
}

/** the shape options, shared by the seven shapes of one editor */
const options = new WeakMap<ToolContext, ShapeState>()

export function shape(kind: ShapeKind): ToolFactory {
  return (ctx): ShapeHandler => {
    let s = options.get(ctx)
    if (!s) {
      const made = $state<ShapeState>({ outline: false, width: 4, radius: 16, sides: 5, points: 5 })
      options.set(ctx, (s = made))
    }
    const done = (a: Point, b: Point) => {
      const polygon = shapeOutline(kind, s, a, b)
      if (polygon.length < 3) return
      const { doc } = ctx
      const mask = rasterise(doc.width, doc.height, polygon, !isLine(kind) && s.outline ? s.width : 0)
      if (doc.selection) for (let q = 0; q < mask.length; q++) mask[q] = Math.round((mask[q]! * doc.selection[q]!) / 255)
      doc.edit(kind, (pixels) => fillSelected(pixels, mask, ctx.rgb('foreground')), undefined, boxOf(polygon, 1, doc.width, doc.height))
    }
    return {
      kind,
      state: s,
      options: ShapeOptions,
      ...dragTool(ctx, {
        end: (a, b, shift) => (!shift ? b : isLine(kind) ? snap45(a, b) : square(a, b)),
        outline: (a, b) => shapeOutline(kind, s, a, b),
        closed: true,
        done,
      }),
    }
  }
}
