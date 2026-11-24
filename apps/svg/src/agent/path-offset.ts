// SPDX-License-Identifier: Apache-2.0
/**
 * Offset path (docs/spec/svg-effects.md, Path operations): a path's filled region grown
 * (or, for a negative distance, shrunk) by a distance in its own coordinates, with round
 * corners. The region is flattened within 0.1 px like a boolean op and swept by a disc:
 * every edge's band and every corner's disc are joined with the region, or taken from it,
 * by the same `polygon-clipping` the boolean ops load on first use.
 */
import { pathRegion, regionPathData, type Clipper, type MultiPolygon } from '../engine/region'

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

function band(a: Pair, b: Pair, radius: number): Pair[][] | null {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (length < 1e-9) return null
  const nx = (-(b[1] - a[1]) / length) * radius
  const ny = ((b[0] - a[0]) / length) * radius
  return [
    [
      pair(a[0] + nx, a[1] + ny),
      pair(b[0] + nx, b[1] + ny),
      pair(b[0] - nx, b[1] - ny),
      pair(a[0] - nx, a[1] - ny),
    ],
  ]
}

/** The region's outline swept by a disc of `radius`. */
function sweep(region: MultiPolygon, radius: number, clip: Clipper): MultiPolygon {
  const pieces: Pair[][][] = []
  for (const polygon of region)
    for (const ring of polygon)
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!
        const b = ring[(i + 1) % ring.length]!
        pieces.push(disc(a, radius))
        const strip = band(a, b, radius)
        if (strip) pieces.push(strip)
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
): { d: string; holes: boolean } | null {
  const read = pathRegion(d, IDENTITY, fillRule, clip)
  if (!read) return null
  const region: MultiPolygon = read.map((polygon) =>
    polygon.map((ring) => ring.map(([x, y]) => pair(x, y))),
  )
  if (distance === 0 || region.length === 0) {
    return { d: regionPathData(region, IDENTITY), holes: region.some((p) => p.length > 1) }
  }
  const swept = sweep(region, Math.abs(distance), clip)
  const result = distance > 0 ? clip.union(region, swept) : clip.difference(region, swept)
  return {
    d: regionPathData(result, IDENTITY),
    holes: result.some((polygon) => polygon.length > 1),
  }
}
