// SPDX-License-Identifier: Apache-2.0
// Rasterises traced SVG geometry with active edges and subpixel coverage.
import type { Gradient, PerfectShape, Rgb, Rgba, SubPath, TraceResult, TracedShape } from './types'

const FLATNESS = 0.08
const SAMPLES = 4

interface Point {
  x: number
  y: number
}

interface Edge {
  first: number
  end: number
  x: number
  step: number
  winding: number
}

function chordDistanceSquared(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lengthSquared = dx * dx + dy * dy
  const x = p.x - a.x
  const y = p.y - a.y
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, (x * dx + y * dy) / lengthSquared))
  return (x - t * dx) ** 2 + (y - t * dy) ** 2
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

function flattenCubic(points: Point[], a: Point, b: Point, c: Point, d: Point): void {
  if (
    chordDistanceSquared(b, a, d) <= FLATNESS ** 2 &&
    chordDistanceSquared(c, a, d) <= FLATNESS ** 2
  ) {
    points.push(d)
    return
  }
  const ab = midpoint(a, b)
  const bc = midpoint(b, c)
  const cd = midpoint(c, d)
  const abc = midpoint(ab, bc)
  const bcd = midpoint(bc, cd)
  const middle = midpoint(abc, bcd)
  flattenCubic(points, a, ab, abc, middle)
  flattenCubic(points, middle, bcd, cd, d)
}

function flattenPath(path: SubPath, scale: number): Point[] {
  const points: Point[] = []
  for (const cmd of path) {
    if (cmd.type === 'Z') continue
    const end = { x: cmd.x * scale, y: cmd.y * scale }
    if (cmd.type === 'C') {
      flattenCubic(
        points,
        points[points.length - 1]!,
        { x: cmd.x1 * scale, y: cmd.y1 * scale },
        { x: cmd.x2 * scale, y: cmd.y2 * scale },
        end,
      )
    } else points.push(end)
  }
  return points
}

function arcSteps(radius: number, sweep: number): number {
  const step = 2 * Math.acos(Math.max(0, 1 - FLATNESS / radius))
  return Math.ceil(sweep / step)
}

function perfectOutline(shape: PerfectShape, scale: number): Point[] {
  const angle = (shape.rotation * Math.PI) / 180
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const cx = (shape.type === 'ellipse' ? shape.cx : shape.x + shape.width / 2) * scale
  const cy = (shape.type === 'ellipse' ? shape.cy : shape.y + shape.height / 2) * scale
  const rotate = (x: number, y: number): Point => ({
    x: cx + cos * x - sin * y,
    y: cy + sin * x + cos * y,
  })
  const points: Point[] = []
  if (shape.type === 'ellipse') {
    const rx = shape.rx * scale
    const ry = shape.ry * scale
    const count = Math.max(4, arcSteps(Math.max(rx, ry), 2 * Math.PI))
    for (let i = 0; i < count; i++) {
      const t = (i / count) * 2 * Math.PI
      points.push(rotate(rx * Math.cos(t), ry * Math.sin(t)))
    }
    return points
  }
  const hw = (shape.width * scale) / 2
  const hh = (shape.height * scale) / 2
  const r = Math.min(shape.r * scale, hw, hh)
  const corners = [
    [hw - r, r - hh],
    [hw - r, hh - r],
    [r - hw, hh - r],
    [r - hw, r - hh],
  ] as const
  if (r === 0) return corners.map(([x, y]) => rotate(x, y))

  const steps = arcSteps(r, Math.PI / 2)
  for (let corner = 0; corner < 4; corner++) {
    const [x, y] = corners[corner]!
    for (let i = 0; i <= steps; i++) {
      const t = (corner - 1 + i / steps) * (Math.PI / 2)
      points.push(rotate(x + r * Math.cos(t), y + r * Math.sin(t)))
    }
  }
  return points
}

function addPolygon(edges: Edge[], points: Point[], limit: number): void {
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!
    const b = points[(i + 1) % points.length]!
    const downward = a.y < b.y
    const top = downward ? a : b
    const bottom = downward ? b : a
    const first = Math.max(0, Math.ceil(top.y * SAMPLES - 0.5))
    const end = Math.min(limit, Math.ceil(bottom.y * SAMPLES - 0.5))
    if (first >= end) continue
    const slope = (bottom.x - top.x) / (bottom.y - top.y)
    edges.push({
      first,
      end,
      x: top.x + ((first + 0.5) / SAMPLES - top.y) * slope,
      step: slope / SAMPLES,
      winding: downward ? 1 : -1,
    })
  }
}

function addStroke(
  edges: Edge[],
  points: Point[],
  closed: boolean,
  r: number,
  limit: number,
): void {
  const steps = Math.max(2, arcSteps(r, Math.PI))
  const count = closed ? points.length : points.length - 1
  for (let i = 0; i < count; i++) {
    const a = points[i]!
    const b = points[(i + 1) % points.length]!
    const angle = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2
    // Same winding for each capsule makes their nonzero fill a union.
    const capsule: Point[] = []
    for (let j = 0; j <= steps; j++) {
      const t = angle + (j / steps) * Math.PI
      capsule.push({ x: a.x + r * Math.cos(t), y: a.y + r * Math.sin(t) })
    }
    for (let j = 0; j <= steps; j++) {
      const t = angle + (j / steps - 1) * Math.PI
      capsule.push({ x: b.x + r * Math.cos(t), y: b.y + r * Math.sin(t) })
    }
    addPolygon(edges, capsule, limit)
  }
}

function shapeEdges(shape: TracedShape, scale: number, limit: number): Edge[] {
  const edges: Edge[] = []
  const radius = shape.strokeWidth === undefined ? undefined : (shape.strokeWidth * scale) / 2
  if (radius !== undefined && radius <= 0) return edges
  if (shape.shape) {
    const points = perfectOutline(shape.shape, scale)
    if (radius === undefined) addPolygon(edges, points, limit)
    else addStroke(edges, points, true, radius, limit)
  } else {
    for (const path of shape.subpaths) {
      const points = flattenPath(path, scale)
      if (radius === undefined) addPolygon(edges, points, limit)
      else addStroke(edges, points, path.at(-1)?.type === 'Z', radius, limit)
    }
  }
  return edges
}

type PaintSample = [number, number, number, number]
type ColorAt = (x: number, y: number) => PaintSample

export function gradientSampler(gradient: Gradient, scale: number): ColorAt {
  let offsetAt: (x: number, y: number) => number
  if (gradient.type === 'linear') {
    const x1 = gradient.x1 * scale
    const y1 = gradient.y1 * scale
    const dx = (gradient.x2 - gradient.x1) * scale
    const dy = (gradient.y2 - gradient.y1) * scale
    const lengthSquared = dx * dx + dy * dy
    offsetAt =
      lengthSquared === 0 ? () => 1 : (x, y) => ((x - x1) * dx + (y - y1) * dy) / lengthSquared
  } else {
    const cx = gradient.cx * scale
    const cy = gradient.cy * scale
    const r = gradient.r * scale
    offsetAt = r === 0 ? () => 1 : (x, y) => Math.sqrt((x - cx) ** 2 + (y - cy) ** 2) / r
  }

  const { stops } = gradient
  const offsets = new Float64Array(stops.length)
  let previous = 0
  for (let i = 0; i < stops.length; i++) {
    previous = Math.max(previous, stops[i]!.offset)
    offsets[i] = previous
  }
  const last = stops.length - 1
  const colors = stops.map(({ color, opacity = 1 }): PaintSample => [...color, opacity])
  const color: PaintSample = [0, 0, 0, 1]
  return (x, y) => {
    const t = offsetAt(x, y)
    if (t < offsets[0]!) return colors[0]!
    if (t >= offsets[last]!) return colors[last]!
    let i = 0
    while (t >= offsets[i + 1]!) i++
    const f = (t - offsets[i]!) / (offsets[i + 1]! - offsets[i]!)
    const start = colors[i]!
    const end = colors[i + 1]!
    for (let c = 0; c < 4; c++) color[c] = start[c]! + (end[c]! - start[c]!) * f
    return color
  }
}

function addSpan(delta: Int16Array, from: number, to: number): void {
  // Prefix sums recover the number of covered samples in each pixel.
  const left = Math.floor(from / SAMPLES)
  const right = Math.floor(to / SAMPLES)
  const start = from - left * SAMPLES
  const end = to - right * SAMPLES
  delta[left] = delta[left]! + (SAMPLES - start)
  delta[left + 1] = delta[left + 1]! + start
  delta[right] = delta[right]! - (SAMPLES - end)
  delta[right + 1] = delta[right + 1]! - end
}

function paint(
  image: Rgba,
  edges: Edge[],
  delta: Int16Array,
  color: Rgb,
  colorAt: ColorAt | undefined,
  evenOdd: boolean,
): void {
  if (edges.length === 0) return
  const { data, width } = image
  const solid: PaintSample = [...color, 1]
  edges.sort((a, b) => a.first - b.first)
  const first = edges[0]!.first
  let end = first
  for (const edge of edges) end = Math.max(end, edge.end)

  const active: Edge[] = []
  let activeCount = 0
  let next = 0
  for (let y = Math.floor(first / SAMPLES); y * SAMPLES < end; y++) {
    let left = width
    let right = 0
    const rowEnd = Math.min(end, (y + 1) * SAMPLES)
    for (let subrow = Math.max(first, y * SAMPLES); subrow < rowEnd; subrow++) {
      let retained = 0
      for (let i = 0; i < activeCount; i++) {
        const edge = active[i]!
        if (subrow < edge.end) active[retained++] = edge
      }
      activeCount = retained
      while (next < edges.length && edges[next]!.first === subrow)
        active[activeCount++] = edges[next++]!
      // Edges usually keep their order from the previous subrow.
      for (let i = 1; i < activeCount; i++) {
        const edge = active[i]!
        let j = i
        while (j > 0 && active[j - 1]!.x > edge.x) {
          active[j] = active[j - 1]!
          j--
        }
        if (j !== i) active[j] = edge
      }

      let winding = 0
      let from = 0
      for (let i = 0; i < activeCount; i++) {
        const edge = active[i]!
        const before = winding
        winding = evenOdd ? winding ^ 1 : winding + edge.winding
        if (before === 0) from = Math.max(0, Math.ceil(edge.x * SAMPLES - 0.5))
        else if (winding === 0) {
          const to = Math.min(width * SAMPLES, Math.ceil(edge.x * SAMPLES - 0.5))
          if (from < to) {
            addSpan(delta, from, to)
            left = Math.min(left, Math.floor(from / SAMPLES))
            right = Math.max(right, Math.ceil(to / SAMPLES))
          }
        }
        edge.x += edge.step
      }
    }

    let coverage = 0
    let p = (y * width + left) * 4
    for (let x = left; x < right; x++, p += 4) {
      coverage += delta[x]!
      if (coverage === 0) continue
      const fill = colorAt?.(x + 0.5, y + 0.5) ?? solid
      if (coverage === SAMPLES * SAMPLES && fill[3] === 1) {
        data[p] = fill[0]
        data[p + 1] = fill[1]
        data[p + 2] = fill[2]
      } else {
        const alpha = (fill[3] * coverage) / (SAMPLES * SAMPLES)
        data[p] = data[p]! + (fill[0] - data[p]!) * alpha
        data[p + 1] = data[p + 1]! + (fill[1] - data[p + 1]!) * alpha
        data[p + 2] = data[p + 2]! + (fill[2] - data[p + 2]!) * alpha
      }
    }
    if (left < right) delta.fill(0, left, right + 2)
  }
}

export function rasterize(
  result: TraceResult,
  width: number,
  height: number,
  background: Rgb = [255, 255, 255],
): Rgba {
  const data = new Uint8ClampedArray(width * height * 4)
  const image = { width, height, data }
  const pixel = new Uint8ClampedArray([...background, 255])
  new Uint32Array(data.buffer).fill(new Uint32Array(pixel.buffer)[0]!)
  const scale = width / result.width
  const delta = new Int16Array(width + 2)
  for (const shape of result.shapes) {
    if (shape.gradient?.stops.length === 0) continue
    const edges = shapeEdges(shape, scale, height * SAMPLES)
    const colorAt = shape.gradient && gradientSampler(shape.gradient, scale)
    paint(
      image,
      edges,
      delta,
      result.palette[shape.color]!,
      colorAt,
      shape.strokeWidth === undefined && shape.evenOdd === true,
    )
  }
  return image
}
