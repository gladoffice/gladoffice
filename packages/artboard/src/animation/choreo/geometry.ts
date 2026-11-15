// SPDX-License-Identifier: Apache-2.0
// The choreographer's page geometry (docs/spec/motion.md, 4.7): placed boxes, marquee bands
// and routes.
import type { CanvasElement, Page } from '../../types'

// ── geometry

export interface Box {
  x: number
  y: number
  w: number
  h: number
}
/**
 * A marquee's band (docs/spec/motion.md, 6.4 and 9.11): the widest one-line label, brand or
 * caption spanning 90 % of the page (a sentence never marquees)
 */
export function marqueeBand(placed: Placed[], width: number): Placed[] {
  const band = placed
    .filter(
      (p) =>
        p.el.type === 'text' &&
        ['label', 'brand', 'caption'].includes(p.el.role ?? '') &&
        !p.el.text.includes('\n') &&
        !/[.!?]\s*$/.test(p.el.text.trim()) &&
        p.box.w >= width * 0.9,
    )
    .sort((a, b) => b.box.w - a.box.w)[0]
  return band ? [band] : []
}

export interface Placed {
  el: CanvasElement
  box: Box
  /** the website band it sits in (its `section` kind, else '') */
  section: string
  sectionId: string
  /** the group it is in ('' at the top) */
  parent: string
}
export function place(page: Page): Map<string, Placed> {
  const out = new Map<string, Placed>()
  const walk = (
    els: readonly CanvasElement[],
    dx: number,
    dy: number,
    section: string,
    sid: string,
    parent = '',
  ) => {
    for (const el of els) {
      const box = { x: el.x + dx, y: el.y + dy, w: el.width, h: el.height }
      const sec = el.type === 'group' && el.role === 'section' ? (el.section ?? '') : section
      const id = el.type === 'group' && el.role === 'section' ? el.id : sid
      out.set(el.id, { el, box, section: sec, sectionId: id, parent })
      if (el.type === 'group') walk(el.children, box.x, box.y, sec, id, el.id)
    }
  }
  walk(page.elements, 0, 0, '', '')
  return out
}
export const area = (b: Box) => Math.max(0, b.w) * Math.max(0, b.h)

// ── routes (4.7): a path that passes near three or more nodes

interface Route {
  route: Placed
  /** px along the route, and its length */
  length: number
  /** each node's elements and where along the route (0–1) the head passes it */
  nodes: { parts: Placed[]; at: number }[]
  /** text near each node, by node */
  labels: Map<number, Placed[]>
  /** a flag, pin or summit at the route's end */
  mark?: Placed
}

/** the points of a path's data (0–100 in its box) in page px: ends and control points */
function pathPoints(p: Placed): { x: number; y: number }[] {
  const el = p.el as CanvasElement & { path?: string }
  const nums = (el.path ?? '').match(/-?\d*\.?\d+(?:e-?\d+)?/gi)?.map(Number) ?? []
  const out: { x: number; y: number }[] = []
  for (let i = 0; i + 1 < nums.length; i += 2)
    out.push({
      x: p.box.x + (nums[i]! / 100) * p.box.w,
      y: p.box.y + (nums[i + 1]! / 100) * p.box.h,
    })
  return out
}

/** the nearest point of a polyline to (x, y): its distance and its place along it (0–1) */
function nearest(points: { x: number; y: number }[], x: number, y: number) {
  let best = { d: Infinity, at: 0 }
  let run = 0
  const lengths: number[] = []
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    lengths.push(Math.hypot(b.x - a.x, b.y - a.y))
  }
  const total = lengths.reduce((s, l) => s + l, 0) || 1
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    const l = lengths[i - 1]!
    const k = l
      ? Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / (l * l)))
      : 0
    const d = Math.hypot(a.x + k * (b.x - a.x) - x, a.y + k * (b.y - a.y) - y)
    if (d < best.d) best = { d, at: (run + k * l) / total }
    run += l
  }
  return { ...best, total }
}

const HEADLINES = new Set(['title', 'subtitle', 'eyebrow', 'brand', 'nav', 'footer', 'date'])

/**
 * A route (4.7): a connector, ornament line or role-less shape drawn as a path across 40 %
 * of the page or more, with three or more nodes (shapes, pictures, cards) whose centres lie
 * within 6 % of the page of it; the text beside each node is its label.
 */
export function findRoute(placed: Map<string, Placed>, W: number, H: number): Route | null {
  const reach = 0.06 * Math.max(W, H)
  let best: Route | null = null
  for (const r of placed.values()) {
    const el = r.el as CanvasElement & { path?: string }
    if (el.type !== 'shape' || !el.path || el.hidden || el.role) continue
    if (el.deco && el.deco !== 'connector' && el.deco !== 'ornament-line') continue
    if (r.box.w < W * 0.4 && r.box.h < H * 0.4) continue
    const points = pathPoints(r)
    if (points.length < 3) continue
    const nodes: { parts: Placed[]; at: number }[] = []
    const texts: Placed[] = []
    let mark: Placed | undefined
    let length = 0
    for (const o of placed.values()) {
      if (o === r || o.el.hidden || (o.el.type === 'group' && o.el.role === 'section')) continue
      if (HEADLINES.has(o.el.role ?? '') || o.el.deco === 'ground' || o.el.deco === 'texture')
        continue
      if (Math.max(o.box.w, o.box.h) > Math.max(W, H) * 0.3) continue
      const c = nearest(points, o.box.x + o.box.w / 2, o.box.y + o.box.h / 2)
      length = c.total
      if (o.el.type === 'text') {
        texts.push(o)
        continue
      }
      if (c.d > reach) continue
      if (o.el.deco === 'ornament-line' && c.at > 0.9) {
        mark = o
        continue
      }
      const near = nodes.find((n) => Math.abs(n.at - c.at) < 0.03)
      if (near) near.parts.push(o)
      else nodes.push({ parts: [o], at: c.at })
    }
    if (nodes.length < 3) continue
    nodes.sort((a, b) => a.at - b.at)
    const labels = new Map<number, Placed[]>()
    for (const tx of texts) {
      const cx = tx.box.x + tx.box.w / 2
      const cy = tx.box.y + tx.box.h / 2
      let k = -1
      let d = Infinity
      nodes.forEach((n, i) => {
        for (const part of n.parts) {
          const dd = Math.hypot(part.box.x + part.box.w / 2 - cx, part.box.y + part.box.h / 2 - cy)
          if (dd < d) {
            d = dd
            k = i
          }
        }
      })
      if (k >= 0 && d <= reach * 2.2) labels.set(k, [...(labels.get(k) ?? []), tx])
    }
    if (!best || nodes.length > best.nodes.length)
      best = { route: r, length, nodes, labels, ...(mark ? { mark } : {}) }
  }
  return best
}
