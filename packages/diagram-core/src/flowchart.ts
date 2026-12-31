// SPDX-License-Identifier: Apache-2.0
// The flowchart: runs of steps in a column, a decision's branches side by side
// (docs/spec/diagrams.md, Layouts). "Along" is the way the flow runs, "across" the other.
import { childIndexes, type DiagramNode, type ShownLink } from './model'
import {
  BOTTOM,
  boxFor,
  hiddenLabel,
  LABEL_FONT,
  largestEm,
  LEFT,
  RIGHT,
  sideOf,
  TOP,
  type Graph,
  type GraphBox,
  type GraphLabel,
  type Point,
  type Side,
} from './graph'
import { labelPlace, route, segmentsOf, type Drawn } from './route'
import { textSize } from './text-size'

/** ems between two steps, between two branches, and round a line that passes a branch */
const STEP = 2.2
const APART = 1.6
const PASS = 1.2
/** px: a flow whose text comes out smaller is turned into columns, if that helps this much */
const READABLE = 14
const WORTH = 1.3

interface Flow {
  from: number
  to: number
  /** the link into a branch of the decision it comes from: it turns right after the decision */
  branch: boolean
  labelled: boolean
}

/** a run of steps placed round its own axis (across 0) */
interface Run {
  ids: number[]
  lo: number
  hi: number
  end: number
  /** the nodes the run is left from */
  open: number[]
}

const SQUARE = { width: 6, height: 2.4 }

/** the links the outline's order draws */
export const flowsOf = (nodes: readonly DiagramNode[]): readonly Flow[] =>
  runsOf(nodes, false).flows

/** the nodes in one column, and the links their order draws */
function runsOf(nodes: readonly DiagramNode[], right: boolean) {
  const boxes = nodes.map((node) => {
    const decision = node.kind === 'decision'
    const round = node.kind === 'start' || node.kind === 'end'
    return boxFor(
      node,
      {
        geometry: decision ? 'diamond' : round ? 'terminator' : 'rect',
        accent: decision ? 1 : 0,
        tone: round || decision ? 'solid' : 'tint',
        font: 1,
      },
      decision ? 9 : 14,
      decision ? { width: 7, height: 4 } : SQUARE,
    )
  })
  const long = (i: number) => (right ? boxes[i]!.width : boxes[i]!.height)
  const broad = (i: number) => (right ? boxes[i]!.height : boxes[i]!.width)
  const labelSize = (text: string) => {
    const s = textSize(text, 9)
    return { width: s.width * LABEL_FONT + 0.3, height: s.height * LABEL_FONT }
  }
  const along: number[] = []
  const across: number[] = nodes.map(() => 0)
  const flows: Flow[] = []
  const linksOf = (i: number) => nodes[i]!.links ?? []

  const shift = (run: Run, by: number) => {
    for (const i of run.ids) across[i]! += by
    run.lo += by
    run.hi += by
  }

  const place = (
    items: readonly number[],
    from: number,
    reached: number[],
    branch: boolean,
  ): Run => {
    const run: Run = { ids: [], lo: 0, hi: 0, end: from, open: reached }
    const take = (r: Run) => {
      run.ids.push(...r.ids)
      run.lo = Math.min(run.lo, r.lo)
      run.hi = Math.max(run.hi, r.hi)
      run.end = Math.max(run.end, r.end)
      run.open = r.open
    }
    items.forEach((i, n) => {
      const label = nodes[i]!.label ? labelSize(nodes[i]!.label!) : undefined
      const before = n ? items[n - 1]! : reached[0]
      const step = (label ? (right ? label.width + 1.2 : label.height + 0.6) : 0) + STEP
      const start = run.end + (run.open.length || n ? step : 0)
      // of several links into the node, the label is on the decision's own or on the last
      const named = run.open.find((o) => o === before) ?? run.open.at(-1)
      for (const o of run.open)
        flows.push({ from: o, to: i, branch: branch && !n, labelled: o === named })
      along[i] = start
      take({
        ids: [i],
        lo: -broad(i) / 2,
        hi: Math.max(broad(i) / 2, label && !right ? label.width + 0.6 : 0),
        end: start + long(i),
        open: [i],
      })
      const kids = childIndexes(nodes, i)
      const node = nodes[i]!
      if (node.kind === 'decision') {
        const passes = kids.length + linksOf(i).length < 2
        if (kids.length) {
          const runs = kids.map((k) => place([k], run.end, [i], true))
          let edge = passes ? PASS : 0
          for (const r of runs) {
            shift(r, edge - r.lo)
            edge = r.hi + APART
          }
          if (!passes) {
            // the decision stands over the middle of its first and last branch
            const middle = (across[kids[0]!]! + across[kids.at(-1)!]!) / 2
            for (const r of runs) shift(r, -middle)
          }
          const open = runs.flatMap((r) => r.open)
          for (const r of runs) take(r)
          run.open = passes ? [i, ...open] : open
        } else if (!passes) run.open = []
      } else {
        if (kids.length) take(place(kids, run.end, node.kind === 'end' ? [] : [i], false))
        else if (linksOf(i).length || node.kind === 'end') run.open = []
      }
    })
    return run
  }

  const top = childIndexes(nodes, -1)
  const whole = place(top, 0, [], false)
  return { boxes, long, broad, labelSize, along, across, flows, top, whole }
}

export function flowchart(
  nodes: readonly DiagramNode[],
  right: boolean,
  width: number,
  height: number,
  hides: ReadonlyMap<string, number>,
): Graph {
  const runs = runsOf(nodes, right)
  const { boxes, long, broad, labelSize, along, across, flows, whole } = runs
  const at = new Map(nodes.map((n, i) => [n.id, i]))
  const turns = columns(runs.top)

  /** where the top run turns into a new column, and how each part moves */
  function columns(items: readonly number[]): Set<number> {
    // the last node of each item with all below it
    const parts = items.map((i, n) => {
      const next = items[n + 1] ?? nodes.length
      const ids = nodes.map((_, k) => k).slice(i, next)
      return {
        ids,
        start: along[i]!,
        end: Math.max(...ids.map((k) => along[k]! + long(k))),
        lo: Math.min(...ids.map((k) => across[k]! - broad(k) / 2)),
        hi: Math.max(...ids.map((k) => across[k]! + broad(k) / 2)),
      }
    })
    const [boxLong, boxBroad] = right ? [width, height] : [height, width]
    const largest = largestEm(width, height)
    const sizeOf = (length: number, breadth: number) =>
      Math.min(boxLong / length, boxBroad / breadth, largest)
    const one = sizeOf(whole.end, whole.hi - whole.lo)
    if (one >= READABLE) return new Set()
    /** a column may start at item n: one plain link reaches it, from a step alone in its row */
    const mayTurn = (n: number) => {
      const into = flows.filter((f) => f.to === items[n])
      return into.length === 1 && into[0]!.from === items[n - 1] && parts[n - 1]!.ids.length === 1
    }
    const GAP = 3
    let best = { size: one * WORTH, starts: [] as number[] }
    for (let count = 2; count <= Math.min(12, items.length); count++) {
      const length = whole.end / count
      const starts = [0]
      for (let n = 1; n < items.length; n++)
        if (mayTurn(n) && parts[n]!.end - parts[starts.at(-1)!]!.start > length * 1.02)
          starts.push(n)
      const groups = starts.map((s, g) => parts.slice(s, starts[g + 1]))
      const size = sizeOf(
        Math.max(...groups.map((g) => g.at(-1)!.end - g[0]!.start)),
        groups.reduce(
          (sum, g) => sum + Math.max(...g.map((p) => p.hi)) - Math.min(...g.map((p) => p.lo)) + GAP,
          -GAP,
        ),
      )
      if (size > best.size) best = { size, starts }
    }
    let edge = 0
    best.starts.forEach((s, g) => {
      const group = parts.slice(s, best.starts[g + 1])
      const lo = Math.min(...group.map((p) => p.lo))
      const hi = Math.max(...group.map((p) => p.hi))
      const back = group[0]!.start
      for (const p of group)
        for (const k of p.ids) {
          along[k]! -= back
          across[k]! += edge - lo
        }
      edge += hi - lo + GAP
    })
    return new Set(best.starts.slice(1).map((n) => items[n]!))
  }

  boxes.forEach((b, i) => {
    const [a, c] = [along[i]!, across[i]! - broad(i) / 2]
    ;[b.x, b.y] = right ? [a, c] : [c, a]
  })
  // before the links: their labels keep off them
  const counts = boxes.flatMap((b) => {
    const count = hides.get(b.node.id)
    return count ? [hiddenLabel(b, count, 'over')] : []
  })
  return drawLinks(nodes, boxes, flows, turns, at, right, labelSize, counts)
}

function drawLinks(
  nodes: readonly DiagramNode[],
  boxes: GraphBox[],
  flows: readonly Flow[],
  turns: ReadonlySet<number>,
  at: ReadonlyMap<string, number>,
  right: boolean,
  labelSize: (text: string) => { width: number; height: number },
  labels: GraphLabel[],
): Graph {
  const graph: Graph = { boxes, links: [], labels }
  const drawn: (Drawn & { label?: { id: string; text: string }; order: number[] })[] = []
  const add = (
    id: string,
    from: number,
    to: number,
    r: { points: Point[]; fromSide: Side; toSide: Side; vertical: boolean },
    label: { id: string; text: string } | undefined,
    order: number[],
  ) => {
    const [first, last] = [r.points[0]!, r.points.at(-1)!]
    const k = r.vertical ? 0 : 1
    const straight =
      Math.abs(first[k] - last[k]) < 0.01 &&
      (last[1 - k]! - first[1 - k]!) * (r.points[1]![1 - k]! - first[1 - k]!) > 0 &&
      r.fromSide !== r.toSide
    const points = straight ? [first, last] : r.points
    const ids = { from: nodes[from]!.id, to: nodes[to]!.id, fromSide: r.fromSide, toSide: r.toSide }
    drawn.push({ ...ids, points, ...(label ? { label } : {}), order })
    graph.links.push({
      id: graph.links.some((l) => l.id === id) ? '' : id,
      ...ids,
      kind: straight ? 'straight' : 'elbow',
      points,
      vertical: r.vertical,
      arrow: true,
      width: 0.1,
    })
  }
  const [out, into]: [Side, Side] = right ? [RIGHT, LEFT] : [BOTTOM, TOP]
  for (const f of flows) {
    const turned = turns.has(f.to)
    // a link to the next column leaves and arrives at the sides
    const [fromSide, toSide]: [Side, Side] = turned
      ? right
        ? [BOTTOM, TOP]
        : [RIGHT, LEFT]
      : [out, into]
    const vertical = right === turned
    const k = vertical ? 1 : 0
    const [start, end] = [sideOf(boxes[f.from]!, fromSide), sideOf(boxes[f.to]!, toSide)]
    const lane = turned ? end[k] - 1.5 : f.branch ? start[k] + STEP / 2 : end[k] - STEP / 2
    const [from, to] = [nodes[f.from]!.id, nodes[f.to]!.id]
    const label = f.labelled ? nodes[f.to]!.label : undefined
    add(
      f.labelled ? `line:${to}` : `line:${from}>${to}`,
      f.from,
      f.to,
      {
        points: vertical
          ? [start, [start[0], lane], [end[0], lane], end]
          : [start, [lane, start[1]], [lane, end[1]], end],
        fromSide,
        toSide,
        vertical,
      },
      label ? { id: `label:${to}`, text: label } : undefined,
      [2, 0, 1],
    )
  }
  for (const [i, node] of nodes.entries())
    for (const l of node.links ?? []) {
      const to = at.get(l.to)
      if (to === undefined || to === i) continue
      const ends = `${node.id}>${(l as ShownLink).of ?? l.to}`
      const text = l.label ? { id: `link:${ends}`, text: l.label } : undefined
      add(`line:${ends}`, i, to, route(boxes[i]!, boxes[to]!, boxes, drawn), text, [0, 1, 2])
    }
  const lines = drawn.flatMap((d) => segmentsOf(d.points))
  for (const d of drawn) {
    if (!d.label) continue
    const size = labelSize(d.label.text)
    const order = d.points.length === 2 ? [0] : d.order
    const place = labelPlace(d.points, order, size, boxes, lines, graph.labels)
    graph.labels.push({ ...place, ...d.label, fontSize: LABEL_FONT })
  }
  return graph
}
