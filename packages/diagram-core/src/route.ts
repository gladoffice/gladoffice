// SPDX-License-Identifier: Apache-2.0
// Links between boxes that stand where they stand, and the labels beside links
// (docs/spec/diagrams.md, Layouts, Flowchart). A route has three segments at most, as
// PowerPoint's elbow connector, so it stays joined to both shapes there.
import type { Rect } from './layout'
import {
  BOTTOM,
  LEFT,
  RIGHT,
  sideOf,
  TOP,
  type GraphBox,
  type GraphLabel,
  type Point,
  type Side,
} from './graph'

type Segment = [Point, Point]
export const segmentsOf = (points: readonly Point[]): Segment[] =>
  points.slice(1).map((p, i) => [points[i]!, p])

const boxOfSegment = ([a, b]: Segment, air = 0): Rect => ({
  x: Math.min(a[0], b[0]) - air,
  y: Math.min(a[1], b[1]) - air,
  width: Math.abs(a[0] - b[0]) + 2 * air,
  height: Math.abs(a[1] - b[1]) + 2 * air,
})
const meets = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/** ems a link keeps from a box it passes */
const CLEAR = 0.9
/** what a route costs beside its length */
const COST = { box: 1000, along: 80, across: 8, usedSide: 12 }

export interface Drawn {
  points: Point[]
  from: string
  to: string
  fromSide: Side
  toSide: Side
}

const upright = ([a, b]: Segment) => Math.abs(a[0] - b[0]) < Math.abs(a[1] - b[1])

/** the cheapest three-segment route from `from` to `to` past `boxes` and what is `drawn` */
export function route(
  from: GraphBox,
  to: GraphBox,
  boxes: readonly GraphBox[],
  drawn: readonly Drawn[],
): { points: Point[]; fromSide: Side; toSide: Side; vertical: boolean } {
  const others = boxes.filter((b) => b !== from && b !== to)
  const own = [from, to].map((b) => ({
    x: b.x + 0.1,
    y: b.y + 0.1,
    width: b.width - 0.2,
    height: b.height - 0.2,
  }))
  const lines = drawn.flatMap((d) =>
    segmentsOf(d.points).map((s) => ({
      rect: boxOfSegment(s, 0.05),
      upright: upright(s),
      meet: d.to === to.node.id ? 0 : COST.along,
    })),
  )
  /** a route's cost, or some number over `limit` */
  const cost = (points: Point[], base: number, limit: number) => {
    const segments = segmentsOf(points)
    let sum = base
    for (const [p, q] of segments) sum += Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1])
    for (const s of segments) {
      if (sum >= limit) break
      const near = boxOfSegment(s, 0.3)
      for (const b of others) if (meets(near, b)) sum += COST.box
      // its own two boxes, which it touches at a side
      const thin = boxOfSegment(s, 0.01)
      for (const b of own) if (meets(thin, b)) sum += COST.box
      const up = upright(s)
      for (const l of lines) if (meets(near, l.rect)) sum += up === l.upright ? l.meet : COST.across
    }
    return sum
  }
  const used = ({ node: { id } }: GraphBox, side: Side) =>
    drawn.some((d) => (d.from === id && d.fromSide === side) || (d.to === id && d.toSide === side))
      ? COST.usedSide
      : 0
  let best: (ReturnType<typeof route> & { cost: number }) | undefined
  for (const vertical of [false, true]) {
    const k = vertical ? 1 : 0
    const sides: Side[] = vertical ? [TOP, BOTTOM] : [LEFT, RIGHT]
    const lanes = new Set<number>()
    for (const b of boxes) {
      const [lo, size] = vertical ? [b.y, b.height] : [b.x, b.width]
      for (const n of [1, 1.8, 2.6]) {
        lanes.add(Math.round((lo - n * CLEAR) * 10) / 10)
        lanes.add(Math.round((lo + size + n * CLEAR) * 10) / 10)
      }
    }
    for (const fromSide of sides)
      for (const toSide of sides) {
        const [start, end] = [sideOf(from, fromSide), sideOf(to, toSide)]
        const outside = (lane: number, p: Point, side: Side) =>
          side === TOP || side === LEFT ? lane < p[k] - 0.5 : lane > p[k] + 0.5
        const near = [...lanes]
          .filter((lane) => outside(lane, start, fromSide) && outside(lane, end, toSide))
          .sort((a, b) => Math.abs(a - start[k]) - Math.abs(b - start[k]))
          .slice(0, 40)
        const sided = used(from, fromSide) + used(to, toSide)
        for (const lane of near) {
          const points: Point[] = vertical
            ? [start, [start[0], lane], [end[0], lane], end]
            : [start, [lane, start[1]], [lane, end[1]], end]
          const sum = cost(points, sided, best?.cost ?? Infinity)
          if (!best || sum < best.cost) best = { points, fromSide, toSide, vertical, cost: sum }
        }
      }
  }
  return best!
}

/** a `width` × `height` label beside the link, where it covers least */
export function labelPlace(
  points: readonly Point[],
  /** the segments to try, the one to prefer first */
  order: readonly number[],
  size: { width: number; height: number },
  boxes: readonly Rect[],
  lines: readonly Segment[],
  labels: readonly Rect[],
): Rect & { align: GraphLabel['align'] } {
  const { width, height } = size
  const segments = segmentsOf(points)
  let best: { place: Rect & { align: GraphLabel['align'] }; cost: number } | undefined
  let n = 0
  for (const i of order) {
    const s = segments[i]
    if (!s) continue
    const b = boxOfSegment(s)
    const tall = upright(s)
    const room = tall ? b.height - height : b.width - width
    // in the middle first, then by the link's start and its end
    for (const t of [0.5, 0.15, 0.85])
      for (const after of [true, false]) {
        const place = tall
          ? {
              x: after ? b.x + 0.35 : b.x - 0.35 - width,
              y: b.y + room * t,
              align: after ? ('left' as const) : ('right' as const),
            }
          : {
              x: b.x + room * t,
              y: after ? b.y - 0.1 - height : b.y + 0.1,
              align: 'center' as const,
            }
        const rect = { ...place, width, height }
        const cost =
          boxes.filter((o) => meets(rect, o)).length * 100 +
          labels.filter((o) => meets(rect, o)).length * 100 +
          lines.filter((o) => meets(rect, boxOfSegment(o, 0.05))).length * 60 +
          Math.max(0, -room) * 10 +
          n++
        if (!best || cost < best.cost) best = { place: rect, cost }
      }
  }
  return best!.place
}
