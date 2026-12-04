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
import { parsePathData } from '../engine/path'
import { DEFAULT_STROKE, createShape } from '../model/factories'
import { compensateTransformForAnchor } from '../model/geometry'
import type { Paint, ShapeNode, Stroke, Vec2 } from '../model/types'

export { SHAPE_ID_NOTE, isShapeId, resolveShapeId }

/** What a click inserts (docs/spec/svg-editor.md, Basic shapes). */
export const DEFAULT_SHAPE_SIZE = 100

const round = (value: number) => Math.round(value * 1000) / 1000

/** Path data in a 0 0 100 100 view box scaled to `width` × `height` px. */
function fromViewBox(d: string, width: number, height: number): string {
  const segments = parsePathData(d)
  if (!segments) return ''
  const sx = width / 100
  const sy = height / 100
  return segments
    .map(({ command, values }) => {
      const upper = command.toUpperCase()
      const out = values.map((value, index) => {
        if (upper === 'H') return value * sx
        if (upper === 'V') return value * sy
        // rx ry rotation large sweep x y: the gallery's arcs are never turned
        if (upper === 'A') {
          if (index === 0 || index === 5) return value * sx
          return index === 1 || index === 6 ? value * sy : value
        }
        return index % 2 === 0 ? value * sx : value * sy
      })
      return command + out.map(round).join(' ')
    })
    .join('')
}

/** The outline a shape draws at width × height px, in the layer's own coordinates. */
export function shapeOutline(
  shapeId: string,
  width: number,
  height: number,
  adjust?: Record<string, number>,
): { d: string; fillRule?: 'evenodd' } {
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const geometry = shapeGeometry({ shapeId, width: w, height: h, ...(adjust ? { adjust } : {}) })
  // a bracket or an arc is its line; a filled shape its filled outline
  const source = shapeById(shapeId).outline
    ? (geometry.line ?? geometry.d)
    : geometry.d || geometry.line || ''
  return {
    d: fromViewBox(source, w, h),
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
  const width = Math.max(1, box.width)
  const height = Math.max(1, box.height)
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
  const width = Math.max(1, patch.width ?? node.width)
  const height = Math.max(1, patch.height ?? node.height)
  const adjust =
    patch.adjust === null || (patch.shapeId && patch.shapeId !== node.shapeId)
      ? undefined
      : (patch.adjust ?? node.adjust)
  return {
    ...drawn(node, shapeId, width, height, adjust),
    transform: compensateTransformForAnchor(
      node.transform,
      (node.transform.anchorX * width) / node.width,
      (node.transform.anchorY * height) / node.height,
    ),
  }
}

/**
 * A resize by the selection handles (a transform scale) turned into a new width and height
 * with the outline drawn again; the scale becomes ±1 and the layer covers what the scaled
 * one covered.
 */
export function bakeShapeScale(node: ShapeNode): ShapeNode {
  const { scaleX, scaleY, anchorX, anchorY, x, y } = node.transform
  const sx = Math.abs(scaleX)
  const sy = Math.abs(scaleY)
  if ((sx === 1 && sy === 1) || sx === 0 || sy === 0 || !isShapeId(node.shapeId)) return node
  const width = Math.max(1, node.width * sx)
  const height = Math.max(1, node.height * sy)
  const ax = (anchorX * width) / node.width
  const ay = (anchorY * height) / node.height
  return {
    ...drawn(node, node.shapeId, width, height, node.adjust),
    transform: {
      ...node.transform,
      // p → (x, y) + a + R·S·(p − a): the same map with the size in place of |S|
      x: x + anchorX - ax,
      y: y + anchorY - ay,
      anchorX: ax,
      anchorY: ay,
      scaleX: Math.sign(scaleX),
      scaleY: Math.sign(scaleY),
    },
  }
}

/** The shape's yellow handles in its own px (none for a shape without adjustments). */
export function shapeHandles(node: ShapeNode): Array<{ name: string } & Vec2> {
  const values = adjustmentsOf(node.shapeId, node.adjust)
  if (!values) return []
  return ADJUSTABLE[node.shapeId]!.handles(values, node.width, node.height).map((handle) => ({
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
  const def = ADJUSTABLE[node.shapeId]
  const current = adjustmentsOf(node.shapeId, node.adjust)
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
