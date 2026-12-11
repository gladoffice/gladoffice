// SPDX-License-Identifier: Apache-2.0
// The maps' two projections and their routes (docs/spec/map-element.md, 2). Degrees in,
// unit-sphere coordinates out, y to the north.

export const PROJECTIONS = ['equal-earth', 'mercator'] as const
export type ProjectionId = (typeof PROJECTIONS)[number]
/** [longitude, latitude] in degrees */
export type LonLat = [number, number]

const RAD = Math.PI / 180
const MERCATOR_LAT = 85
// Equal Earth's polynomial (Šavrič, Patterson and Jenny, 2018)
const A1 = 1.340264
const A2 = -0.081106
const A3 = 0.000893
const A4 = 0.003796
const M = Math.sqrt(3) / 2

/** a longitude in [-180, 180]; +180 stays on the east edge, so a ring touching it is whole */
export function wrapLon(lon: number): number {
  const wrapped = ((((lon + 180) % 360) + 360) % 360) - 180
  return wrapped === -180 && lon > 0 ? 180 : wrapped
}

export function project(id: ProjectionId, lon: number, lat: number, lon0 = 0): [number, number] {
  const lambda = wrapLon(lon - lon0) * RAD
  if (id === 'mercator') {
    const phi = Math.max(-MERCATOR_LAT, Math.min(MERCATOR_LAT, lat)) * RAD
    return [lambda, Math.log(Math.tan(Math.PI / 4 + phi / 2))]
  }
  const theta = Math.asin(M * Math.sin(lat * RAD))
  const t2 = theta * theta
  const t6 = t2 * t2 * t2
  return [
    (lambda * Math.cos(theta)) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))),
    theta * (A1 + A2 * t2 + t6 * (A3 + A4 * t2)),
  ]
}

/** the world's edge, as a ring of points (the meridians opposite `lon0`, pole to pole) */
export function worldEdge(lon0 = 0, n = 90): LonLat[] {
  const right: LonLat[] = []
  const left: LonLat[] = []
  for (let i = 0; i <= n; i++) {
    const lat = -90 + (180 * i) / n
    right.push([lon0 + 179.999, lat])
    left.push([lon0 - 180, -lat])
  }
  return [...right, ...left]
}

const toVector = ([lon, lat]: LonLat) => [
  Math.cos(lat * RAD) * Math.cos(lon * RAD),
  Math.cos(lat * RAD) * Math.sin(lon * RAD),
  Math.sin(lat * RAD),
]

/** `n + 1` points along the great circle from `a` to `b` (slerp on the unit sphere) */
export function greatCircle(a: LonLat, b: LonLat, n = 64): LonLat[] {
  const va = toVector(a)
  const vb = toVector(b)
  const dot = Math.min(1, Math.max(-1, va[0]! * vb[0]! + va[1]! * vb[1]! + va[2]! * vb[2]!))
  const omega = Math.acos(dot)
  if (omega < 1e-9) return [a, b]
  const out: LonLat[] = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const ka = Math.sin((1 - t) * omega) / Math.sin(omega)
    const kb = Math.sin(t * omega) / Math.sin(omega)
    const [x, y, z] = [0, 1, 2].map((k) => ka * va[k]! + kb * vb[k]!) as [number, number, number]
    out.push([Math.atan2(y, x) / RAD, Math.atan2(z, Math.hypot(x, y)) / RAD])
  }
  out[0] = a
  out[n] = b
  return out
}

/**
 * a line broken where it crosses the meridian opposite `lon0` (the map's edge); a step
 * along the edge itself (Antarctica's ring runs from +180 to -180 at the pole) is no crossing
 */
export function splitAtSeam(line: LonLat[], lon0 = 0): LonLat[][] {
  const parts: LonLat[][] = [[]]
  let prev: number | undefined
  for (const p of line) {
    const lambda = wrapLon(p[0] - lon0)
    const onEdge = prev !== undefined && Math.abs(prev) > 179.99 && Math.abs(lambda) > 179.99
    if (prev !== undefined && Math.abs(lambda - prev) > 180 && !onEdge) parts.push([])
    parts[parts.length - 1]!.push(p)
    prev = lambda
  }
  return parts.filter((part) => part.length > 1)
}
