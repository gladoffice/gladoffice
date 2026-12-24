// SPDX-License-Identifier: Apache-2.0
import { expect } from 'vitest'
import { layoutDiagram, type Diagram, type DiagramLayoutResult, type Rect } from '../src'

const EPS = 1e-6
const inside = (r: Rect, box: Rect, what: string) => {
  expect(r.x, `${what} left`).toBeGreaterThanOrEqual(box.x - EPS)
  expect(r.y, `${what} top`).toBeGreaterThanOrEqual(box.y - EPS)
  expect(r.x + r.width, `${what} right`).toBeLessThanOrEqual(box.x + box.width + EPS)
  expect(r.y + r.height, `${what} bottom`).toBeLessThanOrEqual(box.y + box.height + EPS)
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
