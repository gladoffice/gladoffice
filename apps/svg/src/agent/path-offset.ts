// SPDX-License-Identifier: Apache-2.0
/**
 * Offset path (docs/spec/svg-effects.md, Path operations): a path's filled region grown
 * (or, for a negative distance, shrunk) by a distance in its own coordinates, with round
 * corners. The region is flattened within 0.1 px like a boolean op and swept by a disc:
 * every edge's band and every corner's disc are joined with the region, or taken from it,
 * by the same `polygon-clipping` the boolean ops load on first use.
 */
import { pathRegion, regionPathData, type Clipper, type MultiPolygon } from '../engine/region'
import { DEFAULT_MITER_LIMIT, type OffsetCorners } from '../engine/path-ops'

const IDENTITY = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
/** Points on a corner's disc; the polygon stays within 1 % of the distance. */
const DISC_POINTS = 24

type Pair = [number, number]

/** Points snap to a 1/1024 px grid: the clipper's sweep fails on near-equal coordinates. */
const snap = (value: number) => Math.round(value * 1024) / 1024
const pair = (x: number, y: number): Pair => [snap(x), snap(y)]

function disc([x, y]: Pair, radius: number): Pair[][] {
  const ring: Pair[] = []
  for (let i = 0; i < DISC_POINTS; i++) {
    const angle = (i / DISC_POINTS) * Math.PI * 2
    ring.push(pair(x + radius * Math.cos(angle), y + radius * Math.sin(angle)))
  }
  return [ring]
}

const normal = (a: Pair, b: Pair, radius: number): Pair | null => {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1])
  return length < 1e-9
    ? null
    : [(-(b[1] - a[1]) / length) * radius, ((b[0] - a[0]) / length) * radius]
}

function band(a: Pair, b: Pair, radius: number): Pair[][] | null {
  const n = normal(a, b, radius)
  if (!n) return null
  const [nx, ny] = n
  return [
    [
      pair(a[0] + nx, a[1] + ny),
      pair(b[0] + nx, b[1] + ny),
      pair(b[0] - nx, b[1] - ny),
      pair(a[0] - nx, a[1] - ny),
    ],
  ]
}

/**
 * A bevel or miter corner: the quad between the two edges' bands on both sides of the
 * vertex, and for a miter the point where the outer band edges meet, unless that lies more
 * than `miterLimit` times the distance away.
 */
function corner(
  previous: Pair,
  [x, y]: Pair,
  next: Pair,
  radius: number,
  { join, miterLimit = DEFAULT_MITER_LIMIT }: OffsetCorners,
): Pair[][][] {
  const n1 = normal(previous, [x, y], radius)
  const n2 = normal([x, y], next, radius)
  if (!n1 || !n2) return []
  // the four band ends around the vertex in angular order, so the ring never crosses itself
  const points = [n1, n2, [-n1[0], -n1[1]] as Pair, [-n2[0], -n2[1]] as Pair]
  points.sort((p, q) => Math.atan2(p[1], p[0]) - Math.atan2(q[1], q[0]))
  const pieces = [[points.map(([dx, dy]) => pair(x + dx, y + dy))]]
  const denominator = radius * radius + n1[0] * n2[0] + n1[1] * n2[1]
  if (join !== 'miter' || denominator < 1e-12) return pieces
  const scale = (radius * radius) / denominator
  const miter: Pair = [(n1[0] + n2[0]) * scale, (n1[1] + n2[1]) * scale]
  if (Math.hypot(miter[0], miter[1]) > miterLimit * radius) return pieces
  // n is the left normal: a left turn opens its gap on the right, a right turn on the left
  const turn = (x - previous[0]) * (next[1] - y) - (y - previous[1]) * (next[0] - x)
  const side = turn > 0 ? -1 : 1
  pieces.push([
    [
      pair(x + side * n1[0], y + side * n1[1]),
      pair(x + side * miter[0], y + side * miter[1]),
      pair(x + side * n2[0], y + side * n2[1]),
    ],
  ])
  return pieces
}

/** The region's outline swept by a disc of `radius`, or with bevel or miter corners. */
function sweep(
  region: MultiPolygon,
  radius: number,
  clip: Clipper,
  corners: OffsetCorners,
): MultiPolygon {
  const pieces: Pair[][][] = []
  for (const polygon of region)
    for (const raw of polygon) {
      // a bevel needs real neighbours: repeated points (and a closing copy) are dropped
      const ring = raw.filter((p, i) => {
        const q = raw.at(i - 1)!
        return raw.length < 2 || p[0] !== q[0] || p[1] !== q[1]
      })
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!
        const b = ring[(i + 1) % ring.length]!
        if (corners.join === 'round') pieces.push(disc(a, radius))
        else pieces.push(...corner(ring.at(i - 1)!, a, b, radius, corners))
        const strip = band(a, b, radius)
        if (strip) pieces.push(strip)
      }
    }
  if (pieces.length === 0) return []
  return clip.union(pieces[0]!, ...pieces.slice(1))
}

/**
 * The path data offset by `distance` (its own units; negative shrinks), and whether it has
 * holes (so it is filled even-odd). Null when the data cannot be read; '' when nothing is left.
 */
export function offsetPathData(
  d: string,
  distance: number,
  fillRule: string | undefined,
  clip: Clipper,
  corners: OffsetCorners = { join: 'round' },
): { d: string; holes: boolean } | null {
  const read = pathRegion(d, IDENTITY, fillRule, clip)
  if (!read) return null
  const region: MultiPolygon = read.map((polygon) =>
    polygon.map((ring) => ring.map(([x, y]) => pair(x, y))),
  )
  if (distance === 0 || region.length === 0) {
    return { d: regionPathData(region, IDENTITY), holes: region.some((p) => p.length > 1) }
  }
  const swept = sweep(region, Math.abs(distance), clip, corners)
  const result = distance > 0 ? clip.union(region, swept) : clip.difference(region, swept)
  return {
    d: regionPathData(result, IDENTITY),
    holes: result.some((polygon) => polygon.length > 1),
  }
}
