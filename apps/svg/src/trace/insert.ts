// SPDX-License-Identifier: Apache-2.0
// Trace image › Trace (docs/spec/svg-editor.md, Trace image): a traced result becomes one
// group at the picture's place, one group per colour inside, in the editor's own nodes.
import {
  hex,
  type PathCommand,
  type Gradient,
  type TraceResult,
  type TracedShape,
} from '@gladoffice/trace-wasm'
import { serializeEditablePath, type EditableSubpath, type PathAnchor } from '../engine/path-edit'
import { createEllipse, createGroup, createPath, createRect } from '../model/factories'
import { findParentId } from '../model/geometry'
import type { NodeId, Paint, Project, SceneNode } from '../model/types'

export interface InsertOptions {
  keepOriginal: boolean
  decimals: number
  /** the outer group's name */
  name: string
}

/** `before` with the traced group added just above the image; null if the image is gone */
export function insertTrace(
  before: Project,
  imageId: NodeId,
  result: TraceResult,
  options: InsertOptions,
): { project: Project; groupId: NodeId } | null {
  const image = before.nodes[imageId]
  if (image?.type !== 'image') return null
  const kx = image.width / result.width
  const ky = image.height / result.height
  const round = (v: number) => Number(v.toFixed(options.decimals))
  const nodes: Record<NodeId, SceneNode> = {}
  const colourGroups: NodeId[] = []
  const byColour = new Map<number, NodeId[]>()
  for (const shape of result.shapes) {
    const node = shapeNode(shape, result, kx, ky, round)
    if (!node) continue
    nodes[node.id] = node
    if (!byColour.has(shape.color)) byColour.set(shape.color, [])
    byColour.get(shape.color)!.push(node.id)
  }
  // colours bottom to top in their first shape's order: the background is the first
  for (const [color, children] of byColour) {
    const group = createGroup({ name: hex(result.palette[color]!), children })
    nodes[group.id] = group
    colourGroups.push(group.id)
  }
  const outer = createGroup({
    name: options.name,
    children: colourGroups,
    transform: { ...image.transform },
  })
  nodes[outer.id] = outer
  const parentId = findParentId(before, imageId)
  const insert = (ids: NodeId[]) => {
    const at = ids.indexOf(imageId)
    return [...ids.slice(0, at + 1), outer.id, ...ids.slice(at + 1)]
  }
  const all = { ...before.nodes, ...nodes }
  if (!options.keepOriginal) all[imageId] = { ...image, visible: false }
  if (parentId === null)
    return {
      project: { ...before, nodes: all, rootIds: insert(before.rootIds) },
      groupId: outer.id,
    }
  const parent = all[parentId]
  if (parent?.type !== 'group') return null
  all[parentId] = { ...parent, children: insert(parent.children) }
  return { project: { ...before, nodes: all }, groupId: outer.id }
}

function shapeNode(
  shape: TracedShape,
  result: TraceResult,
  kx: number,
  ky: number,
  round: (v: number) => number,
): SceneNode | null {
  const color = hex(result.palette[shape.color]!)
  // a gradient is in the node's own coordinates: a rectangle's start from its corner, an
  // ellipse's from its centre (a perfect shape with a gradient is never turned)
  const s = shape.shape
  const origin =
    s?.type === 'rect'
      ? { x: s.x, y: s.y }
      : s?.type === 'ellipse'
        ? { x: s.cx, y: s.cy }
        : { x: 0, y: 0 }
  const paint: Paint = shape.gradient
    ? gradientPaint(shape.gradient, kx, ky, origin)
    : { kind: 'solid', color }
  const stroked = shape.strokeWidth !== undefined
  const style = {
    name: 'Shape',
    fill: stroked ? ({ kind: 'none' } as const) : paint,
    stroke: stroked
      ? {
          paint,
          width: round(shape.strokeWidth! * kx),
          cap: 'round' as const,
          join: 'round' as const,
          dash: [],
          dashOffset: 0,
        }
      : null,
  }
  if (s?.type === 'ellipse')
    return createEllipse({
      ...style,
      name: 'Ellipse',
      rx: round(s.rx * kx),
      ry: round(s.ry * ky),
      transform: { x: round(s.cx * kx), y: round(s.cy * ky), rotation: s.rotation },
    })
  if (s?.type === 'rect') {
    const width = round(s.width * kx)
    const height = round(s.height * ky)
    return createRect({
      ...style,
      name: 'Rectangle',
      width,
      height,
      rx: round(s.r * kx),
      transform: {
        x: round(s.x * kx),
        y: round(s.y * ky),
        rotation: s.rotation,
        anchorX: width / 2,
        anchorY: height / 2,
      },
    })
  }
  const subpaths = shape.subpaths
    .map((sub) => editable(sub, kx, ky, round))
    .filter((sub) => sub.anchors.length > 0)
  if (subpaths.length === 0) return null
  return createPath({
    ...style,
    d: serializeEditablePath({ subpaths }),
    // a letter with its counters as holes
    ...(shape.evenOdd ? { attrs: { 'fill-rule': 'evenodd' } } : {}),
  })
}

/** M/L/C/Z commands as editable anchors (each cubic's handles on its two ends) */
function editable(
  sub: PathCommand[],
  kx: number,
  ky: number,
  round: (v: number) => number,
): EditableSubpath {
  const at = (x: number, y: number) => ({ x: round(x * kx), y: round(y * ky) })
  const anchors: PathAnchor[] = []
  let closed = false
  for (const c of sub) {
    if (c.type === 'Z') closed = true
    else if (c.type === 'C') {
      anchors.at(-1)!.handleOut = at(c.x1, c.y1)
      anchors.push({
        point: at(c.x, c.y),
        handleIn: at(c.x2, c.y2),
        handleOut: null,
        kind: 'corner',
      })
    } else anchors.push({ point: at(c.x, c.y), handleIn: null, handleOut: null, kind: 'corner' })
  }
  // a closed outline that ends on its start: the start takes the last anchor's handle
  const first = anchors[0]
  const last = anchors.at(-1)
  if (
    closed &&
    first &&
    last &&
    anchors.length > 1 &&
    first.point.x === last.point.x &&
    first.point.y === last.point.y
  ) {
    first.handleIn = last.handleIn
    anchors.pop()
  }
  return { anchors, closed }
}

function gradientPaint(
  g: Gradient,
  kx: number,
  ky: number,
  origin: { x: number; y: number },
): Paint {
  const stops = g.stops.map((s) => ({
    offset: s.offset,
    color: hex(s.color),
    opacity: s.opacity ?? 1,
  }))
  const at = (x: number, y: number) => ({ x: (x - origin.x) * kx, y: (y - origin.y) * ky })
  return g.type === 'linear'
    ? { kind: 'linear-gradient', from: at(g.x1, g.y1), to: at(g.x2, g.y2), stops }
    : { kind: 'radial-gradient', center: at(g.cx, g.cy), radius: g.r * kx, stops }
}
