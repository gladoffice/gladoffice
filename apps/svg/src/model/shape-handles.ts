// SPDX-License-Identifier: Apache-2.0
/**
 * The rectangle's and the ellipse's own handles (docs/spec/svg-editor.md, Shape handles),
 * in the shape's own coordinates: where they are and what a drag on one does. DOM-free;
 * the canvas gesture (`hooks/ShapeHandles.svelte.ts`) puts them on screen.
 */
import { arcFields, ellipsePoint, isPartialEllipse } from './arc'
import { compensateTransformForAnchor } from './geometry'
import type { AnimTrack, EllipseNode, RectNode, SceneNode, Transform, Vec2 } from './types'

export type ShapeHandleName =
  | 'rect-origin'
  | 'rect-size'
  | 'rect-rx'
  | 'rect-ry'
  | 'ellipse-rx'
  | 'ellipse-ry'
  | 'arc-start'
  | 'arc-end'

export interface ShapeHandle {
  name: ShapeHandleName
  /** squares change the size, circles the rounding or the arc */
  kind: 'square' | 'circle'
  /** where it is drawn, in the shape's own coordinates */
  point: Vec2
  /**
   * where its value is (own coordinates): a drag moves this by the pointer's move, so a
   * press alone changes nothing; differs from `point` for a rounding handle kept in from
   * the corner
   */
  value: Vec2
}

/** What a handle drag changes; it fits a node props patch. */
export interface ShapePatch {
  width?: number
  height?: number
  rx?: number
  ry?: number
  startAngle?: number
  endAngle?: number
  arcType?: EllipseNode['arcType']
  transform?: Partial<Transform>
}

export type HandledShape = RectNode | EllipseNode

export function isHandledShape(node: SceneNode | undefined): node is HandledShape {
  return node?.type === 'rect' || node?.type === 'ellipse'
}

/** Smallest side of a rectangle and smallest radius of an ellipse a handle leaves. */
const MIN_SIDE = 1
const MIN_RADIUS = 0.5
const SNAP_DEGREES = 15

/** A rectangle's radii as its handles show them: each within half its side. */
function shownRadii(node: RectNode): { rx: number; ry: number } {
  return {
    rx: Math.max(0, Math.min(node.rx, node.width / 2)),
    ry: Math.max(0, Math.min(node.ry ?? node.rx, node.height / 2)),
  }
}

const handle = (
  name: ShapeHandleName,
  kind: ShapeHandle['kind'],
  value: Vec2,
  point: Vec2 = value,
): ShapeHandle => ({ name, kind, point, value })

/**
 * The handles of a rectangle or an ellipse. `origin: false` leaves out the rectangle's
 * top-left handle, which moves the shape's origin (not offered while it would be keyed).
 * `inset` (own units along x and y) keeps the rounding handles at least that far in from
 * the top-right corner, within half the side, so they never sit on the scale handle there.
 */
export function shapeHandles(
  node: HandledShape,
  options: { origin: boolean; inset?: Vec2 },
): ShapeHandle[] {
  if (node.type === 'rect') {
    const { rx, ry } = shownRadii(node)
    const inX = Math.max(rx, Math.min(options.inset?.x ?? 0, node.width / 2))
    const inY = Math.max(ry, Math.min(options.inset?.y ?? 0, node.height / 2))
    const right = node.width
    return [
      ...(options.origin ? [handle('rect-origin', 'square', { x: 0, y: 0 })] : []),
      handle('rect-size', 'square', { x: right, y: node.height }),
      handle('rect-rx', 'circle', { x: right - rx, y: 0 }, { x: right - inX, y: 0 }),
      handle('rect-ry', 'circle', { x: right, y: ry }, { x: right, y: inY }),
    ]
  }
  const arc = isPartialEllipse(node) ? node : null
  return [
    handle('ellipse-rx', 'square', { x: node.rx, y: 0 }),
    handle('ellipse-ry', 'square', { x: 0, y: -node.ry }),
    handle('arc-start', 'circle', ellipsePoint(node.rx, node.ry, arc?.startAngle ?? 0)),
    handle('arc-end', 'circle', ellipsePoint(node.rx, node.ry, arc?.endAngle ?? 0)),
  ]
}

/**
 * Of handles that sit on one spot, the one a first move along `move` (own coordinates)
 * drags: a rounding or radius handle along its own axis, an arc handle round the outline
 * (the start handle clockwise, the end handle anticlockwise).
 */
export function pickHandle(
  node: HandledShape,
  candidates: readonly ShapeHandleName[],
  move: Vec2,
): ShapeHandleName {
  const length = Math.hypot(move.x, move.y) || 1
  const unit = { x: move.x / length, y: move.y / length }
  // the direction round the outline tells only two stacked arc handles apart; one arc
  // handle goes either way
  const bothEnds = candidates.includes('arc-start') && candidates.includes('arc-end')
  const score = (name: ShapeHandleName): number => {
    if (node.type === 'ellipse' && (name === 'arc-start' || name === 'arc-end')) {
      const arc = isPartialEllipse(node) ? node : null
      const degrees = (name === 'arc-start' ? arc?.startAngle : arc?.endAngle) ?? 0
      const radians = (degrees * Math.PI) / 180
      // the outline's clockwise direction at the handle
      const tangent = { x: -node.rx * Math.sin(radians), y: node.ry * Math.cos(radians) }
      const along =
        (unit.x * tangent.x + unit.y * tangent.y) / (Math.hypot(tangent.x, tangent.y) || 1)
      if (!bothEnds) return Math.abs(along)
      return name === 'arc-start' ? along : -along
    }
    const horizontal = name === 'rect-rx' || name === 'ellipse-rx'
    return Math.abs(horizontal ? unit.x : unit.y)
  }
  return candidates.reduce((best, name) => (score(name) > score(best) ? name : best))
}

/** The angle (degrees, 0 to 360) of the outline point that `local` points at. */
function angleAt(node: EllipseNode, local: Vec2, snap: boolean): number {
  const degrees = (Math.atan2(local.y / (node.ry || 1), local.x / (node.rx || 1)) * 180) / Math.PI
  return snap ? Math.round(degrees / SNAP_DEGREES) * SNAP_DEGREES : degrees
}

/**
 * The change a drag of `handle` to `local` (the shape's own coordinates, as the drag
 * started) makes to `node` (the shape as the drag started). `ctrl`: equal radii, a circle,
 * or angles in 15° steps. `pointer`: where the pointer itself is (`local` less the offset
 * at which the handle was grabbed), which decides inside or outside for an arc.
 */
export function dragShapeHandle(
  node: HandledShape,
  handle: ShapeHandleName,
  local: Vec2,
  ctrl: boolean,
  pointer: Vec2 = local,
): ShapePatch {
  if (node.type === 'rect') return dragRectHandle(node, handle, local, ctrl)
  switch (handle) {
    case 'ellipse-rx': {
      const rx = Math.max(MIN_RADIUS, Math.abs(local.x))
      return ctrl ? { rx, ry: rx } : { rx }
    }
    case 'ellipse-ry': {
      const ry = Math.max(MIN_RADIUS, Math.abs(local.y))
      return ctrl ? { rx: ry, ry } : { ry }
    }
    case 'arc-start':
    case 'arc-end': {
      const arc = isPartialEllipse(node) ? node : null
      const angle = angleAt(node, local, ctrl)
      const start = handle === 'arc-start' ? angle : (arc?.startAngle ?? 0)
      const end = handle === 'arc-end' ? angle : (arc?.endAngle ?? 0)
      // dropped inside: a slice (a chord stays a chord); outside: an open arc
      const inside = (pointer.x / node.rx) ** 2 + (pointer.y / node.ry) ** 2 < 1
      const type = inside ? (arc?.arcType === 'chord' ? 'chord' : 'slice') : 'arc'
      return arcFields(start, end, type)
    }
    default:
      return {}
  }
}

function dragRectHandle(
  node: RectNode,
  handle: ShapeHandleName,
  local: Vec2,
  ctrl: boolean,
): ShapePatch {
  switch (handle) {
    case 'rect-size':
      return {
        width: Math.max(MIN_SIDE, local.x),
        height: Math.max(MIN_SIDE, local.y),
      }
    case 'rect-origin': {
      // the bottom-right corner stays: the origin moves, the anchor stays on the same spot
      // (or, when it was the centre, becomes the new centre)
      const shift = {
        x: Math.min(local.x, node.width - MIN_SIDE),
        y: Math.min(local.y, node.height - MIN_SIDE),
      }
      const width = node.width - shift.x
      const height = node.height - shift.y
      const t = node.transform
      const moved = {
        ...t,
        x: t.x + shift.x,
        y: t.y + shift.y,
        anchorX: t.anchorX - shift.x,
        anchorY: t.anchorY - shift.y,
      }
      const centred =
        Math.abs(t.anchorX - node.width / 2) < 1e-6 && Math.abs(t.anchorY - node.height / 2) < 1e-6
      const placed = centred ? compensateTransformForAnchor(moved, width / 2, height / 2) : moved
      const { x, y, anchorX, anchorY } = placed
      return { width, height, transform: { x, y, anchorX, anchorY } }
    }
    case 'rect-rx':
    case 'rect-ry': {
      const shown = shownRadii(node)
      const radius =
        handle === 'rect-rx'
          ? Math.min(node.width / 2, Math.max(0, node.width - local.x))
          : Math.min(node.height / 2, Math.max(0, local.y))
      const other = handle === 'rect-rx' ? shown.ry : shown.rx
      // a square corner rounds on both axes, as SVG does with one radius given
      // equal radii stay within the smaller half-side, or SVG would draw them unequal
      const equal = Math.min(radius, node.width / 2, node.height / 2)
      if (ctrl || other === 0) return roundedCorners(equal, equal)
      return handle === 'rect-rx'
        ? roundedCorners(radius, node.ry ?? node.rx)
        : roundedCorners(node.rx, radius)
    }
    default:
      return {}
  }
}

/** A rectangle's rx and ry; ry left out (equal to rx, as in SVG) when it is the same. */
export function roundedCorners(rx: number, ry: number): ShapePatch {
  return { rx, ry: ry === rx ? undefined : ry }
}

/** Ctrl+click on a rounding handle: square corners. */
export const SQUARE_CORNERS: ShapePatch = { rx: 0, ry: undefined }

/** The transform properties a keyframe can hold. */
const KEYED_TRANSFORM = new Set(['x', 'y', 'rotation', 'scaleX', 'scaleY'])

/**
 * The shape's transform can change without keying: auto-key is off, nothing of its
 * position, rotation or scale is keyed and it is not attached to a bone. Its top-left
 * handle and a resize into its geometry need it (docs/spec/svg-editor.md, Shape handles).
 */
export function transformIsFree(
  node: SceneNode,
  tracks: readonly AnimTrack[],
  autoKey: boolean,
): boolean {
  return (
    !autoKey &&
    !node.boneId &&
    !tracks.some((track) => track.nodeId === node.id && KEYED_TRANSFORM.has(track.property))
  )
}

/**
 * A scale-handle resize of a single rectangle or ellipse into its own geometry (Inkscape's
 * default: the corners and the stroke are not stretched): its size or radii times the
 * factors along its own axes, the anchor with them, and the position that puts the anchor
 * on `anchorParent` (the anchor's new place in the parent's space). Null for a shape that
 * keeps scaling: a skewed one.
 */
export function resizeShapePatch(
  node: HandledShape,
  factors: Vec2,
  anchorParent: Vec2,
): ShapePatch | null {
  if ((node.transform.skewX ?? 0) !== 0) return null
  const anchorX = node.transform.anchorX * factors.x
  const anchorY = node.transform.anchorY * factors.y
  const transform = { x: anchorParent.x - anchorX, y: anchorParent.y - anchorY, anchorX, anchorY }
  return node.type === 'rect'
    ? { width: node.width * factors.x, height: node.height * factors.y, transform }
    : { rx: node.rx * factors.x, ry: node.ry * factors.y, transform }
}
