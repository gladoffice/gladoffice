// SPDX-License-Identifier: Apache-2.0
/**
 * Partial ellipses and rectangle corner radii (docs/spec/svg-editor.md, Shape handles).
 * DOM-free: the canvas, the exports, the importer and the AI ops share these.
 */
import { cleanNumber } from './geometry'
import type { ArcType, EllipseNode, RectNode, Vec2 } from './types'

export const ARC_TYPES: readonly ArcType[] = ['slice', 'arc', 'chord']

/**
 * An angle in degrees brought into [0, 360), to the file's six decimals: an arc closer to
 * whole than that is the whole ellipse, on the canvas as in the file.
 */
export function normalizeDegrees(degrees: number): number {
  const value = Number((((degrees % 360) + 360) % 360).toFixed(6))
  return value >= 360 ? 0 : value
}

/** An ellipse that is drawn as an arc, a slice or a chord. */
export type PartialEllipse = EllipseNode & { startAngle: number; endAngle: number }

export function isPartialEllipse(node: { type: string }): node is PartialEllipse {
  const ellipse = node as EllipseNode
  return (
    node.type === 'ellipse' &&
    typeof ellipse.startAngle === 'number' &&
    typeof ellipse.endAngle === 'number' &&
    normalizeDegrees(ellipse.startAngle) !== normalizeDegrees(ellipse.endAngle)
  )
}

/**
 * The arc fields of an ellipse for these angles: equal angles (after normalising) make the
 * whole ellipse, whose three fields are all absent (`undefined`, so a patch clears them).
 */
export function arcFields(
  startAngle: number,
  endAngle: number,
  arcType: ArcType = 'slice',
): Pick<EllipseNode, 'startAngle' | 'endAngle' | 'arcType'> {
  const start = normalizeDegrees(startAngle)
  const end = normalizeDegrees(endAngle)
  if (start === end) return { startAngle: undefined, endAngle: undefined, arcType: undefined }
  return { startAngle: start, endAngle: end, arcType }
}

/** The point at `degrees` on an ellipse of radii rx, ry around the origin. */
export function ellipsePoint(rx: number, ry: number, degrees: number): Vec2 {
  const radians = (degrees * Math.PI) / 180
  return { x: cleanNumber(rx * Math.cos(radians)), y: cleanNumber(ry * Math.sin(radians)) }
}

/** The clockwise sweep from start to end, in (0, 360). */
export function arcSweep(node: PartialEllipse): number {
  return normalizeDegrees(node.endAngle - node.startAngle)
}

/**
 * The outline of a partial ellipse around `offset` (its centre): `M` the start, two `A`s
 * (each half the sweep, so a nearly whole arc never has ends that meet when rounded) to the
 * end, then `L` to the centre and `Z` for a slice, `Z` for a chord, nothing for an arc.
 */
export function arcPathData(node: PartialEllipse, offset: Vec2 = { x: 0, y: 0 }): string {
  const n = (value: number) => String(cleanNumber(value))
  const at = (point: Vec2) => `${n(point.x + offset.x)} ${n(point.y + offset.y)}`
  const point = (degrees: number) => at(ellipsePoint(node.rx, node.ry, degrees))
  const middle = node.startAngle + arcSweep(node) / 2
  const half = `A ${n(node.rx)} ${n(node.ry)} 0 0 1`
  const arc = `M ${point(node.startAngle)} ${half} ${point(middle)} ${half} ${point(node.endAngle)}`
  const type = node.arcType ?? 'slice'
  if (type === 'slice') return `${arc} L ${at({ x: 0, y: 0 })} Z`
  return type === 'chord' ? `${arc} Z` : arc
}

/**
 * Points whose box, once mapped by `linear` (the linear part of the layer's matrix; none:
 * its own axes), is the partial ellipse's box: its ends, the outline's extremes along the
 * mapped x and y that the sweep passes, and the centre of a slice.
 */
export function arcHull(
  node: PartialEllipse,
  linear: { a: number; b: number; c: number; d: number } = { a: 1, b: 0, c: 0, d: 1 },
): Vec2[] {
  const sweep = arcSweep(node)
  const points = [node.startAngle, node.startAngle + sweep]
  // where the mapped outline turns in x (and in y): its derivative there is 0
  const degrees = (y: number, x: number) => (Math.atan2(y, x) * 180) / Math.PI
  const turns = [
    degrees(linear.c * node.ry, linear.a * node.rx),
    degrees(linear.d * node.ry, linear.b * node.rx),
  ]
  for (const turn of turns)
    for (const extreme of [turn, turn + 180]) {
      const along = normalizeDegrees(extreme - node.startAngle)
      if (along > 0 && along < sweep) points.push(node.startAngle + along)
    }
  const hull = points.map((angle) => ellipsePoint(node.rx, node.ry, angle))
  return (node.arcType ?? 'slice') === 'slice' ? [...hull, { x: 0, y: 0 }] : hull
}

/**
 * The corner radii a rectangle is drawn with, as SVG draws them: an absent `ry` equals `rx`,
 * each is at most half its side, and either one at 0 leaves the corners square.
 */
export function rectRadii(node: Pick<RectNode, 'width' | 'height' | 'rx' | 'ry'>): {
  rx: number
  ry: number
} {
  const rx = Math.max(0, Math.min(node.rx, node.width / 2))
  const ry = Math.max(0, Math.min(node.ry ?? node.rx, node.height / 2))
  return rx > 0 && ry > 0 ? { rx, ry } : { rx: 0, ry: 0 }
}
