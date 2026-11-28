// SPDX-License-Identifier: Apache-2.0
// Trace binary ink into open strokes and closed loops through its skeleton.
import type { SubPath } from './types'

interface Point {
  x: number
  y: number
}

function chamfer(ink: Uint8Array, stride: number): Int32Array {
  const distance = new Int32Array(ink.length)
  for (let i = stride + 1; i < ink.length - stride - 1; i++) {
    if (!ink[i]) continue
    distance[i] = Math.min(
      distance[i - 1]! + 3,
      distance[i - stride - 1]! + 4,
      distance[i - stride]! + 3,
      distance[i - stride + 1]! + 4,
    )
  }
  for (let i = ink.length - stride - 2; i > stride; i--) {
    if (!ink[i]) continue
    distance[i] = Math.min(
      distance[i]!,
      distance[i + 1]! + 3,
      distance[i + stride + 1]! + 4,
      distance[i + stride]! + 3,
      distance[i + stride - 1]! + 4,
    )
  }
  return distance
}

function neighborhoodRules() {
  const thinning = [new Uint8Array(256), new Uint8Array(256)] as const
  const connections = new Uint8Array(256)
  const degrees = new Uint8Array(256)
  for (let pattern = 0; pattern < 256; pattern++) {
    let count = 0
    let transitions = 0
    let links = pattern
    for (let bit = 0; bit < 8; bit++) {
      const ink = (pattern >> bit) & 1
      count += ink
      if (!ink && pattern & (1 << ((bit + 1) % 8))) transitions++
      // A diagonal through a filled corner would add a triangle to a single stroke.
      if (bit & 1 && pattern & ((1 << (bit - 1)) | (1 << ((bit + 1) % 8)))) {
        links &= ~(1 << bit)
      } else {
        degrees[pattern] = degrees[pattern]! + ink
      }
    }
    connections[pattern] = links
    if (count < 2 || count > 6 || transitions !== 1) continue
    const north = pattern & 1
    const east = pattern & 4
    const south = pattern & 16
    const west = pattern & 64
    thinning[0][pattern] = Number(!(east && south && (north || west)))
    thinning[1][pattern] = Number(!(north && west && (east || south)))
  }
  return { thinning, connections, degrees }
}

const { thinning, connections, degrees } = neighborhoodRules()
const phases = [0, 1] as const

// Clockwise from north, with one bit per neighbour.
function neighborhood(ink: Uint8Array, i: number, stride: number): number {
  const north = i - stride
  const south = i + stride
  return (
    ink[north]! |
    (ink[north + 1]! << 1) |
    (ink[i + 1]! << 2) |
    (ink[south + 1]! << 3) |
    (ink[south]! << 4) |
    (ink[south - 1]! << 5) |
    (ink[i - 1]! << 6) |
    (ink[north - 1]! << 7)
  )
}

function thin(ink: Uint8Array, distance: Int32Array, stride: number, offsets: number[]): void {
  const pending = new Uint8Array(ink.length)
  const candidates = [new Int32Array(ink.length), new Int32Array(ink.length)] as const
  const counts: [number, number] = [0, 0]
  const removed = new Int32Array(ink.length)
  let boundary = 0
  // Eligible boundary pixels have a cardinal background neighbour, at distance 3.
  for (let i = 0; i < distance.length; i++) {
    if (distance[i] !== 3) continue
    pending[i] = 3
    candidates[0][boundary] = candidates[1][boundary] = i
    boundary++
  }
  counts[0] = counts[1] = boundary

  // Each Zhang–Suen pass rechecks only pixels whose neighbourhood has changed.
  while (counts[0] || counts[1]) {
    for (const pass of phases) {
      const flag = 1 << pass
      let count = 0
      for (let j = 0; j < counts[pass]; j++) {
        const i = candidates[pass][j]!
        pending[i] = pending[i]! & ~flag
        if (!ink[i]) continue
        if (thinning[pass][neighborhood(ink, i, stride)]) removed[count++] = i
      }
      counts[pass] = 0
      for (let j = 0; j < count; j++) ink[removed[j]!] = 0
      let first = counts[0]
      let second = counts[1]
      for (let j = 0; j < count; j++) {
        const pixel = removed[j]!
        for (let d = 0; d < 8; d++) {
          const i = pixel + offsets[d]!
          const state = pending[i]!
          if (!ink[i] || state === 3) continue
          if (!(state & 1)) candidates[0][first++] = i
          if (!(state & 2)) candidates[1][second++] = i
          pending[i] = 3
        }
      }
      counts[0] = first
      counts[1] = second
    }
  }
}

function skeletonGraph(ink: Uint8Array, stride: number) {
  const links = new Uint8Array(ink.length)
  const degree = new Uint8Array(ink.length)
  const pixels = new Int32Array(ink.length)
  let count = 0
  for (let i = 0; i < ink.length; i++) {
    if (!ink[i]) continue
    pixels[count++] = i
    const pattern = neighborhood(ink, i, stride)
    links[i] = connections[pattern]!
    degree[i] = degrees[pattern]!
  }
  return { pixels: pixels.subarray(0, count), links, degree }
}

function junctionCenters(
  pixels: Int32Array,
  links: Uint8Array,
  degree: Uint8Array,
  distance: Int32Array,
  stride: number,
  offsets: number[],
): Uint32Array {
  const centers = new Uint32Array(links.length)
  for (const i of pixels) {
    if (degree[i]! < 3 || centers[i]) continue
    // Merge adjacent junction pixels within one neighbourhood of the first pixel.
    const x = i % stride
    const y = Math.floor(i / stride)
    const cluster = [i]
    centers[i] = i
    let center = i
    for (let j = 0; j < cluster.length; j++) {
      const pixel = cluster[j]!
      if (distance[pixel]! > distance[center]!) center = pixel
      for (let d = 0; d < 8; d++) {
        if (!(links[pixel]! & (1 << d))) continue
        const next = pixel + offsets[d]!
        if (degree[next]! < 3 || centers[next]) continue
        if (Math.abs((next % stride) - x) > 1 || Math.abs(Math.floor(next / stride) - y) > 1)
          continue
        centers[next] = i
        cluster.push(next)
      }
    }
    for (const pixel of cluster) centers[pixel] = center
  }
  return centers
}

function walkSkeleton(
  pixels: Int32Array,
  offsets: number[],
  links: Uint8Array,
  degree: Uint8Array,
) {
  const paths: number[][] = []
  for (const i of pixels) {
    if (degree[i] === 2) continue
    if (!degree[i]) paths.push([i])
    while (links[i]) paths.push(walk(i))
  }
  for (const i of pixels) {
    if (links[i]) paths.push(walk(i))
  }
  return paths

  function walk(start: number): number[] {
    const pixels = [start]
    let i = start
    do {
      const direction = 31 - Math.clz32(links[i]! & -links[i]!)
      const next = i + offsets[direction]!
      links[i] = links[i]! & ~(1 << direction)
      links[next] = links[next]! & ~(1 << ((direction + 4) % 8))
      pixels.push(next)
      i = next
    } while (i !== start && degree[i] === 2)
    return pixels
  }
}

// The chamfer distance ends at a background pixel centre, half a pixel beyond the ink.
const widthAt = (distance: number) => Math.max(1, (2 * distance) / 3 - 1)

function medianWidth(pixels: Int32Array, distance: Int32Array, shortestSide: number): number {
  const counts = new Uint32Array(3 * Math.ceil(shortestSide / 2) + 1)
  for (const i of pixels) {
    const value = distance[i]!
    counts[value] = counts[value]! + 1
  }
  const size = pixels.length
  let total = 0
  let lower = 0
  for (let value = 1; value < counts.length; value++) {
    total += counts[value]!
    if (!lower && total > (size - 1) / 2) lower = value
    if (total > size / 2) return widthAt((lower + value) / 2)
  }
  return 1
}

function pixelCenter(pixel: number, stride: number): Point {
  return { x: (pixel % stride) - 0.5, y: Math.floor(pixel / stride) - 0.5 }
}

function isSpur(path: number[], degree: Uint8Array, distance: Int32Array, stride: number): boolean {
  const start = path[0]!
  const end = path.at(-1)!
  const junction = degree[start] === 1 ? end : start
  const tip = junction === start ? end : start
  if (degree[tip] !== 1 || degree[junction]! < 3) return false
  const limit = 1.5 * widthAt(distance[junction]!)
  if (path.length - 1 >= limit) return false
  let length = 0
  for (let j = 1; j < path.length; j++) {
    const step = Math.abs(path[j]! - path[j - 1]!)
    length += step === 1 || step === stride ? 1 : Math.SQRT2
  }
  return length < limit
}

function joinPaths(paths: number[][], degree: Uint8Array, distance: Int32Array, stride: number) {
  const junctions = new Map<number, { end: number; x: number; y: number }[]>()
  const mates = new Int32Array(paths.length * 2).fill(-1)
  for (let index = 0; index < paths.length; index++) {
    const path = paths[index]!
    const closed = path[0] === path.at(-1)
    const sampleCount = path.length - Number(closed)
    for (let side = 0; side < 2; side++) {
      const last = path.length - 1
      const pixel = path[side ? last : 0]!
      if (degree[pixel]! < 3) continue
      const x = pixel % stride
      const y = Math.floor(pixel / stride)
      const reachSquared = Math.max(4, widthAt(distance[pixel]!)) ** 2
      let dx = 0
      let dy = 0
      let lengthSquared = 0
      for (let j = 1; j < sampleCount; j++) {
        const next = path[side ? last - j : j]!
        dx = (next % stride) - x
        dy = Math.floor(next / stride) - y
        lengthSquared = dx * dx + dy * dy
        if (lengthSquared >= reachSquared) break
      }
      const length = Math.sqrt(lengthSquared)
      const arm = { end: 2 * index + side, x: dx / length, y: dy / length }
      const arms = junctions.get(pixel)
      if (arms) arms.push(arm)
      else junctions.set(pixel, [arm])
    }
  }

  for (const arms of junctions.values()) {
    while (arms.length > 1) {
      let a = -1
      let b = -1
      let best = -Math.sqrt(3) / 2
      for (let i = 0; i < arms.length - 1; i++) {
        const left = arms[i]!
        for (let j = i + 1; j < arms.length; j++) {
          const right = arms[j]!
          const dot = left.x * right.x + left.y * right.y
          if (dot < best) {
            a = i
            b = j
            best = dot
          }
        }
      }
      if (a < 0) break
      const from = arms[a]!.end
      const to = arms[b]!.end
      mates[from] = to
      mates[to] = from
      arms.splice(b, 1)
      arms.splice(a, 1)
    }
  }

  const used = new Uint8Array(paths.length)
  const joined: number[][] = []
  for (let end = 0; end < mates.length; end++) {
    if (mates[end] === -1 && !used[end >> 1]) joined.push(follow(end))
  }
  for (let i = 0; i < paths.length; i++) {
    if (!used[i]) joined.push(follow(2 * i))
  }
  return joined

  function follow(end: number): number[] {
    if (mates[end] === -1 && mates[end ^ 1] === -1) {
      used[end >> 1] = 1
      return paths[end >> 1]!
    }
    const pixels: number[] = []
    while (end >= 0 && !used[end >> 1]) {
      const path = paths[end >> 1]!
      const reverse = end & 1
      used[end >> 1] = 1
      for (let j = pixels.length ? 1 : 0; j < path.length; j++) {
        pixels.push(path[reverse ? path.length - 1 - j : j]!)
      }
      end = mates[end ^ 1]!
    }
    return pixels
  }
}

function simplify(points: Point[], tolerance: number): Point[] {
  const last = points.length - 1
  const keep = new Uint8Array(points.length)
  keep[0] = keep[last] = 1
  const stack = [0, last]
  while (stack.length) {
    const end = stack.pop()!
    const start = stack.pop()!
    const a = points[start]!
    const b = points[end]!
    const dx = b.x - a.x
    const dy = b.y - a.y
    const lengthSquared = dx * dx + dy * dy || 1
    let max = tolerance * tolerance
    let split = -1
    for (let i = start + 1; i < end; i++) {
      const x = points[i]!.x - a.x
      const y = points[i]!.y - a.y
      const t = Math.max(0, Math.min(1, (x * dx + y * dy) / lengthSquared))
      const distanceSquared = (x - dx * t) ** 2 + (y - dy * t) ** 2
      if (distanceSquared > max) {
        max = distanceSquared
        split = i
      }
    }
    if (split !== -1) {
      keep[split] = 1
      stack.push(start, split, split, end)
    }
  }
  return points.filter((_, i) => keep[i])
}

function fitPath(pixels: number[], stride: number, tolerance: number): SubPath {
  if (pixels.length <= 2) {
    return [
      { type: 'M', ...pixelCenter(pixels[0]!, stride) },
      { type: 'L', ...pixelCenter(pixels.at(-1)!, stride) },
    ]
  }
  const original = pixels.map((pixel) => pixelCenter(pixel, stride))
  return fitOutline(original, pixels[0] === pixels.at(-1), tolerance)
}

export function fitOutline(original: Point[], closed: boolean, tolerance: number): SubPath {
  let points = simplify(original, tolerance)
  if (closed) {
    if (points.length < 4) points = original
    points.pop()
  }
  const path: SubPath = [{ type: 'M', ...points[0]! }]
  if (points.length <= 2 && !closed) {
    path.push({ type: 'L', ...points.at(-1)! })
    return path
  }

  const count = points.length
  const tangents = points.map((point, i): Point | null => {
    if (!closed && (i === 0 || i === count - 1)) return null
    const prev = points[(i + count - 1) % count]!
    const next = points[(i + 1) % count]!
    const dx = point.x - prev.x
    const dy = point.y - prev.y
    const ex = next.x - point.x
    const ey = next.y - point.y
    const before = Math.hypot(dx, dy)
    const after = Math.hypot(ex, ey)
    // Turns over 60° get separate controls along each leg.
    if (dx * ex + dy * ey < 0.5 * before * after) return null
    const scale = Math.min(before, after) / 6
    return { x: scale * (dx / before + ex / after), y: scale * (dy / before + ey / after) }
  })
  for (let i = 0; i < count - Number(!closed); i++) {
    const next = (i + 1) % count
    const a = points[i]!
    const b = points[next]!
    const straight = { x: (b.x - a.x) / 3, y: (b.y - a.y) / 3 }
    const out = tangents[i] ?? straight
    const into = tangents[next] ?? straight
    path.push({
      type: 'C',
      x1: a.x + out.x,
      y1: a.y + out.y,
      x2: b.x - into.x,
      y2: b.y - into.y,
      ...b,
    })
  }
  if (closed) path.push({ type: 'Z' })
  return path
}

export function centerlines(
  mask: Uint8Array,
  width: number,
  height: number,
  options?: { smoothness?: number },
): { subpaths: SubPath[]; strokeWidth: number } {
  const stride = width + 2
  const ink = new Uint8Array(stride * (height + 2))
  for (let y = 0; y < height; y++) {
    ink.set(mask.subarray(y * width, (y + 1) * width), (y + 1) * stride + 1)
  }
  const offsets = [-stride, 1 - stride, 1, stride + 1, stride, stride - 1, -1, -stride - 1]
  const distance = chamfer(ink, stride)
  thin(ink, distance, stride, offsets)
  const { pixels, links, degree } = skeletonGraph(ink, stride)
  const strokeWidth = medianWidth(pixels, distance, Math.min(width, height))
  const centers = junctionCenters(pixels, links, degree, distance, stride, offsets)
  const paths = walkSkeleton(pixels, offsets, links, degree).filter((path) => {
    const start = centers[path[0]!]!
    const end = centers[path.at(-1)!]!
    if (path.length === 2 && start && start === end) return false
    if (isSpur(path, degree, distance, stride)) return false
    if (start) path[0] = start
    if (end) path[path.length - 1] = end
    return true
  })
  const tolerance = 0.5 + (options?.smoothness ?? 60) / 50
  const subpaths = joinPaths(paths, degree, distance, stride).map((path) =>
    fitPath(path, stride, tolerance),
  )
  return { subpaths, strokeWidth }
}
