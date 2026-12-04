// SPDX-License-Identifier: Apache-2.0
/**
 * Partial ellipses and rectangle corner radii (docs/spec/svg-editor.md, Shape handles).
 * DOM-free: the canvas, the exports, the importer and the AI ops share these.
 */
import { cleanNumber } from './geometry'
import type { ArcType, EllipseNode, RectNode, Vec2 } from './types'

export const ARC_TYPES: readonly ArcType[] = ['slice', 'arc', 'chord']

/** An angle in degrees brought into [0, 360). */
export function normalizeDegrees(degrees: number): number {
  const value = cleanNumber(((degrees % 360) + 360) % 360)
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
 * The outline of a partial ellipse around `offset` (its centre): `M` the start, `A` to the
 * end, then `L` to the centre and `Z` for a slice, `Z` for a chord, nothing for an arc.
 */
export function arcPathData(node: PartialEllipse, offset: Vec2 = { x: 0, y: 0 }): string {
  const n = (value: number) => String(cleanNumber(value))
  const at = (point: Vec2) => `${n(point.x + offset.x)} ${n(point.y + offset.y)}`
  const start = ellipsePoint(node.rx, node.ry, node.startAngle)
  const end = ellipsePoint(node.rx, node.ry, node.endAngle)
  const large = arcSweep(node) > 180 ? 1 : 0
  const arc = `M ${at(start)} A ${n(node.rx)} ${n(node.ry)} 0 ${large} 1 ${at(end)}`
  const type = node.arcType ?? 'slice'
  if (type === 'slice') return `${arc} L ${at({ x: 0, y: 0 })} Z`
  return type === 'chord' ? `${arc} Z` : arc
}

/**
 * Points whose box is the partial ellipse's own box: its ends, the outline's extremes the
 * sweep passes (0°, 90°, 180°, 270°) and the centre of a slice.
 */
export function arcHull(node: PartialEllipse): Vec2[] {
  const sweep = arcSweep(node)
  const points = [node.startAngle, node.startAngle + sweep]
  for (const extreme of [0, 90, 180, 270, 360, 450, 540, 630])
    if (extreme > node.startAngle && extreme < node.startAngle + sweep) points.push(extreme)
  const hull = points.map((degrees) => ellipsePoint(node.rx, node.ry, degrees))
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
