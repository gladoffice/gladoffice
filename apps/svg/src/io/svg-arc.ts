// SPDX-License-Identifier: Apache-2.0
/**
 * A partial ellipse in the file: a plain `<path>` with its parameters in data attributes,
 * like Inkscape's `sodipodi:type="arc"`, and a rectangle's corner radii
 * (docs/spec/svg-editor.md, Shape handles).
 */
import { ARC_TYPES, arcFields, arcHull, arcPathData, type PartialEllipse } from '../model/arc'
import { boundsFromPoints, type BBox } from '../model/geometry'
import type { ArcType, EllipseNode, RectNode, Vec2 } from '../model/types'
import { formatSvgNumber } from './svg-serialization'

/** `start end type`: the angles in degrees and the arc type. */
export const ARC_ATTR = 'data-gladoffice-arc'
const CENTRE_X = 'data-gladoffice-cx'
const CENTRE_Y = 'data-gladoffice-cy'
const RADIUS_X = 'data-gladoffice-rx'
const RADIUS_Y = 'data-gladoffice-ry'

/** Every attribute an arc path carries besides its paint. */
export const ARC_ATTRIBUTES = new Set([ARC_ATTR, CENTRE_X, CENTRE_Y, RADIUS_X, RADIUS_Y])

// a function, not an alias: this module and the serializer import each other
function n(value: number): string {
  return formatSvgNumber(value)
}

/**
 * The attributes of a partial ellipse's `<path>`, its centre at `offset`. The outline is
 * drawn from the values as written, so the importer draws the very same `d` from them.
 */
export function arcAttributes(node: PartialEllipse, offset: Vec2): Record<string, string> {
  const written = (value: number) => Number(n(value))
  const arc: PartialEllipse = {
    ...node,
    rx: written(node.rx),
    ry: written(node.ry),
    startAngle: written(node.startAngle),
    endAngle: written(node.endAngle),
  }
  const centre = { x: written(offset.x), y: written(offset.y) }
  return {
    d: arcPathData(arc, centre),
    [ARC_ATTR]: `${n(arc.startAngle)} ${n(arc.endAngle)} ${node.arcType ?? 'slice'}`,
    ...(centre.x !== 0 ? { [CENTRE_X]: n(centre.x) } : {}),
    ...(centre.y !== 0 ? { [CENTRE_Y]: n(centre.y) } : {}),
    [RADIUS_X]: n(arc.rx),
    [RADIUS_Y]: n(arc.ry),
  }
}

/** CSS px (user units) in one of each physical unit. */
const PX: Record<string, number> = {
  px: 1,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  pt: 96 / 72,
  pc: 16,
}
const LENGTH = /^([-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?)(%|[a-z]*)$/i

export function fixedLength(value: string | undefined): number {
  const match = LENGTH.exec(value?.trim() ?? '')
  return match ? Number(match[1]) * (PX[match[2]!.toLowerCase() || 'px'] ?? NaN) : NaN
}

/**
 * A length such as a `<rect>`'s `rx` or a `stroke-width` in user units, NaN when it is no
 * CSS length: a percentage is of the viewport's width, height or normalised diagonal
 * (`sqrt((w² + h²) / 2)`), as SVG resolves it; a physical or font unit is converted, `em`
 * and `ex` at `fontSize` (the initial 16 px where none is given: a corner radius rarely has one).
 */
export function viewportLength(
  value: string,
  viewport: { width: number; height: number; fontSize?: number },
  axis: 'x' | 'y' | 'diagonal',
): number {
  const match = LENGTH.exec(value.trim())
  if (!match) return Number.NaN
  const unit = match[2]!.toLowerCase()
  const { width, height, fontSize = 16 } = viewport
  const percent =
    axis === 'x' ? width : axis === 'y' ? height : Math.sqrt((width ** 2 + height ** 2) / 2)
  const font: Record<string, number> = { em: fontSize, ex: fontSize / 2, rem: 16 }
  const scale =
    unit === '%' ? percent / 100 : unit === '' ? 1 : (PX[unit] ?? font[unit] ?? Number.NaN)
  return Number(match[1]) * scale
}

/** `rx` unless 0, and `ry` only where it differs from `rx` (an absent `ry` equals it). */
export function rectRadiusAttributes(node: RectNode): { rx?: string; ry?: string } {
  const ry = node.ry !== undefined && n(node.ry) !== n(node.rx) ? n(node.ry) : undefined
  return { rx: node.rx === 0 && ry === undefined ? undefined : n(node.rx), ry }
}

/** A finite number written in an attribute, or null. */
function attributeNumber(element: Element, name: string, fallback?: number): number | null {
  const value = element.getAttribute(name)
  if (value === null) return fallback ?? null
  const number = Number(value)
  return value.trim() !== '' && Number.isFinite(number) ? number : null
}

/**
 * The ellipse a `<path>` with arc data stands for: its centre and its fields, or null when
 * the data is missing or malformed, or the path's `d` is not exactly the one the data gives
 * (the path was edited elsewhere and opens as a path).
 */
export function arcFromPath(element: Element): {
  centre: Vec2
  ellipse: Pick<EllipseNode, 'rx' | 'ry'> & PartialArc
  /** its own box, around the centre */
  bounds: BBox
} | null {
  if (!element.hasAttribute(ARC_ATTR)) return null
  const [start, end, type, ...rest] = (element.getAttribute(ARC_ATTR) ?? '').trim().split(/\s+/)
  if (rest.length > 0 || !ARC_TYPES.includes(type as ArcType)) return null
  const startAngle = Number(start)
  const endAngle = Number(end)
  const cx = attributeNumber(element, CENTRE_X, 0)
  const cy = attributeNumber(element, CENTRE_Y, 0)
  const rx = attributeNumber(element, RADIUS_X)
  const ry = attributeNumber(element, RADIUS_Y)
  if (cx === null || cy === null || rx === null || ry === null || rx < 0 || ry < 0) return null
  if (!Number.isFinite(startAngle) || !Number.isFinite(endAngle)) return null
  const fields = arcFields(startAngle, endAngle, type as ArcType)
  if (fields.startAngle === undefined) return null
  const ellipse = { rx, ry, ...fields } as Pick<EllipseNode, 'rx' | 'ry'> & PartialArc
  const centre = { x: cx, y: cy }
  const arc = { ...ellipse, type: 'ellipse' } as PartialEllipse
  if (!sameData(element.getAttribute('d') ?? '', arcPathData(arc, centre))) return null
  return { centre, ellipse, bounds: boundsFromPoints(arcHull(arc)) }
}

type PartialArc = Required<Pick<EllipseNode, 'startAngle' | 'endAngle' | 'arcType'>>

/** The same path data apart from spacing. */
function sameData(a: string, b: string): boolean {
  const tidy = (value: string) => value.replace(/[\s,]+/g, ' ').trim()
  return tidy(a) === tidy(b)
}
