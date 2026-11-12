// SPDX-License-Identifier: Apache-2.0
// The Pen's work path (docs/spec/picture-editor.md, Full picture editor › More selection
// tools): anchors joined by cubic Bézier segments, flattened into a polyline for the
// selection, the fill and the stroke.
import type { Point } from '../../transform'

/** a point of the path; its handles are absolute picture points, null on a corner's side */
export interface Anchor {
  x: number
  y: number
  in: Point | null
  out: Point | null
  /** the handles stay opposite each other when one is moved (false once Alt broke them) */
  smooth: boolean
}

export interface PenPath {
  anchors: Anchor[]
  closed: boolean
}

/** the cubic from `a` to `b` as points after `a`, about one every 2 px of its control polygon */
function segment(a: Anchor, b: Anchor, out: Point[]): void {
  const [x1, y1] = a.out ?? [a.x, a.y]
  const [x2, y2] = b.in ?? [b.x, b.y]
  if (!a.out && !b.in) return void out.push([b.x, b.y])
  const length = Math.hypot(x1 - a.x, y1 - a.y) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(b.x - x2, b.y - y2)
  const n = Math.max(2, Math.min(256, Math.ceil(length / 2)))
  for (let k = 1; k <= n; k++) {
    const t = k / n
    const u = 1 - t
    const [c0, c1, c2, c3] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
    out.push([c0 * a.x + c1 * x1 + c2 * x2 + c3 * b.x, c0 * a.y + c1 * y1 + c2 * y2 + c3 * b.y])
  }
}

/** the path as a polyline; a closed path ends with the segment back to its first point */
export function flattenPath({ anchors, closed }: PenPath): Point[] {
  if (!anchors.length) return []
  const points: Point[] = [[anchors[0]!.x, anchors[0]!.y]]
  for (let i = 1; i < anchors.length; i++) segment(anchors[i - 1]!, anchors[i]!, points)
  if (closed && anchors.length > 1) segment(anchors.at(-1)!, anchors[0]!, points)
  return points
}

/** `p` mirrored about the anchor */
export const mirror = (a: Anchor, [x, y]: Point): Point => [2 * a.x - x, 2 * a.y - y]

/** moves a handle; a smooth anchor turns its other handle to stay opposite, keeping its length */
export function moveHandle(a: Anchor, which: 'in' | 'out', to: Point, broken: boolean): void {
  a[which] = to
  if (broken) a.smooth = false
  const other = which === 'in' ? 'out' : 'in'
  const o = a[other]
  if (!a.smooth || !o) return
  const len = Math.hypot(o[0] - a.x, o[1] - a.y)
  const d = Math.hypot(to[0] - a.x, to[1] - a.y)
  if (d) a[other] = [a.x - ((to[0] - a.x) / d) * len, a.y - ((to[1] - a.y) / d) * len]
}

/** moves an anchor with its handles */
export function moveAnchor(a: Anchor, x: number, y: number): void {
  const dx = x - a.x
  const dy = y - a.y
  a.x = x
  a.y = y
  if (a.in) a.in = [a.in[0] + dx, a.in[1] + dy]
  if (a.out) a.out = [a.out[0] + dx, a.out[1] + dy]
}
