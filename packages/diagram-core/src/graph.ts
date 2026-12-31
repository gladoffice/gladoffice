// SPDX-License-Identifier: Apache-2.0
// What a mind map and a flowchart are drawn from (docs/spec/diagrams.md, Layouts): node boxes,
// links joined to their sides and labels, laid out in ems and fitted into the diagram's box.
import type { DiagramNode } from './model'
import type { Rect } from './layout'
import { startsRightToLeft, textSize } from './text-size'

/** a side of a box, in PowerPoint's order of a rectangle's connection sites */
export const [TOP, LEFT, BOTTOM, RIGHT] = [0, 1, 2, 3] as const
export type Side = 0 | 1 | 2 | 3
export type Point = [number, number]

export interface GraphBox extends Rect {
  node: DiagramNode
  geometry: 'rounded-rect' | 'rect' | 'terminator' | 'diamond'
  accent: number
  tone: 'solid' | 'tint'
  /** ems */
  font: number
  /** the text's place, from the box's top left */
  text: Rect
  picture?: Rect
}

export interface GraphLink {
  /** `line:<node>`, or `line:<node>><target>` for one that is not the link into its node; `''` for
   * a second one between the same two (docs/spec/diagrams.md, Files) */
  id: string
  from: string
  to: string
  fromSide: Side
  toSide: Side
  kind: 'straight' | 'elbow' | 'curved'
  /** the ends of its segments; a curve's two ends and nothing between */
  points: Point[]
  /** leaves and arrives up or down (an elbow or a curve) */
  vertical: boolean
  arrow: boolean
  /** absent: the neutral line colour */
  accent?: number
  width: number
}

export interface GraphLabel extends Rect {
  /** `label:<node>`, `link:<node>><target>` or `more:<node>` (docs/spec/diagrams.md, Files) */
  id: string
  text: string
  align: 'left' | 'center' | 'right'
  fontSize: number
}

export interface Graph {
  boxes: GraphBox[]
  links: GraphLink[]
  labels: GraphLabel[]
}

/** a side's middle */
export function sideOf(b: Rect, side: Side): Point {
  if (side === TOP || side === BOTTOM)
    return [b.x + b.width / 2, side === TOP ? b.y : b.y + b.height]
  return [side === LEFT ? b.x : b.x + b.width, b.y + b.height / 2]
}

const PICTURE = 2.6
/** ems: a link's label, and a little air for lines and arrows on an edge */
export const LABEL_FONT = 0.85
const AIR = 0.15

/** a node's box at 0, 0: as large as its text (and picture) and the space round them */
export function boxFor(
  node: DiagramNode,
  look: Pick<GraphBox, 'geometry' | 'accent' | 'tone' | 'font'>,
  most: number,
  least: { width: number; height: number },
): GraphBox {
  const { font } = look
  const size = textSize(node.text, most)
  const side = node.picture ? Math.max(PICTURE, Math.min(size.height, PICTURE * 2)) * font : 0
  const gap = side ? 0.5 * font : 0
  const inner = {
    width: Math.max(size.width * font, 1) + side + gap,
    height: Math.max(size.height * font, side),
  }
  // the largest box in a diamond has half its width and height; a flat one suits text better
  const [padX, padY] =
    look.geometry === 'diamond'
      ? [inner.width * 0.38, inner.height * 0.67]
      : [(look.geometry === 'terminator' ? 1.2 : 0.8) * font, 0.5 * font]
  const width = Math.max(least.width, inner.width + 2 * padX)
  const height = Math.max(least.height, inner.height + 2 * padY)
  // a diamond made wider for the look of the row still holds its text by its own slope
  const left = look.geometry === 'diamond' ? (width - inner.width) / 2 : padX
  const top = (height - inner.height) / 2
  return {
    ...look,
    node,
    x: 0,
    y: 0,
    width,
    height,
    text: {
      x: left + side + gap,
      y: top,
      width: width - 2 * left - side - gap,
      height: inner.height,
    },
    ...(side ? { picture: { x: left, y: (height - side) / 2, width: side, height: side } } : {}),
  }
}

/** how many nodes the collapsed branch of `box` hides: beside it, or over its right corner */
export function hiddenLabel(box: GraphBox, count: number, side: 'left' | 'right' | 'over') {
  const text = `+${count}`
  const size = textSize(text, 9)
  const [width, height] = [size.width * LABEL_FONT, size.height * LABEL_FONT]
  const over = side === 'over'
  return {
    id: `more:${box.node.id}`,
    text,
    x: side === 'left' ? box.x - AIR - width : box.x + box.width + (over ? -width : AIR),
    y: over ? box.y - AIR - height : box.y + (box.height - height) / 2,
    width,
    height,
    align: side === 'right' ? ('left' as const) : ('right' as const),
    fontSize: LABEL_FONT,
  }
}

const mirrorSide = (s: Side): Side => (s === LEFT ? RIGHT : s === RIGHT ? LEFT : s)

function mirrored(g: Graph): Graph {
  const flip = <R extends Rect>(r: R, width = 0): R => ({ ...r, x: width - r.x - r.width })
  return {
    boxes: g.boxes.map((b) => ({
      ...flip(b),
      text: flip(b.text, b.width),
      ...(b.picture ? { picture: flip(b.picture, b.width) } : {}),
    })),
    links: g.links.map((l) => ({
      ...l,
      fromSide: mirrorSide(l.fromSide),
      toSide: mirrorSide(l.toSide),
      points: l.points.map(([x, y]) => [-x, y] as Point),
    })),
    labels: g.labels.map((l) => ({
      ...flip(l),
      align: l.align === 'left' ? 'right' : l.align === 'right' ? 'left' : 'center',
    })),
  }
}

/** the drawing's outer box */
function boundsOf(g: Graph): Rect {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  const take = (x: number, y: number) => {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }
  for (const r of [...g.boxes, ...g.labels]) {
    take(r.x, r.y)
    take(r.x + r.width, r.y + r.height)
  }
  for (const l of g.links)
    for (const [x, y] of l.points) {
      take(x - AIR, y - AIR)
      take(x + AIR, y + AIR)
    }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** px an em is at most in a `width` × `height` box: a small diagram is not blown up */
export const largestEm = (width: number, height: number) => Math.min(40, height / 10, width / 14)

/** the graph, in ems, scaled into the box and centred; mirrored for right-to-left text */
export function fitGraph(graph: Graph, width: number, height: number): Graph {
  const g = startsRightToLeft(graph.boxes.map((b) => b.node.text)) ? mirrored(graph) : graph
  const b = boundsOf(g)
  const s = Math.min(width / b.width, height / b.height, largestEm(width, height))
  const dx = (width - b.width * s) / 2 - b.x * s
  const dy = (height - b.height * s) / 2 - b.y * s
  const px = <R extends Rect>(r: R, ox: number, oy: number): R => ({
    ...r,
    x: r.x * s + ox,
    y: r.y * s + oy,
    width: r.width * s,
    height: r.height * s,
  })
  return {
    boxes: g.boxes.map((n) => ({
      ...px(n, dx, dy),
      font: n.font * s,
      text: px(n.text, 0, 0),
      ...(n.picture ? { picture: px(n.picture, 0, 0) } : {}),
    })),
    links: g.links.map((l) => ({
      ...l,
      width: Math.max(1, l.width * s),
      points: l.points.map(([x, y]) => [x * s + dx, y * s + dy] as Point),
    })),
    labels: g.labels.map((l) => ({ ...px(l, dx, dy), fontSize: l.fontSize * s })),
  }
}
