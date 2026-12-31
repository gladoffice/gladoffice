// SPDX-License-Identifier: Apache-2.0
import { expect } from 'vitest'
import {
  layoutDiagram,
  layoutGraph,
  shownNodes,
  type Diagram,
  type DiagramLayoutResult,
  type Rect,
} from '../src'

const EPS = 1e-6
const inside = (r: Rect, box: Rect, what: string) => {
  expect(r.x, `${what} left`).toBeGreaterThanOrEqual(box.x - EPS)
  expect(r.y, `${what} top`).toBeGreaterThanOrEqual(box.y - EPS)
  expect(r.x + r.width, `${what} right`).toBeLessThanOrEqual(box.x + box.width + EPS)
  expect(r.y + r.height, `${what} bottom`).toBeLessThanOrEqual(box.y + box.height + EPS)
}

export const meets = (a: Rect, b: Rect) =>
  a.x < b.x + b.width - EPS &&
  b.x < a.x + a.width - EPS &&
  a.y < b.y + b.height - EPS &&
  b.y < a.y + a.height - EPS

/** what every mind map and flowchart keeps (docs/spec/diagrams.md, Layouts) */
export function checkGraph(d: Diagram, W: number, H: number) {
  const out = layoutGraph(d, W, H)
  const box = { x: 0, y: 0, width: W, height: H }
  const where = `${d.layout} of ${d.nodes.length} in ${W} x ${H}`
  expect(out.boxes.map((b) => b.node.id)).toEqual(shownNodes(d.nodes).nodes.map((n) => n.id))
  const all = [...out.boxes, ...out.labels]
  all.forEach((a, i) => {
    inside(a, box, where)
    for (const b of all.slice(i + 1)) if (meets(a, b)) expect.fail(`${where}: overlap`)
  })
  for (const b of out.boxes) {
    inside({ ...b.text, x: b.x + b.text.x, y: b.y + b.text.y }, b, `${where} text`)
    expect(b.font, where).toBeGreaterThan(0)
  }
  for (const l of out.links) {
    expect(l.points.length, where).toBeLessThanOrEqual(4)
    l.points.slice(1).forEach(([x, y], i) => {
      const [px, py] = l.points[i]!
      const r = {
        x: Math.min(x, px),
        y: Math.min(y, py),
        width: Math.abs(x - px),
        height: Math.abs(y - py),
      }
      inside(r, box, `${where} link`)
      if (l.kind === 'curved') return
      expect(Math.min(r.width, r.height), `${where} slant`).toBeLessThan(EPS)
      // a line has no area, and may touch the side of the box it joins
      const thin = { x: r.x, y: r.y, width: r.width + 0.1, height: r.height + 0.1 }
      for (const b of out.boxes)
        if (
          meets(thin, { x: b.x + 0.2, y: b.y + 0.2, width: b.width - 0.4, height: b.height - 0.4 })
        )
          expect.fail(`${where}: ${l.from} to ${l.to} through ${b.node.id}`)
    })
  }
  return out
}

/** the geometry invariants every layout keeps (docs/spec/smartart.md, Layouts) */
export function checkLayout(d: Diagram, W: number, H: number): DiagramLayoutResult {
  const out = layoutDiagram(d, W, H)
  const box = { x: 0, y: 0, width: W, height: H }
  const ids = out.nodes.map((n) => n.nodeId)
  expect(new Set(ids).size, `${d.layout} one item per node`).toBe(ids.length)
  const order = d.nodes.map((n) => n.id).filter((id) => ids.includes(id))
  expect(ids, `${d.layout} outline order`).toEqual(order)
  for (const n of out.nodes) {
    const where = `${d.layout} ${n.nodeId}`
    inside(n.text, box, `${where} text`)
    expect(n.text.width, where).toBeGreaterThan(0)
    expect(n.text.height, where).toBeGreaterThan(0)
    expect(n.text.fontSize, where).toBeGreaterThan(0)
    if (n.shape) {
      inside(n.shape, box, `${where} shape`)
      inside(n.text, n.shape, `${where} text in shape`)
    }
    if (n.picture) inside(n.picture, n.shape ?? box, `${where} picture`)
  }
  for (const c of out.connectors) {
    if (c.kind === 'line') {
      const r = {
        x: Math.min(c.x1, c.x2),
        y: Math.min(c.y1, c.y2),
        width: Math.abs(c.x2 - c.x1),
        height: Math.abs(c.y2 - c.y1),
      }
      inside(r, box, `${d.layout} line`)
    } else if (c.rotation === 0) inside(c, box, `${d.layout} arrow`)
  }
  return out
}
