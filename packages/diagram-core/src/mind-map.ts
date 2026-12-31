// SPDX-License-Identifier: Apache-2.0
// The mind map: a tidy tree to both sides of its root (docs/spec/diagrams.md, Layouts).
import { childIndexes, type DiagramNode } from './model'
import { boxFor, hiddenLabel, LEFT, RIGHT, sideOf, type Graph, type GraphBox } from './graph'

const FONTS = [1.4, 1.1, 1]
/** ems between a node and its children, and between two children; the main branches' first */
const ACROSS = [3.4, 2.4]
const BETWEEN = [1.3, 0.6]
const at = <T>(list: readonly T[], depth: number) => list[Math.min(depth, list.length - 1)]!

export function mindMap(nodes: readonly DiagramNode[], hides: ReadonlyMap<string, number>): Graph {
  const kidsOf = nodes.map((_, i) => childIndexes(nodes, i))
  // later top-level nodes are main branches too
  kidsOf[0]!.push(...childIndexes(nodes, -1).slice(1))
  const boxes = new Map<number, GraphBox>()
  /** the height of `i` and all below it */
  const tall = new Map<number, number>()
  const stack = (kids: readonly number[], depth: number) =>
    kids.reduce((h, k) => h + tall.get(k)!, 0) + at(BETWEEN, depth) * Math.max(0, kids.length - 1)

  const measure = (i: number, depth: number, accent: number): void => {
    const font = at(FONTS, depth)
    const box = boxFor(
      nodes[i]!,
      { geometry: 'rounded-rect', accent, tone: depth < 2 ? 'solid' : 'tint', font },
      14,
      { width: 3 * font, height: 0 },
    )
    boxes.set(i, box)
    const kids = kidsOf[i]!
    kids.forEach((k, n) => measure(k, depth + 1, depth ? accent : n + 1))
    tall.set(i, Math.max(box.height, stack(kids, depth)))
  }
  measure(0, 0, 0)

  const graph: Graph = { boxes: [], links: [], labels: [] }
  /** the children of `i` beside it, centred on `middle`; returns the middle of first and last */
  const placeKids = (
    i: number,
    kids: readonly number[],
    dir: 1 | -1,
    middle: number,
    depth: number,
  ) => {
    const parent = boxes.get(i)!
    const edge = dir > 0 ? parent.x + parent.width : parent.x
    let y = middle - stack(kids, depth) / 2
    const centres = kids.map((k) => {
      const centre = place(k, edge + dir * at(ACROSS, depth), dir, y, depth + 1)
      y += tall.get(k)! + at(BETWEEN, depth)
      return centre
    })
    return (centres[0]! + centres.at(-1)!) / 2
  }
  /** `i` with its near edge at `x` in the band that starts at `top`; returns its centre */
  const place = (i: number, x: number, dir: 1 | -1, top: number, depth: number): number => {
    const box = boxes.get(i)!
    const band = tall.get(i)!
    box.x = dir > 0 ? x : x - box.width
    const kids = kidsOf[i]!
    const middle = kids.length ? placeKids(i, kids, dir, top + band / 2, depth) : top + band / 2
    const half = box.height / 2
    const centre = Math.min(Math.max(middle, top + half), top + band - half)
    box.y = centre - half
    return centre
  }

  const root = boxes.get(0)!
  root.x = -root.width / 2
  root.y = -root.height / 2
  const main = kidsOf[0]!
  let split = main.length
  for (let k = 1, best = Infinity; k <= main.length; k++) {
    const uneven = Math.abs(stack(main.slice(0, k), 0) - stack(main.slice(k), 0))
    if (uneven < best) [best, split] = [uneven, k]
  }
  if (split) placeKids(0, main.slice(0, split), 1, 0, 0)
  if (split < main.length) placeKids(0, main.slice(split), -1, 0, 0)

  const link = (i: number, k: number, depth: number, dir: 1 | -1): void => {
    const [from, to] = [boxes.get(i)!, boxes.get(k)!]
    const [fromSide, toSide] = dir > 0 ? ([RIGHT, LEFT] as const) : ([LEFT, RIGHT] as const)
    graph.links.push({
      id: `line:${to.node.id}`,
      from: from.node.id,
      to: to.node.id,
      fromSide,
      toSide,
      kind: 'curved',
      points: [sideOf(from, fromSide), sideOf(to, toSide)],
      vertical: false,
      arrow: false,
      accent: to.accent,
      width: depth ? 0.1 : 0.16,
    })
    for (const next of kidsOf[k]!) link(k, next, depth + 1, dir)
  }
  main.forEach((k, n) => link(0, k, 0, n < split ? 1 : -1))
  graph.boxes = nodes.map((_, i) => boxes.get(i)!)
  for (const box of graph.boxes) {
    const count = hides.get(box.node.id)
    if (count) graph.labels.push(hiddenLabel(box, count, box.x < root.x ? 'left' : 'right'))
  }
  return graph
}
