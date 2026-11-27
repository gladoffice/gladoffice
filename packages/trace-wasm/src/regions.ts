// SPDX-License-Identifier: Apache-2.0
// Simplify connected colour regions and compact the traced palette.
import { deltaE, srgbToOklab } from './oklab'
import { NONE, type LabelMap, type Rgb } from './types'

export function minRegionArea(detail: number, width: number, height: number): number {
  const areaAt800 = 640 * (2 / 640) ** (detail / 100)
  return Math.max(2, Math.round((areaAt800 * width * height) / (800 * 800)))
}

/** a mark (mergeSmallRegions) differs this much (OKLab ΔE) from all its neighbours */
const MARK_CONTRAST = 0.12
/** and covers at least this many pixels */
const MARK_AREA = 4

function rootOf(parents: Uint32Array, id: number): number {
  while (parents[id] !== id) {
    const parent = parents[id]!
    id = parents[id] = parents[parent]!
  }
  return id
}

/**
 * Specks under `minArea` join a neighbour. With `marks`, a compact speck that stands out
 * from all around it and has the colour of a large region close by stays: a dot or accent
 * belongs to its letter.
 */
export function mergeSmallRegions(map: LabelMap, minArea: number, marks = false): LabelMap {
  if (minArea <= 1) return map
  const { width, height } = map
  const labels = map.labels.slice()
  const n = labels.length
  const starts = new Uint32Array(n + 1)
  const stops = new Uint32Array(n + 1)
  const colors = new Uint8Array(n + 1)
  colors[0] = NONE
  const parents = new Uint32Array(n + 1)
  const rowEnds = new Uint32Array(height + 1)
  const components = new Uint32Array(n)
  const lineLength = 4 * Math.sqrt(minArea)
  // a speck joins the neighbour of the closest colour (the longest border among equals)
  const lab = map.palette.map((c) => srgbToOklab(...c))
  const k = lab.length
  const distance = new Float32Array(k * k)
  for (let a = 0; a < k; a++)
    for (let b = 0; b < k; b++) distance[a * k + b] = deltaE(lab[a]!, lab[b]!)

  for (let round = 0; round < 4; round++) {
    // Horizontal runs are already connected. Union like-coloured runs that overlap the previous row.
    let runs = 0
    for (let y = 0; y < height; y++) {
      const row = y * width
      const rowEnd = row + width
      const previousEnd = rowEnds[y]!
      let above = y === 0 ? 1 : rowEnds[y - 1]! + 1
      for (let start = row; start < rowEnd;) {
        const label = labels[start]!
        let stop = start + 1
        while (stop < rowEnd && labels[stop] === label) stop++

        const run = ++runs
        starts[run] = start
        stops[run] = stop
        colors[run] = label
        parents[run] = label === NONE ? 0 : run
        if (label !== NONE && y > 0) {
          while (above <= previousEnd && stops[above]! + width <= start) above++
          let root = run
          for (let other = above; other <= previousEnd && starts[other]! + width < stop; other++) {
            if (colors[other] !== label) continue
            const neighbor = rootOf(parents, other)
            if (root > neighbor) {
              parents[root] = neighbor
              root = neighbor
            } else parents[neighbor] = root
          }
        }
        start = stop
      }
      rowEnds[y + 1] = runs
    }

    const heads = new Uint32Array(runs + 1)
    const links = new Uint32Array(runs + 1)
    const areas = new Uint32Array(runs + 1)
    for (let run = 1; run <= runs; run++) {
      const root = rootOf(parents, run)
      const start = starts[run]!
      const stop = stops[run]!
      if (stop === start + 1) components[start] = root
      else components.fill(root, start, stop)
      if (root === 0) continue
      links[run] = heads[root]!
      heads[root] = run
      areas[root] = areas[root]! + stop - start
    }

    /**
     * A thin run of one colour along the edge between two others (an anti-aliased edge's
     * pixels that took a third colour, such as a teal line down a cream letter on navy) is
     * no line: a drawn line has one colour on both sides.
     */
    const edgeSliver = (root: number) => {
      const seen = new Map<number, number>()
      const note = (q: number) => {
        const c = colors[components[q]!]!
        if (c !== colors[root]) seen.set(c, (seen.get(c) ?? 0) + 1)
      }
      for (let run = heads[root]!; run !== 0; run = links[run]!) {
        const start = starts[run]!
        const stop = stops[run]!
        const x = start % width
        if (x > 0) note(start - 1)
        if (stop < start - x + width) note(stop)
        for (let q = start; q < stop; q++) {
          if (q >= width) note(q - width)
          if (q + width < n) note(q + width)
        }
      }
      const counts = [...seen.values()].sort((a, b) => b - a)
      const total = counts.reduce((a, b) => a + b, 0)
      return counts.length >= 2 && counts[1]! >= total * 0.25
    }
    /** a compact speck, with a large region of its colour within a few of its sizes */
    const isMark = (root: number) => {
      const area = areas[root]!
      if (area < MARK_AREA) return false
      let left = width
      let right = 0
      let top = height
      let bottom = 0
      for (let run = heads[root]!; run !== 0; run = links[run]!) {
        const start = starts[run]!
        const x = start % width
        const y = (start - x) / width
        left = Math.min(left, x)
        right = Math.max(right, x + stops[run]! - start - 1)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
      }
      const w = right - left + 1
      const h = bottom - top + 1
      if (Math.max(w, h) > 4 * Math.min(w, h) || area < 0.3 * w * h) return false
      const reach = Math.ceil(5 * Math.max(w, h, Math.sqrt(minArea)))
      const color = colors[root]!
      for (let y = Math.max(0, top - reach); y <= Math.min(height - 1, bottom + reach); y++)
        for (let x = Math.max(0, left - reach); x <= Math.min(width - 1, right + reach); x++) {
          const other = components[y * width + x]!
          if (other !== root && colors[other] === color && areas[other]! >= minArea) return true
        }
      return false
    }
    const targets = new Uint32Array(runs + 1)
    const candidates = new Uint32Array(runs)
    let candidateCount = 0
    for (let root = 1; root <= runs; root++) {
      const area = areas[root]!
      if (area === 0) continue
      targets[root] = root
      if (area >= minArea) continue
      if (area >= lineLength) {
        let left = width
        let right = 0
        let top = height
        let bottom = 0
        for (let run = heads[root]!; run !== 0; run = links[run]!) {
          const start = starts[run]!
          const x = start % width
          const y = (start - x) / width
          left = Math.min(left, x)
          right = Math.max(right, x + stops[run]! - start - 1)
          top = Math.min(top, y)
          bottom = Math.max(bottom, y)
        }
        const length = Math.max(right - left, bottom - top) + 1
        if (length >= lineLength && area <= 3 * length && !edgeSliver(root)) continue
      }
      candidates[candidateCount++] = root
    }
    if (candidateCount === 0) break

    const border = new Uint32Array(runs + 1)
    const stamps = new Uint32Array(runs + 1)
    let id: number
    let best: number
    let longest: number
    let closest: number
    let touchesNone: boolean
    function addBorder(other: number): void {
      if (other === id) return
      if (other === 0) {
        touchesNone = true
        return
      }
      const length = stamps[other] === id ? border[other]! + 1 : 1
      stamps[other] = id
      border[other] = length
      const d = distance[colors[id]! * k + colors[other]!]!
      if (
        d < closest ||
        (d === closest && (length > longest || (length === longest && other < best)))
      ) {
        closest = d
        longest = length
        best = other
      }
    }
    let anotherRound = false
    for (let i = 0; i < candidateCount; i++) {
      id = candidates[i]!
      const pixel = starts[heads[id]!]!
      if (areas[id] === 1 && pixel >= width && pixel + width < n) {
        const x = pixel % width
        const up = components[pixel - width]!
        if (
          x > 0 &&
          x + 1 < width &&
          components[pixel - 1] === up &&
          components[pixel + 1] === up &&
          components[pixel + width] === up
        ) {
          targets[id] = up
          anotherRound ||= up !== 0 && areas[up]! < minArea
          continue
        }
      }

      best = 0
      longest = 0
      closest = Infinity
      touchesNone = false
      for (let run = heads[id]!; run !== 0; run = links[run]!) {
        const start = starts[run]!
        const stop = stops[run]!
        const x = start % width
        if (x > 0) addBorder(components[start - 1]!)
        if (stop < start - x + width) addBorder(components[stop]!)
        if (start >= width) {
          for (let q = start - width; q < stop - width; q++) addBorder(components[q]!)
        }
        if (start + width < n) {
          for (let q = start + width; q < stop + width; q++) addBorder(components[q]!)
        }
      }
      if (marks && closest > MARK_CONTRAST && isMark(id)) {
        targets[id] = id
        continue
      }
      if (best !== 0 || touchesNone) {
        targets[id] = best
        anotherRound ||= best !== 0 && areas[best]! < minArea
      }
    }

    // Shared borders are symmetric. With ties favouring the earlier component, only mutual choices can cycle.
    if (anotherRound) {
      for (let i = 0; i < candidateCount; i++) {
        const id = candidates[i]!
        const other = targets[id]!
        if (other > id && targets[other] === id) {
          const keep = areas[other]! > areas[id]! ? other : id
          targets[keep] = keep
        }
      }
    }

    for (let i = 0; i < candidateCount; i++) {
      const id = candidates[i]!
      const target = targets[id]!
      if (id === target) continue
      const label = colors[target]!
      const first = heads[id]!
      if (areas[id] === 1) labels[starts[first]!] = label
      else
        for (let run = first; run !== 0; run = links[run]!)
          labels.fill(label, starts[run]!, stops[run]!)
    }
    if (!anotherRound) break
  }

  return { ...map, labels }
}

export function vote3(map: LabelMap): LabelMap {
  const { width, height, labels } = map
  const out = labels.slice()
  const stamps = new Uint32Array(256)
  const counts = new Uint8Array(256)
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - 1)
    const bottom = Math.min(height - 1, y + 1)
    for (let x = 0; x < width; x++) {
      const p = y * width + x
      if (labels[p] === NONE) continue
      const stamp = p + 1
      const left = Math.max(0, x - 1)
      const right = Math.min(width - 1, x + 1)
      for (let row = top; row <= bottom; row++) {
        const end = row * width + right
        for (let q = row * width + left; q <= end; q++) {
          const label = labels[q]!
          const count = stamps[label] === stamp ? counts[label]! + 1 : 1
          stamps[label] = stamp
          counts[label] = count
          if (count === 5) out[p] = label
        }
      }
    }
  }
  return { ...map, labels: out }
}

export function dropUnused(map: LabelMap): LabelMap {
  const used = new Uint8Array(256)
  for (let p = 0; p < map.labels.length; p++) used[map.labels[p]!] = 1
  const indices = new Uint8Array(256)
  indices[NONE] = NONE
  const palette: Rgb[] = []
  for (let i = 0; i < map.palette.length; i++) {
    if (used[i] === 0) continue
    indices[i] = palette.length
    palette.push(map.palette[i]!)
  }
  if (palette.length === map.palette.length) return map
  return { ...map, palette, labels: map.labels.map((label) => indices[label]!) }
}

/** No region: the `Regions` label of a pixel that has no colour */
export const NO_REGION = 0xffffffff

/**
 * The connected regions (4-connected, one colour each) of a label map, in paint order:
 * the picture's background first, then by the area of the region's colour, then the largest
 * first, so a region inside another lies above it. `color[r]` is region r's
 * palette index.
 */
export interface Regions {
  width: number
  height: number
  labels: Uint32Array
  color: Uint8Array
  scale: number
}

/** `flat`: a graphic, whose split colours may lie under what splits them (layUnder) */
export function regionsOf(map: LabelMap, flat = false): Regions {
  const { width, height, labels } = map
  const n = labels.length
  const parent = new Int32Array(n)
  for (let p = 0; p < n; p++) parent[p] = p
  const root = (p: number) => {
    while (parent[p] !== p) p = parent[p] = parent[parent[p]!]!
    return p
  }
  const join = (a: number, b: number) => {
    const ra = root(a)
    const rb = root(b)
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb)
  }
  for (let p = 0; p < n; p++) {
    const l = labels[p]!
    if (l === NONE) continue
    if (p % width > 0 && labels[p - 1] === l) join(p, p - 1)
    if (p >= width && labels[p - width] === l) join(p, p - width)
  }
  const area = new Uint32Array(n)
  const edge = new Uint32Array(n)
  for (let p = 0; p < n; p++) {
    if (labels[p] === NONE) continue
    const r = root(p)
    area[r]!++
    const x = p % width
    if (x === 0 || x === width - 1 || p < width || p >= n - width) edge[r]!++
  }
  const roots: number[] = []
  for (let p = 0; p < n; p++) if (area[p]) roots.push(p)
  // the picture's background (a region along a quarter of its border or more) first, then
  // the largest first; equal areas keep reading order, so the result is deterministic
  const back = (r: number) => Number(edge[r]! * 2 >= width + height)
  // a colour split into pieces by what lies on it (a disc under a star) sorts by all of its
  // pieces, so it stays under what splits it
  const colorArea = new Float64Array(256)
  for (const r of roots) if (!back(r)) colorArea[labels[r]!]! += area[r]!
  // a colour whose pieces, with one region that lies on them, fill their joint outline (a
  // disc under a star) goes under that region, however large it is
  const under = flat ? layUnder(map, roots, area, root, back) : new Map<number, number>()
  const total = (r: number) => colorArea[labels[r]!]! + (under.get(labels[r]!) ?? 0)
  roots.sort((a, b) => back(b) - back(a) || total(b) - total(a) || area[b]! - area[a]! || a - b)
  const order = new Uint32Array(n)
  const color = new Uint8Array(roots.length)
  roots.forEach((r, i) => {
    order[r] = i
    color[i] = labels[r]!
  })
  const out = new Uint32Array(n).fill(NO_REGION)
  for (let p = 0; p < n; p++) if (labels[p] !== NONE) out[p] = order[root(p)]!
  return { width, height, labels: out, color, scale: map.scale }
}

/**
 * For each colour in two or more pieces: when its convex hull is filled by the colour and
 * one other region (95 %), that region lies on it; the extra area that sorts the colour
 * under it (colour → area to add).
 */
function layUnder(
  { width, height, labels }: LabelMap,
  roots: number[],
  area: Uint32Array,
  root: (p: number) => number,
  back: (r: number) => number,
): Map<number, number> {
  const size = width * height
  const pieces = new Map<number, number>()
  const colorArea = new Map<number, number>()
  for (const r of roots) {
    if (back(r) || area[r]! < size * 0.0005) continue
    const c = labels[r]!
    pieces.set(c, (pieces.get(c) ?? 0) + 1)
    colorArea.set(c, (colorArea.get(c) ?? 0) + area[r]!)
  }
  const out = new Map<number, number>()
  for (const [c, count] of pieces) {
    if (count < 2) continue
    // the hull of the colour's pixels, from each row's ends
    const points: [number, number][] = []
    for (let y = 0; y < height; y++) {
      let left = -1
      let right = -1
      for (let x = 0; x < width; x++)
        if (labels[y * width + x] === c) {
          if (left < 0) left = x
          right = x
        }
      if (left >= 0) points.push([left, y], [right + 1, y], [left, y + 1], [right + 1, y + 1])
    }
    const hull = convex(points)
    if (hull.length < 3) continue
    // count the pixels in the hull, row by row
    const inside = new Map<number, number>()
    let hullArea = 0
    let own = 0
    for (let y = 0; y < height; y++) {
      const [from, to] = span(hull, y + 0.5)
      for (
        let x = Math.max(0, Math.ceil(from - 0.5));
        x <= Math.min(width - 1, Math.floor(to - 0.5));
        x++
      ) {
        hullArea++
        const p = y * width + x
        const l = labels[p]!
        if (l === c) own++
        else if (l !== NONE) {
          const r = root(p)
          inside.set(r, (inside.get(r) ?? 0) + 1)
        }
      }
    }
    let best = -1
    for (const [r, n] of inside) if (best < 0 || n > inside.get(best)!) best = r
    if (best >= 0 && own + inside.get(best)! >= hullArea * 0.95)
      out.set(c, Math.max(0, area[best]! - colorArea.get(c)! + 1))
  }
  return out
}

function convex(points: [number, number][]): [number, number][] {
  const sorted = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list: [number, number][]) => {
    const out: [number, number][] = []
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2]!, out[out.length - 1]!, p) <= 0) out.pop()
      out.push(p)
    }
    out.pop()
    return out
  }
  return [...half(sorted), ...half(sorted.reverse())]
}

/** where the row y crosses a convex polygon: [from, to] (empty when from > to) */
function span(hull: [number, number][], y: number): [number, number] {
  let from = Infinity
  let to = -Infinity
  for (let i = 0; i < hull.length; i++) {
    const [ax, ay] = hull[i]!
    const [bx, by] = hull[(i + 1) % hull.length]!
    if ((ay <= y && by >= y) || (by <= y && ay >= y)) {
      const x = ay === by ? Math.min(ax, bx) : ax + ((y - ay) * (bx - ax)) / (by - ay)
      from = Math.min(from, ay === by ? Math.min(ax, bx) : x)
      to = Math.max(to, ay === by ? Math.max(ax, bx) : x)
    }
  }
  return [from, to]
}

/**
 * Counters: for each region, the one region around it (all its outside neighbours, and it
 * touches neither the picture's edge nor an empty pixel), or -1 (a letter's counter inside
 * its letter); and whether a region lies on the `ground` colour alone, painted before it
 * (every neighbour outside it of that colour and lower in paint order), so a hole in it shows
 * that colour.
 */
export function counters(
  { width, height, labels, color }: Regions,
  ground: number,
): { around: Int32Array; onGround: Uint8Array } {
  const around = new Int32Array(color.length).fill(-1)
  const open = new Uint8Array(color.length)
  const n = labels.length
  const meet = (r: number, q: number) => {
    const other = labels[q]!
    if (other === r) return
    if (other === NO_REGION || (around[r] !== -1 && around[r] !== other)) open[r] = 1
    else around[r] = other
  }
  for (let p = 0; p < n; p++) {
    const r = labels[p]!
    if (r === NO_REGION || open[r]) continue
    const x = p % width
    const y = (p - x) / width
    if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
      open[r] = 1
      continue
    }
    meet(r, p - 1)
    meet(r, p + 1)
    meet(r, p - width)
    meet(r, p + width)
  }
  for (let r = 0; r < around.length; r++) if (open[r]) around[r] = -1
  const onGround = new Uint8Array(color.length).fill(1)
  const check = (r: number, o: number) => {
    if (o === r || around[o] === r) return
    if (o === NO_REGION || color[o] !== ground || o > r) onGround[r] = 0
  }
  for (let p = 0; p < n; p++) {
    const r = labels[p]!
    if (r === NO_REGION) continue
    const x = p % width
    if (x + 1 < width) {
      check(r, labels[p + 1]!)
      check(labels[p + 1]!, r)
    }
    if (p + width < n) {
      check(r, labels[p + width]!)
      check(labels[p + width]!, r)
    }
  }
  return { around, onGround }
}
