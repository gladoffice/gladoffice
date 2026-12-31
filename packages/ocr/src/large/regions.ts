// SPDX-License-Identifier: Apache-2.0
// Text regions of a page from the detector's map, and the straightened pixels of one
// (docs/spec/native-compute.md, OCR with the large model). The steps and thresholds are
// PaddleOCR's DBPostProcess (Apache-2.0), rewritten.

export interface Pixels {
  data: Uint8Array | Uint8ClampedArray
  width: number
  height: number
}

export type Point = readonly [number, number]

/** A turned rectangle: its first corner, its side along the text and its side down the lines. */
export interface Region {
  at: Point
  along: Point
  down: Point
}

const THRESHOLD = 0.2 * 255
const MIN_SCORE = 0.45 * 255
const GROW = 1.4
/** a region taller than this many times its width is read from top to bottom */
const TALL = 1.5

export const lengthOf = ([x, y]: Point): number => Math.hypot(x, y)

/**
 * `region` of an RGBA picture drawn `width` × `height`, as RGB bytes: the mean of several points a
 * pixel when it gets smaller, between the four nearest when not. Outside the picture its edge.
 */
export function straighten(
  { data, width: sw, height: sh }: Pixels,
  { at, along, down }: Region,
  width: number,
  height: number,
  out = new Uint8Array(width * height * 3),
  stride = width,
): Uint8Array {
  const ux = along[0] / width
  const uy = along[1] / width
  const vx = down[0] / height
  const vy = down[1] / height
  const points = Math.max(1, Math.round(Math.max(Math.hypot(ux, uy), Math.hypot(vx, vy))))
  const weight = 1 / (points * points)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let r = 0
      let g = 0
      let b = 0
      for (let j = 0; j < points; j++)
        for (let i = 0; i < points; i++) {
          const px = x + (i + 0.5) / points
          const py = y + (j + 0.5) / points
          const fx = Math.min(sw - 1, Math.max(0, at[0] + px * ux + py * vx - 0.5))
          const fy = Math.min(sh - 1, Math.max(0, at[1] + px * uy + py * vy - 0.5))
          const x0 = points > 1 ? Math.round(fx) : Math.floor(fx)
          const y0 = points > 1 ? Math.round(fy) : Math.floor(fy)
          const p = (y0 * sw + x0) * 4
          if (points > 1) {
            r += data[p]!
            g += data[p + 1]!
            b += data[p + 2]!
            continue
          }
          const right = x0 + 1 < sw ? 4 : 0
          const below = y0 + 1 < sh ? sw * 4 : 0
          const wx = fx - x0
          const wy = fy - y0
          const mix = (c: number) =>
            (data[p + c]! * (1 - wx) + data[p + right + c]! * wx) * (1 - wy) +
            (data[p + below + c]! * (1 - wx) + data[p + below + right + c]! * wx) * wy
          r += mix(0)
          g += mix(1)
          b += mix(2)
        }
      const q = (y * stride + x) * 3
      out[q] = r * weight + 0.5
      out[q + 1] = g * weight + 0.5
      out[q + 2] = b * weight + 0.5
    }
  return out
}

const cross = (o: Point, a: Point, b: Point) =>
  (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

function hull(points: Point[]): Point[] {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = (list: Point[]) => {
    const chain: Point[] = []
    for (const p of list) {
      while (chain.length > 1 && cross(chain.at(-2)!, chain.at(-1)!, p) <= 0) chain.pop()
      chain.push(p)
    }
    return chain.slice(0, -1)
  }
  return [...half(points), ...half([...points].reverse())]
}

/** The smallest rectangle around `points`, its `along` side the one nearer to level. */
function smallestRectangle(points: Point[]): Region | null {
  const corners = hull(points)
  if (corners.length < 3) return null
  let best: Region | null = null
  let area = Infinity
  corners.forEach((from, i) => {
    const to = corners[(i + 1) % corners.length]!
    const length = Math.hypot(to[0] - from[0], to[1] - from[1])
    let u: Point = [(to[0] - from[0]) / length, (to[1] - from[1]) / length]
    if (Math.abs(u[0]) < Math.abs(u[1])) u = [-u[1], u[0]]
    if (u[0] < 0) u = [-u[0], -u[1]]
    const v: Point = [-u[1], u[0]]
    const us = corners.map((p) => p[0] * u[0] + p[1] * u[1])
    const vs = corners.map((p) => p[0] * v[0] + p[1] * v[1])
    const [u0, v0] = [Math.min(...us), Math.min(...vs)]
    const w = Math.max(...us) - u0
    const h = Math.max(...vs) - v0
    if (w * h >= area) return
    area = w * h
    best = {
      at: [u0 * u[0] + v0 * v[0], u0 * u[1] + v0 * v[1]],
      along: [u[0] * w, u[1] * w],
      down: [v[0] * h, v[1] * h],
    }
  })
  return best
}

/** the map's mean inside a region, the detector's own measure of how sure it is */
function scoreOf(map: Uint8Array, width: number, height: number, region: Region): number {
  const { at, along, down } = region
  const xs = [at[0], at[0] + along[0], at[0] + down[0], at[0] + along[0] + down[0]]
  const ys = [at[1], at[1] + along[1], at[1] + down[1], at[1] + along[1] + down[1]]
  const w2 = along[0] ** 2 + along[1] ** 2
  const h2 = down[0] ** 2 + down[1] ** 2
  let sum = 0
  let count = 0
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(height, Math.max(...ys)); y++)
    for (
      let x = Math.max(0, Math.floor(Math.min(...xs)));
      x < Math.min(width, Math.max(...xs));
      x++
    ) {
      const dx = x + 0.5 - at[0]
      const dy = y + 0.5 - at[1]
      const s = (dx * along[0] + dy * along[1]) / w2
      const t = (dx * down[0] + dy * down[1]) / h2
      if (s < 0 || s > 1 || t < 0 || t > 1) continue
      sum += map[y * width + x]!
      count++
    }
  return count ? sum / count : 0
}

/** the region with its sides pushed out: the detector marks the middle of a line only */
function grown({ at, along, down }: Region): Region {
  const w = lengthOf(along)
  const h = lengthOf(down)
  const by = (w * h * GROW) / (2 * (w + h))
  const [ux, uy] = [(along[0] / w) * by, (along[1] / w) * by]
  const [vx, vy] = [(down[0] / h) * by, (down[1] / h) * by]
  return {
    at: [at[0] - ux - vx, at[1] - uy - vy],
    along: [along[0] + 2 * ux, along[1] + 2 * uy],
    down: [down[0] + 2 * vx, down[1] + 2 * vy],
  }
}

/** The text regions of the detector's `map` (0–255), in the map's pixels. */
export function regionsOf(map: Uint8Array, width: number, height: number): Region[] {
  const seen = new Uint8Array(width * height)
  const regions: Region[] = []
  const stack: number[] = []
  for (let start = 0; start < map.length; start++) {
    if (seen[start] || map[start]! <= THRESHOLD) continue
    seen[start] = 1
    stack.push(start)
    // each row's ends are enough for the smallest rectangle
    const rows = new Map<number, [number, number]>()
    while (stack.length) {
      const p = stack.pop()!
      const x = p % width
      const y = (p - x) / width
      const row = rows.get(y)
      if (!row) rows.set(y, [x, x])
      else if (x < row[0]) row[0] = x
      else if (x > row[1]) row[1] = x
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++)
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          const n = ny * width + nx
          if (seen[n] || map[n]! <= THRESHOLD) continue
          seen[n] = 1
          stack.push(n)
        }
    }
    const points: Point[] = []
    for (const [y, [x0, x1]] of rows)
      points.push([x0, y], [x1 + 1, y], [x0, y + 1], [x1 + 1, y + 1])
    const region = smallestRectangle(points)
    if (!region || Math.min(lengthOf(region.along), lengthOf(region.down)) < 3) continue
    if (scoreOf(map, width, height, region) >= MIN_SCORE) regions.push(grown(region))
  }
  return regions
}

/** A map's region in the picture's pixels, turned to be read from top to bottom when it is tall. */
export function inPicture({ at, along, down }: Region, sx: number, sy: number): Region {
  const scaled = ([x, y]: Point): Point => [x * sx, y * sy]
  const region = { at: scaled(at), along: scaled(along), down: scaled(down) }
  if (lengthOf(region.down) < TALL * lengthOf(region.along)) return region
  const [ax, ay] = region.along
  return {
    at: [region.at[0] + ax, region.at[1] + ay],
    along: region.down,
    down: [-ax, -ay],
  }
}
