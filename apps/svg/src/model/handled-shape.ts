// SPDX-License-Identifier: Apache-2.0
/**
 * What the editor's first open needs of the rectangle's and the ellipse's own handles
 * (docs/spec/svg-editor.md, Shape handles): which layers have them, the corner rounding
 * patch, whether the transform may change and the scale-handle resize. The handles
 * themselves (where they are, what a drag does) are `model/shape-handles.ts`, loaded with
 * the first selected rectangle or ellipse (`handleKit`, `lazy-parts.ts`).
 */
import type { AnimTrack, EllipseNode, RectNode, SceneNode, Transform, Vec2 } from './types'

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
