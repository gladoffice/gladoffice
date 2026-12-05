// SPDX-License-Identifier: Apache-2.0
/**
 * The Design editor's shape gallery in the SVG editor (docs/spec/svg-editor.md, Basic shapes):
 * outlines at a layer's size, its yellow handles and the flyout's groups. The gallery's
 * sources are large, so the editor reaches this module only through `import()`
 * (`shapes/lazy.svelte.ts`) and the agent's catalog, itself loaded on first use.
 */
import { ADJUSTABLE, adjustmentsOf } from '@gladoffice/artboard/data/adjust'
import { SHAPE_ID_NOTE } from '@gladoffice/artboard/data/shape-id-note'
import {
  SHAPE_GROUPS,
  SHAPES,
  isShapeId,
  resolveShapeId,
  shapeById,
  shapeGeometry,
} from '@gladoffice/artboard/data/shapes'
import { scalePath } from '@gladoffice/artboard/utils/pathCommands'
import { DEFAULT_STROKE, MAX_SHAPE_SIZE, createShape } from '../model/factories'
import { compensateTransformForAnchor } from '../model/geometry'
import type { Paint, ShapeNode, Stroke, Vec2 } from '../model/types'

export { SHAPE_ID_NOTE, isShapeId, resolveShapeId }

/** What a click inserts (docs/spec/svg-editor.md, Basic shapes). */
export const DEFAULT_SHAPE_SIZE = 100

/** A width or height as a shape takes it: from 1 px to MAX_SHAPE_SIZE. */
const sized = (value: number) => Math.min(MAX_SHAPE_SIZE, Math.max(1, value))

/** The yellow handles of a gallery entry with adjustments (never an inherited property name). */
function adjustable(shapeId: string) {
  return isShapeId(shapeId) && Object.hasOwn(ADJUSTABLE, shapeId) ? ADJUSTABLE[shapeId]! : null
}

/** The outline a shape draws at width × height px, in the layer's own coordinates. */
export function shapeOutline(
  shapeId: string,
  width: number,
  height: number,
  adjust?: Record<string, number>,
): { d: string; fillRule?: 'evenodd' } {
  const w = sized(width)
  const h = sized(height)
  const geometry = shapeGeometry({ shapeId, width: w, height: h, ...(adjust ? { adjust } : {}) })
  // a bracket or an arc is its line; a filled shape its filled outline
  const source = shapeById(shapeId).outline
    ? (geometry.line ?? geometry.d)
    : geometry.d || geometry.line || ''
  return {
    // the gallery draws in a 0 0 100 100 view box
    d: scalePath(source, w / 100, h / 100),
    ...(geometry.fillRule ? { fillRule: geometry.fillRule } : {}),
  }
}

/** Attributes with the gallery's fill rule in place of the old one. */
function withFillRule(
  attrs: Record<string, string> | undefined,
  fillRule: 'evenodd' | undefined,
): { attrs?: Record<string, string> } {
  const { 'fill-rule': _old, ...rest } = attrs ?? {}
  const next = fillRule ? { ...rest, 'fill-rule': fillRule } : rest
  return Object.keys(next).length ? { attrs: next } : {}
}

/** `node` drawn as `shapeId` at width × height with `adjust`, its other fields kept. */
function drawn(
  node: ShapeNode,
  shapeId: string,
  width: number,
  height: number,
  adjust: Record<string, number> | undefined,
): ShapeNode {
  const { d, fillRule } = shapeOutline(shapeId, width, height, adjust)
  const { adjust: _adjust, attrs, ...rest } = node
  return {
    ...rest,
    ...withFillRule(attrs, fillRule),
    shapeId,
    width,
    height,
    ...(adjust ? { adjust } : {}),
    d,
  }
}

/** A new shape layer filling `box` (top left at x, y). */
export function newShapeNode(
  shapeId: string,
  box: { x: number; y: number; width: number; height: number },
  options: {
    id?: string
    adjust?: Record<string, number>
    fill?: Paint
    stroke?: Stroke | null
  } = {},
): ShapeNode {
  const def = shapeById(shapeId)
  const width = sized(box.width)
  const height = sized(box.height)
  const node = createShape({
    ...(options.id ? { id: options.id } : {}),
    name: def.name,
    shapeId: def.id,
    width,
    height,
    d: '',
    transform: { x: box.x, y: box.y },
    // a line shape (bracket, brace, arc) is drawn with a stroke and no fill
    ...(def.outline ? { fill: { kind: 'none' as const }, stroke: DEFAULT_STROKE } : {}),
    ...(options.fill ? { fill: options.fill } : {}),
    ...(options.stroke !== undefined ? { stroke: options.stroke } : {}),
  })
  return drawn(node, def.id, width, height, options.adjust)
}

/**
 * The layer with new parameters and its outline drawn again. Its pivot keeps its place in
 * the box, and the layer's top left corner stays where it was.
 */
export function redrawShape(
  node: ShapeNode,
  patch: {
    shapeId?: string
    width?: number
    height?: number
    adjust?: Record<string, number> | null
  },
): ShapeNode {
  const shapeId = patch.shapeId ?? node.shapeId
  // a shape this version's gallery does not have keeps its outline
  if (!isShapeId(shapeId)) return node
  const width = sized(patch.width ?? node.width)
  const height = sized(patch.height ?? node.height)
  // another shape takes the adjustments given with it, never the old shape's
  const adjust =
    patch.adjust === null
      ? undefined
      : (patch.adjust ?? (shapeId === node.shapeId ? node.adjust : undefined))
  return {
    ...drawn(node, shapeId, width, height, adjust),
    transform: compensateTransformForAnchor(
      node.transform,
      // the ratio first: a product of two large sizes would overflow
      (node.transform.anchorX / node.width) * width,
      (node.transform.anchorY / node.height) * height,
    ),
  }
}

/**
 * Whether a resize draws `node`'s outline again (any gallery id, a preset the flyout hides
 * too) rather than keeping it under a transform: the one rule for the bake and for the
 * layers that limit a resize gesture (docs/spec/svg-editor.md, Basic shapes).
 */
export function bakesOnResize(node: ShapeNode): boolean {
  return isShapeId(node.shapeId)
}

/**
 * A resize by the selection handles (a transform scale) turned into a new width and height
 * with the outline drawn again; the scale becomes ±1 and the layer covers what the scaled
 * one covered. Each axis on its own: a zero scale stays as it is. A skew comes before the
 * scale (geometry.ts, matrixForTransform), so a skewed layer's angle changes with the ratio
 * of the two sizes' changes.
 */
export function bakeShapeScale(node: ShapeNode): ShapeNode {
  const { scaleX, scaleY, anchorX, anchorY, x, y, skewX } = node.transform
  const bakeX = scaleX !== 0 && Math.abs(scaleX) !== 1
  const bakeY = scaleY !== 0 && Math.abs(scaleY) !== 1
  if ((!bakeX && !bakeY) || !bakesOnResize(node)) return node
  const width = bakeX ? sized(node.width * Math.abs(scaleX)) : node.width
  const height = bakeY ? sized(node.height * Math.abs(scaleY)) : node.height
  const fx = width / node.width
  const fy = height / node.height
  const ax = anchorX * fx
  const ay = anchorY * fy
  return {
    ...drawn(node, node.shapeId, width, height, node.adjust),
    transform: {
      ...node.transform,
      // p → (x, y) + a + R·S·K·(p − a): the same map with the size in place of the scale
      x: x + anchorX - ax,
      y: y + anchorY - ay,
      anchorX: ax,
      anchorY: ay,
      scaleX: bakeX ? Math.sign(scaleX) : scaleX,
      scaleY: bakeY ? Math.sign(scaleY) : scaleY,
      // S·K = S′·K′·F with F the size's change: tan k′ = tan k · fx / fy
      ...(skewX
        ? { skewX: (Math.atan((Math.tan((skewX * Math.PI) / 180) * fx) / fy) * 180) / Math.PI }
        : {}),
    },
  }
}

/** The shape's yellow handles in its own px (none for a shape without adjustments). */
export function shapeHandles(node: ShapeNode): Array<{ name: string } & Vec2> {
  const def = adjustable(node.shapeId)
  const values = def && adjustmentsOf(node.shapeId, node.adjust)
  if (!def || !values) return []
  return def.handles(values, node.width, node.height).map((handle) => ({
    name: handle.name,
    x: (handle.x / 100) * node.width,
    y: (handle.y / 100) * node.height,
  }))
}

/** The adjustments with the handle `name` dragged to `point` (the layer's own px). */
export function adjustFromHandle(
  node: ShapeNode,
  name: string,
  point: Vec2,
): Record<string, number> | null {
  const def = adjustable(node.shapeId)
  const current = def && adjustmentsOf(node.shapeId, node.adjust)
  if (!def || !current) return null
  const values = def.move
    ? def.move(name, point.x, point.y, node.width, node.height, current)
    : { [name]: Math.round(def.set!(name, point.x, point.y, node.width, node.height)) }
  return { ...current, ...values }
}

export interface GalleryShape {
  id: string
  name: string
  /** the thumbnail in a 0 0 100 100 box, moved down by `y` */
  d: string
  y: number
  fillRule?: 'evenodd'
  /** drawn as a line, not filled */
  line: boolean
}

/** The flyout's groups: the Design editor's gallery, in its order, without hidden shapes. */
export function shapeGallery(): Array<{ id: string; label: string; shapes: GalleryShape[] }> {
  return SHAPE_GROUPS.map((group) => ({
    id: group.id,
    label: group.label,
    shapes: SHAPES.filter((def) => def.group === group.id && !def.hidden).map((def) => {
      // an aspect-aware shape shows in a wide box, where its curves differ (ShapeGrid.svelte)
      const wide = def.pathFor !== undefined
      const outline = shapeOutline(def.id, 100, wide ? 56 : 100)
      return {
        id: def.id,
        name: def.name,
        d: outline.d,
        y: wide ? 22 : 0,
        ...(outline.fillRule ? { fillRule: outline.fillRule } : {}),
        line: def.outline === true,
      }
    }),
  })).filter((group) => group.shapes.length > 0)
}
