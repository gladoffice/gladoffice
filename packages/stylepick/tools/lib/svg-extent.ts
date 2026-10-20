// SPDX-License-Identifier: Apache-2.0
/**
 * Where an SVG's drawing lies: the centre of its outlines (by length) against the viewBox centre,
 * with group and element transforms applied. The ornament checker uses it to see that corners
 * face top left.
 */
import { absoluteCommands } from '@gladoffice/artboard/model'

type M = [number, number, number, number, number, number]
type Pt = [number, number]
const ID: M = [1, 0, 0, 1, 0, 0]
const mul = (a: M, b: M): M => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
]
const apply = (m: M, [x, y]: Pt): Pt => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

function parseTransform(t: string | undefined): M {
  let m = ID
  for (const [, fn, args] of (t ?? '').matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const n = args!
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number)
    let next: M = ID
    if (fn === 'translate') next = [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0]
    else if (fn === 'scale') next = [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0]
    else if (fn === 'matrix') next = n.slice(0, 6) as M
    else if (fn === 'rotate') {
      const r = ((n[0] ?? 0) * Math.PI) / 180
      const [cx, cy] = [n[1] ?? 0, n[2] ?? 0]
      next = mul(
        mul([1, 0, 0, 1, cx, cy], [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]),
        [1, 0, 0, 1, -cx, -cy],
      )
    }
    m = mul(m, next)
  }
  return m
}

const attr = (attrs: string, name: string) =>
  new RegExp(`(?:^|\\s)${name}\\s*=\\s*["']([^"']*)["']`).exec(attrs)?.[1]
const num = (attrs: string, name: string) => Number(attr(attrs, name) ?? 0)

/** The element's outline as polylines (curves by their control polygons). */
function outlines(tag: string, a: string): Pt[][] {
  switch (tag) {
    case 'path': {
      const out: Pt[][] = []
      let cur: Pt[] = []
      for (const c of absoluteCommands(attr(a, 'd') ?? '')) {
        if (c.op === 'M') {
          if (cur.length > 1) out.push(cur)
          cur = [[c.pts[0]!, c.pts[1]!]]
        } else if (c.op === 'Z') {
          if (cur.length) cur.push(cur[0]!)
        } else for (let i = 0; i < c.pts.length; i += 2) cur.push([c.pts[i]!, c.pts[i + 1]!])
      }
      if (cur.length > 1) out.push(cur)
      return out
    }
    case 'circle':
    case 'ellipse': {
      const r = num(a, 'r')
      const [rx, ry] = tag === 'circle' ? [r, r] : [num(a, 'rx'), num(a, 'ry')]
      const [cx, cy] = [num(a, 'cx'), num(a, 'cy')]
      return [
        Array.from({ length: 17 }, (_, i): Pt => [
          cx + rx * Math.cos((i * Math.PI) / 8),
          cy + ry * Math.sin((i * Math.PI) / 8),
        ]),
      ]
    }
    case 'rect': {
      const [x, y, w, h] = [num(a, 'x'), num(a, 'y'), num(a, 'width'), num(a, 'height')]
      return [
        [
          [x, y],
          [x + w, y],
          [x + w, y + h],
          [x, y + h],
          [x, y],
        ],
      ]
    }
    case 'line':
      return [
        [
          [num(a, 'x1'), num(a, 'y1')],
          [num(a, 'x2'), num(a, 'y2')],
        ],
      ]
    case 'polyline':
    case 'polygon': {
      const n = (attr(a, 'points') ?? '')
        .split(/[\s,]+/)
        .filter(Boolean)
        .map(Number)
      const pts: Pt[] = []
      for (let i = 0; i + 1 < n.length; i += 2) pts.push([n[i]!, n[i + 1]!])
      return [tag === 'polygon' && pts.length ? [...pts, pts[0]!] : pts]
    }
    default:
      return []
  }
}

/** The outlines' centre by length, and the viewBox centre. */
export function inkCentre(svg: string): {
  x: number
  y: number
  cx: number
  cy: number
  width: number
  height: number
  /** outline length; 0 when nothing is drawn */
  ink: number
} {
  const vb = (attr(/<svg\b([^>]*)>/.exec(svg)?.[1] ?? '', 'viewBox') ?? '0 0 100 100')
    .split(/[\s,]+/)
    .map(Number)
  let [sx, sy, total] = [0, 0, 0]
  const stack: M[] = [ID]
  for (const [, close, tag, attrs, self] of svg.matchAll(/<(\/)?([a-zA-Z]+)([^>]*?)(\/)?>/g)) {
    if (close) {
      if (tag === 'g' || tag === 'svg') stack.pop()
      continue
    }
    const m = mul(stack.at(-1)!, parseTransform(attr(attrs!, 'transform')))
    if ((tag === 'g' || tag === 'svg') && !self) {
      stack.push(tag === 'svg' ? ID : m)
      continue
    }
    for (const line of outlines(tag!, attrs!))
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [apply(m, line[i - 1]!), apply(m, line[i]!)]
        const length = Math.hypot(b[0] - a[0], b[1] - a[1])
        sx += ((a[0] + b[0]) / 2) * length
        sy += ((a[1] + b[1]) / 2) * length
        total += length
      }
  }
  const [cx, cy] = [vb[0]! + vb[2]! / 2, vb[1]! + vb[3]! / 2]
  const [width, height] = [vb[2]!, vb[3]!]
  return total
    ? { x: sx / total, y: sy / total, cx, cy, width, height, ink: total }
    : { x: cx, y: cy, cx, cy, width, height, ink: 0 }
}
