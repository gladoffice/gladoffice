// SPDX-License-Identifier: Apache-2.0
import type { Layer } from '../pixels'
import { flattenPath, type PenPath } from '../tools/pen/path'
import type { OnPath } from './commit'

/** a text's path moved with its lettering by (dx, dy), its offset kept */
export const movedPath = ({ path, offset }: OnPath, dx: number, dy: number): OnPath => {
  const by = (p: [number, number] | null): [number, number] | null => p && [p[0] + dx, p[1] + dy]
  return {
    path: {
      closed: path.closed,
      anchors: path.anchors.map((a) => ({
        ...a,
        x: a.x + dx,
        y: a.y + dy,
        in: by(a.in),
        out: by(a.out),
      })),
    },
    offset,
  }
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const pair = (v: unknown): boolean =>
  v === null || (Array.isArray(v) && v.length === 2 && v.every(finite))

/** a text's path read from outside (a file's record), or null when it is not one */
export function onPathOf(v: unknown): OnPath | null {
  const o = v as { path?: { closed?: unknown; anchors?: unknown }; offset?: unknown } | null
  const anchors = o?.path?.anchors
  if (!o || !finite(o.offset) || typeof o.path?.closed !== 'boolean' || !Array.isArray(anchors))
    return null
  if (anchors.length < 2 || anchors.length > 10000) return null
  const ok = anchors.every((a: Record<string, unknown> | null) => {
    return (
      !!a &&
      finite(a.x) &&
      finite(a.y) &&
      pair(a.in) &&
      pair(a.out) &&
      typeof a.smooth === 'boolean'
    )
  })
  if (!ok) return null
  return {
    path: {
      closed: o.path.closed,
      anchors: anchors.map((a: Record<string, unknown>) => ({
        x: a.x as number,
        y: a.y as number,
        in: a.in as [number, number] | null,
        out: a.out as [number, number] | null,
        smooth: a.smooth as boolean,
      })),
    },
    offset: o.offset,
  }
}

/** the length of `path` up to `at`, counted in its segments (1.5: the middle of the second) */
export function pathLength({ anchors, closed }: PenPath, at: number): number {
  const ends = closed ? [...anchors, anchors[0]!] : anchors
  let length = 0
  for (let i = 0; i < at && i + 1 < ends.length; i++) {
    const points = flattenPath({ closed: false, anchors: [ends[i]!, ends[i + 1]!] })
    // evenly spaced in the segment's parameter, but for a straight one, which is even itself
    const steps = Math.min(1, at - i) * (points.length - 1)
    for (let k = 0; k < steps; k++) {
      const [[ax, ay], [bx, by]] = [points[k]!, points[k + 1]!]
      length += Math.hypot(bx - ax, by - ay) * Math.min(1, steps - k)
    }
  }
  return length
}

/** how far along `path` the point nearest (x, y) lies, when it is within `reach` px; else null */
function footOn(path: PenPath, x: number, y: number, reach: number): number | null {
  const points = flattenPath(path)
  if (path.closed && points.length) points.push(points[0]!)
  let best: { d: number; along: number } | null = null
  let along = 0
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, ay] = points[i]!
    const [bx, by] = points[i + 1]!
    const len = Math.hypot(bx - ax, by - ay)
    const t = len
      ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len ** 2))
      : 0
    const d = Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay))
    if (d <= reach && (!best || d < best.d)) best = { d, along: along + t * len }
    along += len
  }
  return best && best.along
}

/**
 * the path a Text click at (x, y) types on: the work path, else the topmost visible path
 * shape layer's outline within `reach` px; a copy (the text keeps it), the click's foot its offset
 */
export function pathAt(
  workPath: PenPath | null,
  layers: readonly Layer[],
  x: number,
  y: number,
  reach: number,
): OnPath | null {
  const candidates = [
    ...(workPath ? [workPath] : []),
    ...[...layers]
      .reverse()
      .flatMap((l) =>
        l.visible && l.shape?.geometry.kind === 'path' ? l.shape.geometry.paths : [],
      ),
  ]
  for (const path of candidates) {
    if (path.anchors.length < 2) continue
    const offset = footOn(path, x, y, reach)
    if (offset !== null) return { path: JSON.parse(JSON.stringify(path)) as PenPath, offset }
  }
  return null
}

/** a character laid on a path: its baseline's left end and its turn (radians) */
interface Placed {
  index: number
  x: number
  y: number
  angle: number
}

/**
 * Characters of `advances` laid one after the other along `path` from `offset` px: each
 * turned to the path's direction at its middle, its middle on the path; the ones that would
 * run past the end are left out, and a closed path is gone round once
 * (docs/spec/image-editor.md, Tools › Text: type on a path).
 */
export function alongPath(path: PenPath, offset: number, advances: number[]): Placed[] {
  const points = flattenPath(path)
  if (path.closed && points.length) points.push(points[0]!)
  const lengths = [0]
  for (let i = 1; i < points.length; i++)
    lengths.push(
      lengths[i - 1]! +
        Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]),
    )
  const total = lengths[lengths.length - 1]!
  if (total <= 0) return []
  const start = path.closed ? ((offset % total) + total) % total : offset
  const at = (s: number) => {
    const d = path.closed ? s % total : s
    // the segment the distance falls in; a corner belongs to the segment after it
    let i = 0
    while (i < lengths.length - 2 && d >= lengths[i + 1]!) i++
    const [ax, ay] = points[i]!
    const [bx, by] = points[i + 1]!
    const len = lengths[i + 1]! - lengths[i]! || 1
    const t = (d - lengths[i]!) / len
    return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, angle: Math.atan2(by - ay, bx - ax) }
  }
  const out: Placed[] = []
  let run = 0
  for (let index = 0; index < advances.length; index++) {
    const a = advances[index]!
    if (path.closed ? run + a > total : start + run + a > total) break
    const mid = at(start + run + a / 2)
    out.push({
      index,
      x: mid.x - (Math.cos(mid.angle) * a) / 2,
      y: mid.y - (Math.sin(mid.angle) * a) / 2,
      angle: mid.angle,
    })
    run += a
  }
  return out
}
