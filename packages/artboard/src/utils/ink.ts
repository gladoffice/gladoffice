// SPDX-License-Identifier: Apache-2.0
/**
 * Ink (docs/spec/parity/slides-replacement.md, rows 101–103): a pen or highlighter
 * stroke becomes a stroke-only shape (`ink: true`) whose path runs through the stroke's
 * points, so it exports, prints and saves like any shape. The eraser removes the ink
 * strokes it touches.
 */
import { t } from '../i18n'
import type { ShapeElement } from '../types'

interface Point {
  x: number
  y: number
}

/** A pen, as PowerPoint's Draw tab offers them. */
export interface Pen {
  kind: 'pen' | 'highlighter'
  color: string
  /** stroke width in page px */
  width: number
}

export const penOpacity = (pen: Pen): number => (pen.kind === 'highlighter' ? 0.45 : 1)

/** Ramer–Douglas–Peucker: the points that keep the stroke within `tolerance` px. */
export function simplify(points: Point[], tolerance: number): Point[] {
  if (points.length < 3) return points.slice()
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack: Array<[number, number]> = [[0, points.length - 1]]
  while (stack.length) {
    const [from, to] = stack.pop()!
    let worst = -1
    let index = -1
    for (let i = from + 1; i < to; i++) {
      const d = segmentDistance(points[i]!, points[from]!, points[to]!)
      if (d > worst) {
        worst = d
        index = i
      }
    }
    if (worst > tolerance) {
      keep[index] = 1
      stack.push([from, index], [index, to])
    }
  }
  return points.filter((_, i) => keep[i])
}

function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = dx * dx + dy * dy
  const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length)) : 0
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

/**
 * The shape for a stroke drawn through `points` (page px): its box is the points' bounds,
 * its path the points in the shape's 0–100 view box.
 */
export function inkShape(points: Point[], pen: Pen): Partial<ShapeElement> {
  const kept = simplify(points, 0.6)
  const xs = kept.map((p) => p.x)
  const ys = kept.map((p) => p.y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  // a dot or a straight stroke still needs a box to draw in
  const width = Math.max(1, Math.max(...xs) - x)
  const height = Math.max(1, Math.max(...ys) - y)
  const n = (v: number) => Math.round(v * 100) / 100
  const at = (p: Point) => `${n(((p.x - x) / width) * 100)} ${n(((p.y - y) / height) * 100)}`
  const path =
    kept.length === 1
      ? `M${at(kept[0]!)}L${at(kept[0]!)}`
      : `M${at(kept[0]!)}` +
        kept
          .slice(1)
          .map((p) => `L${at(p)}`)
          .join('')
  return {
    shapeId: 'rect',
    ink: true,
    name: pen.kind === 'highlighter' ? 'Highlighter' : 'Ink',
    x: n(x),
    y: n(y),
    width: n(width),
    height: n(height),
    rotation: 0,
    path,
    fill: 'none',
    stroke: pen.color,
    strokeWidth: pen.width,
    strokeCap: 'round',
    opacity: penOpacity(pen),
  }
}

/** A slide show's stroke (`M` and `L` in page px) as a shape. */
export function strokeShape(d: string, pen: Pen): Partial<ShapeElement> {
  const xy = d.match(/-?\d+/g)!.map(Number)
  return inkShape(
    xy.flatMap((x, i) => (i % 2 ? [] : [{ x, y: xy[i + 1]! }])),
    pen,
  )
}

/** The stroke's points back in page px (paths `inkShape` wrote: M and L only). */
export function inkPoints(el: Pick<ShapeElement, 'x' | 'y' | 'width' | 'height' | 'path'>) {
  const values = (el.path ?? '').match(/-?\d+(\.\d+)?/g)?.map(Number) ?? []
  const points: Point[] = []
  for (let i = 0; i + 1 < values.length; i += 2)
    points.push({
      x: el.x + (values[i]! / 100) * el.width,
      y: el.y + (values[i + 1]! / 100) * el.height,
    })
  return points
}

/** Whether a pointer at `point` with an eraser `radius` (page px) touches the stroke. */
export function touchesInk(el: ShapeElement, point: Point, radius: number): boolean {
  if (!el.ink) return false
  const pts = inkPoints(el)
  const reach = radius + el.strokeWidth / 2
  if (pts.length === 1) return Math.hypot(pts[0]!.x - point.x, pts[0]!.y - point.y) <= reach
  for (let i = 1; i < pts.length; i++)
    if (segmentDistance(point, pts[i - 1]!, pts[i]!) <= reach) return true
  return false
}

/** PowerPoint's Draw tab: three pens and two highlighters, ready to pick. */
export const READY_PENS: Pen[] = [
  { kind: 'pen', color: '#000000', width: 4 },
  { kind: 'pen', color: '#c00000', width: 4 },
  { kind: 'pen', color: '#0070c0', width: 4 },
  { kind: 'highlighter', color: '#ffff00', width: 24 },
  { kind: 'highlighter', color: '#00b050', width: 24 },
]

/** The ten colours a pen can take, with their names (translation keys). */
export const PEN_COLORS = [
  { color: '#000000', name: 'Black' },
  { color: '#ffffff', name: 'White' },
  { color: '#7f7f7f', name: 'Gray' },
  { color: '#c00000', name: 'Dark red' },
  { color: '#ff0000', name: 'Red' },
  { color: '#ffc000', name: 'Orange' },
  { color: '#ffff00', name: 'Yellow' },
  { color: '#00b050', name: 'Green' },
  { color: '#0070c0', name: 'Blue' },
  { color: '#7030a0', name: 'Purple' },
]

/** Pen widths (four) and highlighter widths (three), in page px. */
export const PEN_WIDTHS = [1, 2, 4, 7]
export const HIGHLIGHTER_WIDTHS = [12, 24, 36]

/** A width's name in the Draw panel and command search: "Thickness 4 px" */
export const penWidthName = (width: number): string => t('Thickness {width} px', { width })
