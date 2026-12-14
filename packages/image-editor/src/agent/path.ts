// SPDX-License-Identifier: Apache-2.0
/**
 * The agent's stroke paths cut to the picture (docs/spec/image-editor.md, AI → Retouch ops,
 * Strokes and outlines): a brush of radius `r` paints nothing beyond `r` px outside the
 * picture, so each segment is clipped to the picture grown by `r` before its dabs are laid,
 * and the dabs' work stays bounded however far a point lies. What is left is a list of runs:
 * the stroke lifts between them, so no line is drawn where the path was outside.
 */

/** x, y, and what a stroke's point may carry more (a pen's pressure, a time), cut with it */
type Point = [number, number, ...number[]]

/** how long the path inside the picture may be, in multiples of the picture's width plus height */
const LENGTH_FACTOR = 100

interface ClippedPath {
  /** the parts of the path inside the grown picture, each in order, each painted as one stroke */
  runs: Point[][]
  /** the runs' length, px */
  length: number
  /** the most `length` may be */
  limit: number
}

/** the part [t0, t1] of a → b inside [x0, x1] × [y0, y1] (Liang–Barsky), or null */
function clip(
  a: Point,
  b: Point,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): [number, number] | null {
  let t0 = 0
  let t1 = 1
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  for (const [p, q] of [
    [-dx, a[0] - x0],
    [dx, x1 - a[0]],
    [-dy, a[1] - y0],
    [dy, y1 - a[1]],
  ] as const) {
    if (p === 0) {
      if (q < 0) return null
      continue
    }
    const t = q / p
    if (p < 0) t0 = Math.max(t0, t)
    else t1 = Math.min(t1, t)
    if (t0 > t1) return null
  }
  return [t0, t1]
}

/** `path` cut to the `width` × `height` picture grown by `r` on every side */
function clipPath(path: readonly Point[], width: number, height: number, r: number): ClippedPath {
  const [x0, y0, x1, y1] = [-r, -r, width + r, height + r]
  const inside = ([x, y]: Point) => x >= x0 && y >= y0 && x <= x1 && y <= y1
  const runs: Point[][] = []
  let run: Point[] | null = null
  let length = 0
  if (inside(path[0]!)) runs.push((run = [path[0]!]))
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!
    const b = path[i]!
    const t = clip(a, b, x0, y0, x1, y1)
    if (!t) {
      run = null
      continue
    }
    // a point without a pressure is at full pressure, whatever its neighbour's
    const own = (p: Point, q: Point, i: number) => p[i] ?? (i === 2 ? 1 : q[i]!)
    const at = (k: number) =>
      Array.from({ length: Math.max(a.length, b.length) }, (_, i) => {
        const u = own(a, b, i)
        return u + (own(b, a, i) - u) * k
      }) as unknown as Point
    const from = at(t[0])
    const to = at(t[1])
    length += Math.hypot(to[0] - from[0], to[1] - from[1])
    if (run && t[0] === 0) run.push(to)
    else runs.push((run = [from, to]))
    if (t[1] < 1) run = null
  }
  return { runs, length, limit: LENGTH_FACTOR * (width + height) }
}

/** the runs of `path` a brush of radius `r` paints; `fail` makes the rejection of a path wholly outside or too long */
export function strokeRuns(
  path: readonly Point[],
  width: number,
  height: number,
  r: number,
  fail: (message: string) => Error,
): Point[][] {
  const { runs, length, limit } = clipPath(path, width, height, r)
  if (!runs.length) throw fail(`the path lies outside the ${width} × ${height} picture`)
  if (length > limit)
    throw fail(
      `the path is ${Math.round(length)} px long inside the picture: at most ${limit} px (split it into several ops)`,
    )
  return runs
}
