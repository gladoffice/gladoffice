// SPDX-License-Identifier: Apache-2.0
/**
 * The box of what is really drawn (docs/spec/svg-editor.md, Export of a part): paint, stroke,
 * markers, blur and shadow, cut by clips and masks. The editor's own boxes (model/geometry.ts)
 * hold a miter's limit or a curve's handles instead, too loose to crop a picture by. DOM-free.
 */
import { pathDataToCubicPaths, type CubicPath } from '../engine/path'
import { shapeToPathData } from '../engine/to-path'
import { clipShapeOf, drawnChildren, maskLayerOf } from '../model/clip'
import {
  applyMatrix,
  boundsFromPoints,
  cubicAt,
  cubicTurns,
  getNodeLocalBBox,
  matrixForTransform,
  multiplyMatrices,
  unionBBoxes,
  type BBox,
  type Matrix,
} from '../model/geometry'
import { drawnMarkers } from '../model/markers'
import type { NodeId, Project, SceneNode, TextNode, Vec2 } from '../model/types'
import { keepsPreservedPaint } from './svg-serialization'

/** The glyph outlines of text layers by id; a text without one gets a generous estimate. */
export type TextShapes = ReadonlyMap<NodeId, string>

export const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

const along = (from: Vec2, to: Vec2): Vec2 | null => {
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  return length < 1e-9 ? null : { x: (to.x - from.x) / length, y: (to.y - from.y) / length }
}
/** `p` moved by `forward` along `d` and by `aside` to its side */
const beside = (p: Vec2, d: Vec2, forward: number, aside: number): Vec2 => ({
  x: p.x + d.x * forward - d.y * aside,
  y: p.y + d.y * forward + d.x * aside,
})

const corners = ({ x, y, width, height }: BBox): Vec2[] => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + height },
  { x, y: y + height },
]
const placed = (matrix: Matrix, points: Vec2[]): BBox =>
  boundsFromPoints(points.map((point) => applyMatrix(matrix, point)))

/** The box grown by a disc of `radius` in `matrix`'s own units. */
function grown(box: BBox, matrix: Matrix, radius: number): BBox {
  const x = radius * Math.hypot(matrix.a, matrix.c)
  const y = radius * Math.hypot(matrix.b, matrix.d)
  return { x: box.x - x, y: box.y - y, width: box.width + 2 * x, height: box.height + 2 * y }
}

export function intersection(a: BBox, b: BBox): BBox | null {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  const width = Math.min(a.x + a.width, b.x + b.width) - x
  const height = Math.min(a.y + a.height, b.y + b.height) - y
  return width > 0 && height > 0 ? { x, y, width, height } : null
}

function cubicsOf({ vertices, inTangents, outTangents, closed }: CubicPath) {
  return vertices.slice(closed ? 0 : 1).map((_, index) => {
    const to = closed ? index : index + 1
    const from = (to || vertices.length) - 1
    const [p0, p3] = [vertices[from]!, vertices[to]!]
    const [out, into] = [outTangents[from]!, inTangents[to]!]
    const p1 = { x: p0.x + out.x, y: p0.y + out.y }
    const p2 = { x: p3.x + into.x, y: p3.y + into.y }
    return [p0, p1, p2, p3] as const
  })
}

/** The outermost points of an outline's stroke, and of its markers, in the drawing. */
function strokeBox(node: SceneNode, paths: CubicPath[], matrix: Matrix): BBox | null {
  const kept = keepsPreservedPaint(node, 'stroke')
  if (!kept && (!node.stroke || node.stroke.paint.kind === 'none')) return null
  const width = node.stroke?.width ?? Number.parseFloat(node.attrs?.['stroke-width'] ?? '1')
  if (!(width > 0)) return null
  const half = width / 2
  const { cap, join } = node.stroke ?? { cap: 'square', join: 'miter' }
  const limit = Number.parseFloat(node.attrs?.['stroke-miterlimit'] ?? '') || 4
  const markers = drawnMarkers(node)
  const points: Vec2[] = []
  const discs: Vec2[] = []
  for (const path of paths) {
    const pieces = cubicsOf(path).flatMap((curve) => {
      const [p0, p1, p2, p3] = curve
      const start = along(p0, p1) ?? along(p0, p2) ?? along(p0, p3)
      const end = along(p2, p3) ?? along(p1, p3) ?? along(p0, p3)
      return start && end ? [{ curve, start, end }] : []
    })
    pieces.forEach(({ curve, start, end }, index) => {
      const sides = (p: Vec2, d: Vec2) => points.push(beside(p, d, 0, half), beside(p, d, 0, -half))
      sides(curve[0], start)
      sides(curve[3], end)
      const inDrawing = curve.map((point) => applyMatrix(matrix, point))
      for (const t of cubicTurns(inDrawing as unknown as typeof curve)) {
        const direction = along(cubicAt(curve, t - 1e-4), cubicAt(curve, t + 1e-4))
        if (direction) sides(cubicAt(curve, t), direction)
      }
      const next = pieces[index + 1] ?? (path.closed ? pieces[0] : undefined)
      if (!next) return
      if (join === 'round') discs.push(curve[3])
      const cosine = end.x * next.start.x + end.y * next.start.y
      // the miter is 1 / cos(half the turn) half-widths long
      if (join !== 'miter' || 2 > limit * limit * (1 + cosine)) return
      const side = end.x * next.start.y - end.y * next.start.x > 0 ? -1 : 1
      const reach = (side * half) / (1 + cosine)
      points.push({
        x: curve[3].x - (end.y + next.start.y) * reach,
        y: curve[3].y + (end.x + next.start.x) * reach,
      })
    })
    const [first, last] = [pieces[0], pieces.at(-1)]
    if (!first || !last) continue
    const ends = [
      {
        point: first.curve[0],
        out: { x: -first.start.x, y: -first.start.y },
        marker: markers.start,
      },
      { point: last.curve[3], out: last.end, marker: markers.end },
    ]
    for (const { point, out, marker } of ends) {
      if (!path.closed && cap === 'round') discs.push(point)
      if (!path.closed && cap === 'square')
        points.push(beside(point, out, half, half), beside(point, out, half, -half))
      // a marker's box is four widths wide, its tip at most two past the end (model/markers.ts)
      if (marker)
        for (const forward of [-3.2, 2])
          for (const aside of [-2, 2])
            points.push(beside(point, out, forward * width, aside * width))
    }
  }
  return unionBBoxes([
    ...(points.length ? [placed(matrix, points)] : []),
    ...discs.map((disc) => grown(placed(matrix, [disc]), matrix, half)),
  ])
}

/** A text no font gives an outline for: wider than nearly every font, so no letter is cut off. */
function textEstimate({ text, fontSize, textAnchor }: TextNode): BBox {
  const ems = [...text].reduce((sum, letter) => sum + (letter > '\u2e7f' ? 1 : 0.75), 0)
  const width = ems * fontSize
  const x = textAnchor === 'middle' ? -width / 2 : textAnchor === 'end' ? -width : 0
  return { x, y: -fontSize, width, height: 1.3 * fontSize }
}

function outlineOf(node: SceneNode, texts: TextShapes | undefined): string | undefined {
  switch (node.type) {
    case 'path':
      return node.d
    case 'text':
      return texts?.get(node.id)
    case 'group':
    case 'image':
    case 'foreign':
      return undefined
    default:
      return shapeToPathData(node)
  }
}

function shapeBox(
  node: SceneNode,
  matrix: Matrix,
  texts?: TextShapes,
  asClip = false,
): BBox | null {
  const d = outlineOf(node, texts)
  const paths = d === undefined ? null : pathDataToCubicPaths(d)
  const filled =
    asClip ||
    node.type === 'image' ||
    node.type === 'foreign' ||
    (node.type !== 'line' && (node.fill.kind !== 'none' || keepsPreservedPaint(node, 'fill')))
  if (!paths) {
    const box = node.type === 'text' ? textEstimate(node) : getNodeLocalBBox(node)
    // kept markup is measured without its strokes
    const strokes =
      node.type === 'foreign' ? node.markup.matchAll(/stroke-width\s*[=:]\s*"?([\d.]+)/g) : []
    const widest = Math.max(
      node.stroke?.width ?? 0,
      ...[...strokes].map(([, width]) => Number(width)),
    )
    return box && (filled || node.stroke) && box.width + box.height > 0
      ? grown(placed(matrix, corners(box)), matrix, asClip ? 0 : widest / 2)
      : null
  }
  const fill = paths.flatMap((path) =>
    cubicsOf(path).flatMap((curve) => {
      const inDrawing = curve.map((point) => applyMatrix(matrix, point)) as unknown as typeof curve
      return [
        inDrawing[0],
        inDrawing[3],
        ...cubicTurns(inDrawing).map((t) => cubicAt(inDrawing, t)),
      ]
    }),
  )
  return unionBBoxes(
    [
      filled && fill.length ? boundsFromPoints(fill) : null,
      asClip ? null : strokeBox(node, paths, matrix),
    ].filter((box) => box !== null),
  )
}

/** Whether a layer draws past its own shapes: a blur, a shadow or a filter of the file's own. */
export const hasFilter = (node: SceneNode): boolean =>
  !!node.blur || !!node.shadow || !!node.attrs?.filter?.includes('url(')

/** The start tag of the kept definition that `value`, a `url(#…)`, names; undefined for none. */
function definitionTag(defs: string, tag: string, value: string | undefined): string | undefined {
  const id = /url\(\s*["']?#([^)"']+)/.exec(value ?? '')?.[1]
  if (!id) return undefined
  const tags = defs.match(new RegExp(`<${tag}\\b[^>]*>`, 'g')) ?? []
  return tags.find((one) => one.includes(` id="${id}"`))
}
const attributeIn = (tag: string, name: string): string | undefined =>
  new RegExp(`\\s${name}="([^"]+)"`).exec(tag)?.[1]

/** The region a kept filter draws in, in the layer: its own, else a tenth round `box`. */
function filterRegion(tag: string, box: BBox): BBox | null {
  const own = attributeIn(tag, 'filterUnits') === 'userSpaceOnUse'
  const [x, y, width, height] = (['x', 'y', 'width', 'height'] as const).map((name) => {
    const value = attributeIn(tag, name)
    const number = Number.parseFloat(value ?? '')
    if (own) return value?.trim().endsWith('%') ? NaN : number
    if (!Number.isFinite(number)) return name === 'x' || name === 'y' ? -0.1 : 1.2
    return value!.trim().endsWith('%') ? number / 100 : number
  }) as [number, number, number, number]
  if (own) return [x, y, width, height].every(Number.isFinite) ? { x, y, width, height } : null
  return {
    x: box.x + x * box.width,
    y: box.y + y * box.height,
    width: width * box.width,
    height: height * box.height,
  }
}

/** How far a marker of the file's own reaches from its point, whichever way it turns. */
function keptMarkerReach(node: SceneNode, defs: string): number {
  const reaches = ['marker-start', 'marker-mid', 'marker-end'].map((name) => {
    const tag = definitionTag(defs, 'marker', node.attrs?.[name])
    if (!tag) return 0
    const side = (one: string) => Number.parseFloat(attributeIn(tag, one) ?? '3') || 3
    const unit =
      attributeIn(tag, 'markerUnits') === 'userSpaceOnUse' ? 1 : (node.stroke?.width ?? 1)
    return unit * Math.hypot(side('markerWidth'), side('markerHeight'))
  })
  return Math.max(...reaches)
}

/** What `id` and the layers in it draw, in the drawing; null where nothing shows. */
export function drawnBox(
  project: Project,
  id: NodeId,
  parent: Matrix,
  texts?: TextShapes,
): BBox | null {
  const node = project.nodes[id]
  if (!node?.visible || node.opacity === 0) return null
  const matrix = multiplyMatrices(parent, matrixForTransform(node.transform))
  const defs = project.preserved?.defs ?? ''
  let box: BBox | null
  if (node.type === 'group') {
    const inside = (child: NodeId) => drawnBox(project, child, matrix, texts)
    box = unionBBoxes(drawnChildren(project, node).flatMap((child) => inside(child) ?? []))
    const clip = clipShapeOf(project, node)
    const mask = maskLayerOf(project, node)
    if (clip || mask) {
      const cut = clip
        ? shapeBox(clip, multiplyMatrices(matrix, matrixForTransform(clip.transform)), texts, true)
        : inside(mask!.id)
      box = box && cut && intersection(box, cut)
    }
  } else if (node.type === 'foreign' && !node.bbox) {
    // kept markup nobody could measure (the CLI has no layout): the whole drawing, so that
    // it is never cut off or left out
    return { x: 0, y: 0, width: project.width, height: project.height }
  } else {
    box = shapeBox(node, matrix, texts)
    const reach = keptMarkerReach(node, defs)
    const d = reach ? outlineOf(node, texts) : undefined
    const points = (d && pathDataToCubicPaths(d)?.flatMap(({ vertices }) => vertices)) || []
    if (points.length)
      box = unionBBoxes([...(box ? [box] : []), grown(placed(matrix, points), matrix, reach)])
  }
  if (!box) return null
  const filter = definitionTag(defs, 'filter', node.attrs?.filter)
  if (filter) {
    // measured in the layer's own axes, which may be turned in the drawing
    const inner =
      node.type === 'group'
        ? unionBBoxes(
            drawnChildren(project, node).flatMap(
              (child) => drawnBox(project, child, IDENTITY, texts) ?? [],
            ),
          )
        : (shapeBox(node, IDENTITY, texts) ?? null)
    const region = inner && filterRegion(filter, inner)
    if (region) box = placed(matrix, corners(region))
  }
  // three deviations of a blur are all of it that shows
  if (node.blur) box = grown(box, matrix, 3 * node.blur)
  if (node.shadow) {
    const { x, y, blur } = node.shadow
    const shadow = grown(box, matrix, 3 * blur)
    shadow.x += matrix.a * x + matrix.c * y
    shadow.y += matrix.b * x + matrix.d * y
    box = unionBBoxes([box, shadow])!
  }
  return box
}
