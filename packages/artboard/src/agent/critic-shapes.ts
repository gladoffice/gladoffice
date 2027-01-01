// SPDX-License-Identifier: Apache-2.0
import { shapeGeometry } from '../data/shapes'
import type { LineElement, ShapeElement } from '../types'
import { absoluteCommands } from '../utils/pathCommands'
import { clipPoly, corners, polyArea, polyHolds, turned, type Pt } from '../utils/polygon'
import { area, intersect, type Item, type TextInfo } from './critic-base'
import type { Box } from './critic-types'

/** a box inside another, give or take a pixel */
export const inside = (a: Box, b: Box) =>
  a[0] >= b[0] - 1 &&
  a[1] >= b[1] - 1 &&
  a[0] + a[2] <= b[0] + b[2] + 1 &&
  a[1] + a[3] <= b[1] + b[3] + 1

export const ELLIPSES = /^(ellipse|circle|oval|ring)$/i

/** the polylines a line element draws: a plain line through its box's centre, a connector between its corners */
export function linePaths(it: Item): Pt[][] {
  const el = it.el as LineElement
  const [x, y, w, h] = it.box
  const cx = x + w / 2
  const cy = y + h / 2
  const c = el.connector
  if (!c)
    return [
      turned(
        [
          [x, cy],
          [x + w, cy],
        ],
        el.rotation ?? 0,
        cx,
        cy,
      ),
    ]
  const x0 = c.flipH ? x + w : x
  const x1 = c.flipH ? x : x + w
  const y0 = c.flipV ? y + h : y
  const y1 = c.flipV ? y : y + h
  const path: Pt[] =
    c.kind === 'straight'
      ? [
          [x0, y0],
          [x1, y1],
        ]
      : c.vertical
        ? [
            [x0, y0],
            [x0, cy],
            [x1, cy],
            [x1, y1],
          ]
        : [
            [x0, y0],
            [cx, y0],
            [cx, y1],
            [x1, y1],
          ]
  return [turned(path, el.rotation ?? 0, cx, cy)]
}

/** a shape's outline as polylines: a rectangle's four sides, an ellipse's curve; undefined for other outlines */
export function outlinePaths(it: Item): Pt[][] | undefined {
  const el = it.el as ShapeElement
  const [x, y, w, h] = it.box
  const cx = x + w / 2
  const cy = y + h / 2
  if (el.path) return undefined
  if (ELLIPSES.test(el.shapeId)) {
    const pts: Pt[] = []
    for (let k = 0; k <= 96; k++) {
      const a = (k / 96) * 2 * Math.PI
      pts.push([cx + (w / 2) * Math.cos(a), cy + (h / 2) * Math.sin(a)])
    }
    return [turned(pts, el.rotation ?? 0, cx, cy)]
  }
  if (RECT_SHAPES.test(el.shapeId))
    return [
      turned(
        [
          [x, y],
          [x + w, y],
          [x + w, y + h],
          [x, y + h],
          [x, y],
        ],
        el.rotation ?? 0,
        cx,
        cy,
      ),
    ]
  return undefined
}

/** an axis-aligned ellipse in a box and a box: [touch, holds the whole box] */
export function ellipseVsBox(e: Box, b: Box): [boolean, boolean] {
  const rx = e[2] / 2
  const ry = e[3] / 2
  const cx = e[0] + rx
  const cy = e[1] + ry
  const d = (x: number, y: number) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2
  const nx = Math.min(Math.max(cx, b[0]), b[0] + b[2])
  const ny = Math.min(Math.max(cy, b[1]), b[1] + b[3])
  const corners = [
    d(b[0], b[1]),
    d(b[0] + b[2], b[1]),
    d(b[0], b[1] + b[3]),
    d(b[0] + b[2], b[1] + b[3]),
  ]
  return [d(nx, ny) < 1, corners.every((v) => v <= 1)]
}

/** how far a shape is turned against a text in degrees, 0 when it draws upright (a half turn draws its box again) */
export function tilt(it: Item, against: number): number {
  const a = (((it.angle - against) % 180) + 180) % 180
  return Math.min(a, 180 - a) > 0.5 ? it.angle - against : 0
}

/**
 * A turned shape's area as a convex polygon on the page: an ellipse by its curve, a rectangle
 * by its box, another outline by the middle 70 % of its box (`core`) or its box, turned by `deg`.
 */
export function turnedPoly(it: Item, deg: number, core: boolean): Pt[] {
  const el = it.el
  const [x, y, w, h] = it.box
  const cx = x + w / 2
  const cy = y + h / 2
  if (el.type === 'shape' && ELLIPSES.test(el.shapeId) && !el.path) {
    const pts: Pt[] = []
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * 2 * Math.PI
      pts.push([cx + (w / 2) * Math.cos(a), cy + (h / 2) * Math.sin(a)])
    }
    return turned(pts, deg, cx, cy)
  }
  return turned(corners(core ? paintedCore(it) : it.box), deg, cx, cy)
}

/** the outline a shape draws (a 0-100 viewBox stretched over its box) as closed polygons on the page */
export function pathPolys(el: ShapeElement, b: Box): Pt[][] {
  const polys: Pt[][] = []
  let cur: Pt[] = []
  const at = (x: number, y: number): Pt => [
    b[0] + ((el.flipH ? 100 - x : x) / 100) * b[2],
    b[1] + ((el.flipV ? 100 - y : y) / 100) * b[3],
  ]
  for (const c of absoluteCommands(shapeGeometry(el).d)) {
    const last = cur.at(-1)
    if (c.op === 'M') {
      if (cur.length > 2) polys.push(cur)
      cur = [at(c.pts[0]!, c.pts[1]!)]
    } else if (c.op === 'L') cur.push(at(c.pts[0]!, c.pts[1]!))
    else if ((c.op === 'C' || c.op === 'Q') && last) {
      // the curve through its control points, sampled
      const ctrl: Pt[] = [last]
      for (let i = 0; i < c.pts.length; i += 2) ctrl.push(at(c.pts[i]!, c.pts[i + 1]!))
      for (let k = 1; k <= 8; k++) {
        let pts = ctrl
        const u = k / 8
        while (pts.length > 1)
          pts = pts
            .slice(1)
            .map(
              (p, i) =>
                [pts[i]![0] + (p[0] - pts[i]![0]) * u, pts[i]![1] + (p[1] - pts[i]![1]) * u] as Pt,
            )
        cur.push(pts[0]!)
      }
    } else if (c.op === 'Z') {
      if (cur.length > 2) polys.push(cur)
      cur = []
    }
  }
  if (cur.length > 2) polys.push(cur)
  return polys
}

/** the share of a box inside outlines (even-odd), sampled on a grid */
export function pathShare(polys: Pt[][], b: Box): number {
  let n = 0
  let hit = 0
  for (let i = 0; i < 12; i++)
    for (let j = 0; j < 5; j++) {
      const x = b[0] + ((i + 0.5) / 12) * b[2]
      const y = b[1] + ((j + 0.5) / 5) * b[3]
      let inside = false
      for (const poly of polys)
        for (let k = 0, m = poly.length - 1; k < poly.length; m = k++) {
          const [xk, yk] = poly[k]!
          const [xm, ym] = poly[m]!
          if (yk > y !== ym > y && x < ((xm - xk) * (y - yk)) / (ym - yk) + xk) inside = !inside
        }
      n++
      if (inside) hit++
    }
  return hit / n
}

/**
 * A filled shape behind a text that holds it: its box (an ellipse by its curve) contains the
 * glyphs or the text's own box give or take a quarter of the text size across and a tenth up
 * and down (estimated glyphs run a little wide), or the text is centred on it as its label (centre in the shape's middle third, half its glyphs or
 * more on it). A dot under part of a label, a band the text runs off are not held.
 */
export function holdsText(it: Item, glyphs: Box, t: TextInfo): boolean {
  const [x, y, w, h] = it.box
  const tx = 0.25 * t.maxSize
  const ty = 0.1 * t.maxSize
  const shrink = (b: Box): Box => [
    b[0] + tx,
    b[1] + ty,
    Math.max(1, b[2] - 2 * tx),
    Math.max(1, b[3] - 2 * ty),
  ]
  const el = it.el
  const deg = tilt(it, t.item.angle)
  if (deg) {
    // turned: its turned outline holds the text (a level text's corners may poke out of a
    // tilted card by a little: nine tenths of its glyphs on it), or the text sits on its middle third
    const poly = turnedPoly(it, deg, false)
    if (polyHolds(poly, shrink(glyphs)) || polyHolds(poly, shrink(t.item.box))) return true
    if (polyArea(clipPoly(poly, glyphs)) >= 0.9 * area(glyphs)) return true
    const [gx, gy] = turned(
      [[glyphs[0] + glyphs[2] / 2, glyphs[1] + glyphs[3] / 2]],
      -deg,
      x + w / 2,
      y + h / 2,
    )[0]!
    return (
      Math.abs(gx - (x + w / 2)) <= w / 6 &&
      Math.abs(gy - (y + h / 2)) <= h / 6 &&
      polyArea(clipPoly(poly, glyphs)) >= 0.5 * area(glyphs)
    )
  }
  const ellipse = el.type === 'shape' && ELLIPSES.test(el.shapeId) && !el.path
  const holds = (b: Box) =>
    ellipse ? ellipseVsBox(it.box, shrink(b))[1] : inside(shrink(b), it.box)
  if (holds(glyphs) || holds(t.item.box)) return true
  const gx = glyphs[0] + glyphs[2] / 2
  const gy = glyphs[1] + glyphs[3] / 2
  return (
    Math.abs(gx - (x + w / 2)) <= w / 6 &&
    Math.abs(gy - (y + h / 2)) <= h / 6 &&
    area(intersect(it.box, glyphs)) >= 0.5 * area(glyphs)
  )
}

/** a stroke this opaque reads as a line (round 24: a 15 % grey curve behind a title) */
export const STROKE_SEEN = 0.12

export const RECT_SHAPES = /^(rect|round|snip|square|frame)/i

/**
 * Where an item surely paints: a rectangle fills its box, a ticket its box but for the
 * notches, a pill its straight span between the round ends at full height; any other outline
 * (an ellipse, a preset, a freeform path) only near the middle of its box.
 */
export function paintedCore(it: Item): Box {
  const el = it.el
  const [x, y, w, h] = it.box
  if (el.type !== 'shape' || (RECT_SHAPES.test(el.shapeId) && !el.path)) return it.box
  if (!el.path && el.shapeId === 'ticket') return it.box
  if (!el.path && el.shapeId === 'pill') {
    const r = Math.min(w, h) / 2
    return w >= h ? [x + 0.3 * r, y, w - 0.6 * r, h] : [x, y + 0.3 * r, w, h - 0.6 * r]
  }
  return [x + w * 0.15, y + h * 0.15, w * 0.7, h * 0.7]
}
