// SPDX-License-Identifier: Apache-2.0
/**
 * The grid form (docs/spec/video.md, 14, Layers): a straight-line wireframe tube along z with
 * a rectangular cross-section, `spread` half its width and `radius` half its height. The
 * first strands are longitudinal lines spread evenly round the rectangle from a corner (by
 * its written, un-keyed size: keys move the walls and their lines with them); the
 * last `gridRings` are cross rings (closed rectangles) that travel towards +z by `phase` +
 * `flow` × seconds units and come back at the far end. Pure, like the other forms.
 */
import type { ResolvedLayer } from './params'

const RAD = Math.PI / 180
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
/** units over which light fades in at a line's ends and a ring's ends of travel */
const FADE = 170

/** how many of a grid's `n` strands are cross rings: `freq` a 1000 units, leaving 4 lines */
export function gridRings(layer: ResolvedLayer, n: number): number {
  const want = Math.round((2 * layer.length * layer.freq) / 1000)
  return Math.max(0, Math.min(n - 4, want))
}

/** the point `u` units round a `hw` × `hh` (half-size) rectangle from its corner (−hw, −hh) */
function onRect(u: number, hw: number, hh: number): [number, number] {
  const w = 2 * hw
  const h = 2 * hh
  if (u <= w) return [-hw + u, -hh]
  u -= w
  if (u <= h) return [hw, -hh + u]
  u -= h
  if (u <= w) return [hw - u, hh]
  return [-hw, hh - (u - w)]
}

/**
 * A ring's point `j` of `segs` + 1 round the rectangle, closed (the last is the first), its
 * pieces shared out over the four walls by their lengths so that every corner is a point.
 */
function ringPoint(j: number, segs: number, hw: number, hh: number): [number, number] {
  const w = 2 * hw
  const h = 2 * hh
  const per = 2 * (w + h)
  if (per <= 0) return [0, 0]
  if (segs < 4) return onRect(((j % segs) / segs) * per, hw, hh)
  // pieces on the two side walls, then the rest over the top and bottom (each wall one at least)
  const ch = Math.max(1, Math.min(Math.floor((segs - 2) / 2), Math.round((segs * h) / per)))
  const cw = Math.max(1, Math.floor((segs - 2 * ch) / 2))
  const ends = [cw, cw + ch, 2 * cw + ch, segs]
  let side = 0
  while (side < 3 && j > ends[side]!) side++
  const before = side ? ends[side - 1]! : 0
  const t = Math.min(1, (j - before) / (ends[side]! - before))
  const a = CORNERS[side]!
  const b = CORNERS[side + 1]!
  // exact at the corners: a at t 0, b at t 1
  return [(a[0] * (1 - t) + b[0] * t) * hw, (a[1] * (1 - t) + b[1] * t) * hh]
}

/** the rectangle's corners in shares of its half-size, round from (−1, −1) and back */
const CORNERS: [number, number][] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
]

/**
 * Grid strand `i` of `n` at `seconds` in the layer's own space, as `strandPoints` writes a
 * strand: its `layer.points` points to `out` (x, y, z) and their end fades to `along`.
 * `rev` (the strand's reveal) scales the cross-section.
 */
export function gridPoints(
  layer: ResolvedLayer,
  i: number,
  n: number,
  rev: number,
  seconds: number,
  out: Float32Array,
  along: Float32Array,
): void {
  const M = layer.points
  const hw = Math.abs(layer.spread) * rev
  const hh = layer.radius * rev
  const L = layer.length
  const spin = layer.spin + layer.turn * RAD * seconds
  const cs = Math.cos(spin)
  const sn = Math.sin(spin)
  const rings = gridRings(layer, n)
  const lines = n - rings
  const write = (j: number, x: number, y: number, z: number) => {
    out[j * 3] = spin ? x * cs - y * sn : x
    out[j * 3 + 1] = spin ? x * sn + y * cs : y
    out[j * 3 + 2] = z
  }
  if (i < lines) {
    // spread evenly round the written rectangle, then moved with its walls: keying the width
    // squeezes the lines on the floor and ceiling together, as film 01's slit
    const w0 = Math.abs(layer.rest.spread) || 1
    const h0 = Math.abs(layer.rest.radius) || 1
    const [x0, y0] = onRect((i / lines) * 4 * (w0 + h0), w0, h0)
    const x = (x0 / w0) * hw
    const y = (y0 / h0) * hh
    for (let j = 0; j < M; j++) {
      const a = M > 1 ? -L + (2 * L * j) / (M - 1) : 0
      along[j] = clamp01((L - Math.abs(a)) / FADE)
      write(j, x, y, a)
    }
    return
  }
  // a ring: one gap after the one before, travelled and wrapped over the tube's length
  const span = 2 * L
  const travel = layer.phase + layer.flow * seconds
  const at = span > 0 ? (((((i - lines) * span) / rings + travel) % span) + span) % span : 0
  const fade = span > 0 ? clamp01(Math.min(at, span - at) / FADE) : 1
  const segs = M - 1
  for (let j = 0; j < M; j++) {
    const [x, y] = ringPoint(j, segs, hw, hh)
    along[j] = fade
    write(j, x, y, at - L)
  }
}
