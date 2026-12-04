// SPDX-License-Identifier: Apache-2.0
/**
 * Regions for boolean ops (docs/spec/svg-editor.md, Boolean operations): path data
 * flattened into polygons and combined by `polygon-clipping` (MIT, loaded on first use
 * only), and back. DOM-free: the boolean op (`agent/boolean.ts`) and the Lottie import's
 * merge paths share it.
 */
import { applyMatrix, type Matrix } from '../model/geometry'
import type { Vec2 } from '../model/types'
import { flattenPathData } from './flatten'

// The motion library takes the flattener through here, so both share the `region` chunk and
// the flattener is no chunk of its own (svg-asset-library.md, 10).
export { flattenPathData }

type Pair = [number, number]
type Ring = Pair[]
type Polygon = Ring[]
export type MultiPolygon = Polygon[]
type Geom = Polygon | MultiPolygon
/** The functions of `polygon-clipping` the ops use. */
export interface Clipper {
  union(geom: Geom, ...geoms: Geom[]): MultiPolygon
  intersection(geom: Geom, ...geoms: Geom[]): MultiPolygon
  difference(subject: Geom, ...clips: Geom[]): MultiPolygon
  xor(geom: Geom, ...geoms: Geom[]): MultiPolygon
}

let loading: Promise<Clipper> | undefined
/** `polygon-clipping`, imported the first time a boolean op runs. */
export function loadClipper(): Promise<Clipper> {
  loading ??= import('polygon-clipping').then(
    (module) => ((module as unknown as { default?: Clipper }).default ?? module) as Clipper,
    (error: unknown) => {
      // a failed load (offline, a new deploy) is tried again next time
      loading = undefined
      throw error
    },
  )
  return loading
}

function signedArea(ring: Vec2[]): number {
  let sum = 0
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!
    const b = ring[(i + 1) % ring.length]!
    sum += a.x * b.y - b.x * a.y
  }
  return sum / 2
}

const asPolygon = (ring: Vec2[]): Polygon => [ring.map((p): Pair => [p.x, p.y])]

/** Path data in the space `matrix` maps from, as one region (its fill rule applied); null when unreadable. */
export function pathRegion(
  d: string,
  matrix: Matrix,
  fillRule: string | undefined,
  clip: Clipper,
): MultiPolygon | null {
  const rings = flattenPathData(d, matrix)
  if (!rings) return null
  if (rings.length === 0) return []
  if (fillRule === 'evenodd') {
    const [first, ...rest] = rings.map(asPolygon)
    return clip.xor(first!, ...rest)
  }
  // non-zero: rings wound like the largest one fill, rings wound against it cut holes
  const largest = rings.reduce((a, b) =>
    Math.abs(signedArea(b)) > Math.abs(signedArea(a)) ? b : a,
  )
  const sign = Math.sign(signedArea(largest))
  const filled = rings.filter((ring) => Math.sign(signedArea(ring)) !== -sign).map(asPolygon)
  const holes = rings.filter((ring) => Math.sign(signedArea(ring)) === -sign).map(asPolygon)
  if (!filled.length) return []
  const body = clip.union(filled[0]!, ...filled.slice(1))
  return holes.length ? clip.difference(body, ...holes) : body
}

const round = (value: number) => {
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? 0 : rounded
}

/** Path data for a region: one subpath per ring, holes kept. */
export function regionPathData(region: MultiPolygon, toLocal: Matrix): string {
  const parts: string[] = []
  for (const polygon of region)
    for (const ring of polygon) {
      const points = ring.slice(0, samePair(ring[0]!, ring.at(-1)!) ? -1 : undefined)
      if (points.length < 3) continue
      parts.push(
        points
          .map(([x, y], i) => {
            const p = applyMatrix(toLocal, { x, y })
            return `${i === 0 ? 'M' : 'L'}${round(p.x)} ${round(p.y)}`
          })
          .join(' ') + ' Z',
      )
    }
  return parts.join(' ')
}

const samePair = (a: Pair, b: Pair) => a[0] === b[0] && a[1] === b[1]
