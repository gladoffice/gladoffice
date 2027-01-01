// SPDX-License-Identifier: Apache-2.0
// Trace image › Trace (docs/spec/svg-editor.md, Trace image): a traced result becomes one
// group at the picture's place, one group per colour inside, in the editor's own nodes.
import {
  hex,
  type PathCommand,
  type Gradient,
  type TraceResult,
  type TracedShape,
  type TracedText,
} from '@gladoffice/trace-wasm'
import { serializeEditablePath, type EditableSubpath, type PathAnchor } from '../engine/path-edit'
import { createEllipse, createGroup, createPath, createRect, createText } from '../model/factories'
import { decomposeMatrix, findParentId } from '../model/geometry'
import type { ImageNode, NodeId, Paint, Project, SceneNode } from '../model/types'
import { familyValue } from '../utils/text-fonts'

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
  const fit = fitIn(image, result)
  const round = (v: number) => Number(v.toFixed(options.decimals))
  const nodes: Record<NodeId, SceneNode> = {}
  const colourGroups: NodeId[] = []
  const byColour = new Map<number, NodeId[]>()
  for (const shape of result.shapes) {
    const node = shapeNode(shape, result, fit, round)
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
  const texts = (result.texts ?? []).map((text) => textNode(text, fit, round))
  for (const node of texts) nodes[node.id] = node
  const outer = createGroup({
    name: options.name,
    children: [...colourGroups, ...texts.map((node) => node.id)],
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

/** picture pixels to the image box: x · kx + dx, y · ky + dy */
interface Fit {
  kx: number
  ky: number
  dx: number
  dy: number
}

/**
 * where the box draws the picture: SVG's default `xMidYMid meet` and the other alignments
 * scale it once and align it, so the trace lies over it; only `none` stretches
 */
function fitIn(image: ImageNode, result: TraceResult): Fit {
  const kx = image.width / result.width
  const ky = image.height / result.height
  const ratio = (image.attrs?.preserveAspectRatio ?? '').trim().replace(/^defer\s+/, '')
  if (ratio.startsWith('none')) return { kx, ky, dx: 0, dy: 0 }
  const [, ax = 'Mid', ay = 'Mid'] = /^x(Min|Mid|Max)Y(Min|Mid|Max)/.exec(ratio) ?? []
  const k = /\bslice$/.test(ratio) ? Math.max(kx, ky) : Math.min(kx, ky)
  const share = { Min: 0, Mid: 0.5, Max: 1 } as Record<string, number>
  return {
    kx: k,
    ky: k,
    dx: (image.width - result.width * k) * share[ax]!,
    dy: (image.height - result.height * k) * share[ay]!,
  }
}

/** a line kept as text, above every colour; a picture stretched to its box stretches it */
function textNode(t: TracedText, { kx, ky, dx, dy }: Fit, round: (v: number) => number): SceneNode {
  const turn = (t.rotation * Math.PI) / 180
  const { transform } = decomposeMatrix({
    a: kx * Math.cos(turn),
    b: ky * Math.sin(turn),
    c: -kx * Math.sin(turn),
    d: ky * Math.cos(turn),
    e: t.x * kx + dx,
    f: t.y * ky + dy,
  })
  return createText({
    name: t.text,
    text: t.text,
    fontFamily: familyValue(t.family),
    fontWeight: t.weight,
    fontSize: round(t.size * transform.scaleY),
    fill: { kind: 'solid', color: t.color },
    stroke: null,
    transform: {
      ...transform,
      x: round(transform.x),
      y: round(transform.y),
      rotation: round(transform.rotation),
      // the font's size holds the height
      scaleX: transform.scaleX / transform.scaleY,
      scaleY: 1,
    },
  })
}

function shapeNode(
  shape: TracedShape,
  result: TraceResult,
  fit: Fit,
  round: (v: number) => number,
): SceneNode | null {
  const { kx, ky, dx, dy } = fit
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
    ? gradientPaint(shape.gradient, fit, origin)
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
      transform: { x: round(s.cx * kx + dx), y: round(s.cy * ky + dy), rotation: s.rotation },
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
        x: round(s.x * kx + dx),
        y: round(s.y * ky + dy),
        rotation: s.rotation,
        anchorX: width / 2,
        anchorY: height / 2,
      },
    })
  }
  const subpaths = shape.subpaths
    .map((sub) => editable(sub, fit, round))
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
  { kx, ky, dx, dy }: Fit,
  round: (v: number) => number,
): EditableSubpath {
  const at = (x: number, y: number) => ({ x: round(x * kx + dx), y: round(y * ky + dy) })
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

function gradientPaint(g: Gradient, { kx, ky }: Fit, origin: { x: number; y: number }): Paint {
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
