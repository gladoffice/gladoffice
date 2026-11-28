// SPDX-License-Identifier: Apache-2.0
// Fits exact shapes to traced outlines and straightens nearly straight path edges.
import type { PathCommand, PerfectShape, SubPath } from './types'

type Point = { x: number; y: number }
type Cubic = Extract<PathCommand, { type: 'C' }>
type Ellipse = Extract<PerfectShape, { type: 'ellipse' }>
type Rectangle = Extract<PerfectShape, { type: 'rect' }>

const RAD = Math.PI / 180

function flatten(path: SubPath): { points: Point[]; area: number } | null {
  const start = path[0]!
  if (start.type !== 'M') return null
  const points: Point[] = [start]
  const cross = (a: Point, b: Point) =>
    (a.x - start.x) * (b.y - start.y) - (a.y - start.y) * (b.x - start.x)
  let twiceArea = 0
  let from: Point = start
  for (let i = 1; i < path.length; i++) {
    const cmd = path[i]!
    if (cmd.type === 'M') return null
    const to = cmd.type === 'Z' ? start : cmd
    if (cmd.type === 'C') {
      const a = { x: cmd.x1, y: cmd.y1 }
      const b = { x: cmd.x2, y: cmd.y2 }
      // Integrate the cubic's signed area before flattening loses part of it.
      twiceArea +=
        (6 * cross(from, a) +
          3 * cross(from, b) +
          cross(from, to) +
          3 * cross(a, b) +
          3 * cross(a, to) +
          6 * cross(b, to)) /
        10
      const length =
        Math.hypot(cmd.x1 - from.x, cmd.y1 - from.y) +
        Math.hypot(cmd.x2 - cmd.x1, cmd.y2 - cmd.y1) +
        Math.hypot(cmd.x - cmd.x2, cmd.y - cmd.y2)
      const steps = Math.ceil(length)
      for (let j = 1; j < steps; j++) {
        const t = j / steps
        const s = 1 - t
        points.push({
          x: s ** 3 * from.x + 3 * s * s * t * cmd.x1 + 3 * s * t * t * cmd.x2 + t ** 3 * cmd.x,
          y: s ** 3 * from.y + 3 * s * s * t * cmd.y1 + 3 * s * t * t * cmd.y2 + t ** 3 * cmd.y,
        })
      }
    } else {
      twiceArea += cross(from, to)
      const dx = to.x - from.x
      const dy = to.y - from.y
      const steps = Math.ceil(Math.hypot(dx, dy))
      for (let j = 1; j < steps; j++) {
        points.push({ x: from.x + (dx * j) / steps, y: from.y + (dy * j) / steps })
      }
    }
    if (to.x !== start.x || to.y !== start.y) points.push(to)
    from = to
  }
  return { points, area: Math.abs(twiceArea) / 2 }
}

function areaMatches(fitted: number, outline: number): boolean {
  return Math.abs(fitted - outline) <= outline * 0.02
}

// Add the solution of the normal equations to the parameters, using partial pivoting.
export function solveStep(rows: Float64Array[], parameters: number[]): number {
  const n = parameters.length
  for (let col = 0; col < n; col++) {
    let pivot = col
    for (let i = col + 1; i < n; i++) {
      if (Math.abs(rows[i]![col]!) > Math.abs(rows[pivot]![col]!)) pivot = i
    }
    const row = rows[pivot]!
    const diagonal = row[col]!
    if (Math.abs(diagonal) < 1e-12) return Infinity
    rows[pivot] = rows[col]!
    rows[col] = row
    for (let j = col; j <= n; j++) row[j] = row[j]! / diagonal
    for (let i = 0; i < n; i++) {
      if (i === col) continue
      const next = rows[i]!
      const multiple = next[col]!
      for (let j = col; j <= n; j++) next[j] = next[j]! - multiple * row[j]!
    }
  }
  let largest = 0
  for (let i = 0; i < n; i++) {
    const step = rows[i]![n]!
    parameters[i] = parameters[i]! + step
    largest = Math.max(largest, Math.abs(step))
  }
  return largest
}

function fitEllipse(points: Point[], tolerance: number): Ellipse | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const { x, y } of points) {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  const scale = Math.max(maxX - minX, maxY - minY) / 2
  const originX = minX + (maxX - minX) / 2
  const originY = minY + (maxY - minY) / 2
  const normalized = points.map(({ x, y }) => ({
    x: (x - originX) / scale,
    y: (y - originY) / scale,
  }))

  // A symmetric matrix maps the ellipse onto the unit circle without an angle singularity.
  // Start with the inverse square root of twice the samples' second moment matrix.
  let xx = 0
  let xy = 0
  let yy = 0
  for (const { x, y } of normalized) {
    xx += x * x
    xy += x * y
    yy += y * y
  }
  xx *= 2 / points.length
  xy *= 2 / points.length
  yy *= 2 / points.length
  const root = Math.sqrt(xx * yy - xy * xy)
  if (!(root > 0)) return null
  const denominator = root * Math.sqrt(xx + yy + 2 * root)
  const parameters: [number, number, number, number, number] = [
    0,
    0,
    (yy + root) / denominator,
    -xy / denominator,
    (xx + root) / denominator,
  ]
  const rows = Array.from({ length: 5 }, () => new Float64Array(6))
  const jacobian = new Float64Array(5)

  for (let iteration = 0; iteration < 12; iteration++) {
    const [cx, cy, a, b, c] = parameters
    for (const row of rows) row.fill(0)
    for (const sample of normalized) {
      const x = sample.x - cx
      const y = sample.y - cy
      const u = a * x + b * y
      const v = b * x + c * y
      const length = Math.hypot(u, v)
      if (length === 0) continue
      // Weight the radial residual by its spatial derivative to approximate geometric error.
      const weight = 1 / Math.hypot(a * u + b * v, b * u + c * v)
      jacobian[0] = -(a * u + b * v) * weight
      jacobian[1] = -(b * u + c * v) * weight
      jacobian[2] = u * x * weight
      jacobian[3] = (u * y + v * x) * weight
      jacobian[4] = v * y * weight
      const residual = (1 - length) * length * weight
      for (let i = 0; i < 5; i++) {
        const row = rows[i]!
        const gradient = jacobian[i]!
        for (let j = i; j < 5; j++) row[j] = row[j]! + gradient * jacobian[j]!
        row[5] = row[5]! + gradient * residual
      }
    }
    for (let i = 1; i < 5; i++) {
      for (let j = 0; j < i; j++) rows[i]![j] = rows[j]![i]!
    }
    const step = solveStep(rows, parameters)
    if (!Number.isFinite(step)) return null
    if (step < 1e-8) break
  }

  const a = parameters[2]!
  const b = parameters[3]!
  const c = parameters[4]!
  const maximum = (a + c + Math.hypot(a - c, 2 * b)) / 2
  const minimum = (a * c - b * b) / maximum
  if (!(minimum > 0 && maximum > 0)) return null
  let rx = scale / minimum
  let ry = scale / maximum
  if (ry < 2) return null
  let rotation = Math.atan2(-2 * b, c - a) / (2 * RAD)
  if (rx - ry < tolerance || rx === ry) {
    rx = ry = (rx + ry) / 2
    rotation = 0
  }
  return {
    type: 'ellipse',
    cx: originX + parameters[0]! * scale,
    cy: originY + parameters[1]! * scale,
    rx,
    ry,
    rotation,
  }
}

function ellipseMatches(points: Point[], shape: Ellipse, tolerance: number): boolean {
  const { cx, cy, rx, ry, rotation } = shape
  if (rx === ry)
    return points.every(({ x, y }) => Math.abs(Math.hypot(x - cx, y - cy) - rx) <= tolerance)
  const cos = Math.cos(rotation * RAD)
  const sin = Math.sin(rotation * RAD)
  const squareDifference = rx * rx - ry * ry
  return points.every((point) => {
    const dx = point.x - cx
    const dy = point.y - cy
    const x = Math.abs(dx * cos + dy * sin)
    const y = Math.abs(dy * cos - dx * sin)
    const radius = Math.hypot(x / rx, y / ry)
    if (Math.abs(1 - 1 / radius) * Math.hypot(x, y) <= tolerance) return true

    // The derivative of squared distance, divided by sin(t) cos(t), is monotone.
    let lo = 0
    let hi = Math.PI / 2
    for (let i = 0; i < 28; i++) {
      const angle = (lo + hi) / 2
      if ((rx * x) / Math.cos(angle) - (ry * y) / Math.sin(angle) < squareDifference) lo = angle
      else hi = angle
    }
    const angle = (lo + hi) / 2
    return Math.hypot(rx * Math.cos(angle) - x, ry * Math.sin(angle) - y) <= tolerance
  })
}

export function convexHull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
  const half = (points: Point[]) => {
    const chain: Point[] = []
    for (const point of points) {
      while (chain.length >= 2) {
        const a = chain[chain.length - 2]!
        const b = chain[chain.length - 1]!
        if ((b.x - a.x) * (point.y - a.y) > (b.y - a.y) * (point.x - a.x)) break
        chain.pop()
      }
      chain.push(point)
    }
    chain.pop()
    return chain
  }
  return [...half(sorted), ...half(sorted.reverse())]
}

function rectangleAngle(hull: Point[]): number {
  const support = [0, 0, 0]
  let bestArea = Infinity
  let angle = 0
  for (let i = 0; i < hull.length; i++) {
    const { x, y } = hull[i]!
    const next = hull[(i + 1) % hull.length]!
    const dx = next.x - x
    const dy = next.y - y
    const length = Math.hypot(dx, dy)
    const u = dx / length
    const v = dy / length
    const directions = [
      { x: u, y: v },
      { x: -u, y: -v },
      { x: -v, y: u },
    ]
    const limits = directions.map(({ x: nx, y: ny }, j) => {
      const project = (point: Point) => (point.x - x) * nx + (point.y - y) * ny
      let k = support[j]!
      let maximum = project(hull[k]!)
      if (i === 0) {
        for (let p = 1; p < hull.length; p++) {
          const value = project(hull[p]!)
          if (value <= maximum) continue
          k = p
          maximum = value
        }
      } else {
        // Each support point advances around the hull as the side direction rotates.
        for (let p = (k + 1) % hull.length; ; p = (p + 1) % hull.length) {
          const value = project(hull[p]!)
          if (value <= maximum) break
          k = p
          maximum = value
        }
      }
      support[j] = k
      return maximum
    })
    const area = (limits[0]! + limits[1]!) * limits[2]!
    if (area < bestArea) {
      bestArea = area
      angle = Math.atan2(dy, dx)
    }
  }
  const quarter = Math.PI / 2
  angle -= quarter * Math.round(angle / quarter)
  return angle
}

function fitRectangle(points: Point[], area: number, tolerance: number): Rectangle | null {
  const hull = convexHull(points)
  if (hull.length < 3) return null
  const angle = rectangleAngle(hull)
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const local = points.map(({ x, y }) => ({ x: x * cos + y * sin, y: y * cos - x * sin }))
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const { x, y } of local) {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  // each side where the middle half of its points lies (the extremes overshoot a little
  // where the curve fit rounds a corner)
  const side = (values: number[], fallback: number) => {
    if (values.length < 3) return fallback
    values.sort((a, b) => a - b)
    return values[values.length >> 1]!
  }
  const midX = (x: number) => x > minX + (maxX - minX) * 0.25 && x < maxX - (maxX - minX) * 0.25
  const midY = (y: number) => y > minY + (maxY - minY) * 0.25 && y < maxY - (maxY - minY) * 0.25
  const near = (maxX - minX + maxY - minY) * 0.05
  ;[minX, maxX, minY, maxY] = [
    side(
      local.filter((p) => midY(p.y) && p.x < minX + near).map((p) => p.x),
      minX,
    ),
    side(
      local.filter((p) => midY(p.y) && p.x > maxX - near).map((p) => p.x),
      maxX,
    ),
    side(
      local.filter((p) => midX(p.x) && p.y < minY + near).map((p) => p.y),
      minY,
    ),
    side(
      local.filter((p) => midX(p.x) && p.y > maxY - near).map((p) => p.y),
      maxY,
    ),
  ]
  const width = maxX - minX
  const height = maxY - minY
  if (Math.min(width, height) < 4 - 1e-9) return null
  const cx = minX + width / 2
  const cy = minY + height / 2
  const centerX = cx * cos - cy * sin
  const centerY = cx * sin + cy * cos
  const hw = width / 2
  const hh = height / 2
  const aligned = Math.abs(angle) <= RAD
  for (let i = 0; i < local.length; i++) {
    const point = local[i]!
    if (aligned) {
      point.x = points[i]!.x - centerX
      point.y = points[i]!.y - centerY
    } else {
      point.x -= cx
      point.y -= cy
    }
  }

  // a rounded rectangle [left, right, top, bottom, radius] around the centre found above
  const distanceTo = (x: number, y: number, [l, rt, t, b, r]: number[]) => {
    const w = (rt! - l!) / 2
    const h = (b! - t!) / 2
    const qx = Math.abs(x - (l! + rt!) / 2) - w + r!
    const qy = Math.abs(y - (t! + b!) / 2) - h + r!
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r!
  }
  const error = (shape: number[]) => {
    let sum = 0
    for (const { x, y } of local) sum += distanceTo(x, y, shape) ** 2
    return sum
  }
  // the corner radius closest to the outline (least squares over a fine scan) ...
  let fit = [-hw, hw, -hh, hh, 0]
  let best = Infinity
  for (let i = 0; i <= 200; i++) {
    const shape = [-hw, hw, -hh, hh, (Math.min(hw, hh) * i) / 200]
    const sum = error(shape)
    if (sum < best) [best, fit] = [sum, shape]
  }
  // ... then the sides and radius together, by coordinate descent: a curve fit bows a long
  // side a little, so its points' median can miss the side by a fraction of a pixel
  for (let step = 0.5; step > 0.01; step /= 2) {
    for (let improved = true, rounds = 0; improved && rounds < 20; rounds++) {
      improved = false
      for (let k = 0; k < 5; k++)
        for (const delta of [step, -step]) {
          const shape = fit.slice()
          shape[k]! += delta
          if (shape[4]! < 0) continue
          const sum = error(shape)
          if (sum < best) [best, fit, improved] = [sum, shape, true]
        }
    }
  }
  const [l, rt, t, b, r] = fit as [number, number, number, number, number]
  const fitWidth = rt - l
  const fitHeight = b - t
  if (
    r > Math.min(fitWidth, fitHeight) / 2 ||
    !areaMatches(fitWidth * fitHeight - (4 - Math.PI) * r * r, area) ||
    !local.every(({ x, y }) => Math.abs(distanceTo(x, y, fit)) <= tolerance)
  )
    return null
  // the centre moves by the fit's own centre, turned back into the picture's axes
  const ox = (l + rt) / 2
  const oy = (t + b) / 2
  const fitX = aligned ? centerX + ox : centerX + ox * cos - oy * sin
  const fitY = aligned ? centerY + oy : centerY + ox * sin + oy * cos
  return {
    type: 'rect',
    x: fitX - fitWidth / 2,
    y: fitY - fitHeight / 2,
    width: fitWidth,
    height: fitHeight,
    r,
    rotation: aligned ? 0 : angle / RAD,
  }
}

export function fitPerfectShape(subpaths: SubPath[], tolerance: number): PerfectShape | null {
  if (subpaths.length !== 1 || subpaths[0]!.at(-1)?.type !== 'Z') return null
  const outline = flatten(subpaths[0]!)
  if (!outline || outline.points.length < 3) return null
  const { points, area } = outline
  // Even the smallest allowed circle or rounded square has area 4π.
  if (area * 1.02 < 4 * Math.PI) return null
  const ellipse = () => {
    const fit = fitEllipse(points, tolerance)
    return fit &&
      areaMatches(Math.PI * fit.rx * fit.ry, area) &&
      ellipseMatches(points, fit, tolerance)
      ? fit
      : null
  }
  // a long thin outline is a bar first (a lens-shaped ellipse fits one too loosely)
  let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity]
  for (const { x, y } of points) {
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }
  const long = Math.max(maxX - minX, maxY - minY) > 2.5 * Math.min(maxX - minX, maxY - minY)
  if (long) return fitRectangle(points, area, tolerance) ?? ellipse()
  return ellipse() ?? fitRectangle(points, area, tolerance)
}

type Vertex = Point & { snappedX?: number; snappedY?: number }
type Edge = { from: Vertex; to: Vertex; curve?: Cubic }

function followsChord(from: Point, curve: Cubic, tolerance: number): boolean {
  const forward = from.x < curve.x || (from.x === curve.x && from.y <= curve.y)
  const start = forward ? from : curve
  const end = forward ? curve : from
  const dx = end.x - start.x
  const dy = end.y - start.y
  const lengthSquared = dx * dx + dy * dy
  if (lengthSquared === 0)
    return (
      curve.x1 === start.x && curve.x2 === start.x && curve.y1 === start.y && curve.y2 === start.y
    )
  const maxCross = tolerance * Math.sqrt(lengthSquared)
  const liesOnChord = (x: number, y: number) => {
    const along = x * dx + y * dy
    return along >= 0 && along <= lengthSquared && Math.abs(x * dy - y * dx) <= maxCross
  }
  return (
    liesOnChord(curve.x1 - start.x, curve.y1 - start.y) &&
    liesOnChord(curve.x2 - start.x, curve.y2 - start.y)
  )
}

function snapAxes(edges: Edge[], tolerance: number) {
  const slope = Math.tan(1.5 * RAD)
  const candidates: { edge: Edge; axis: 'x' | 'y'; value: number; shift: number }[] = []
  for (const edge of edges) {
    if (edge.curve) continue
    const { from, to } = edge
    const dx = Math.abs(to.x - from.x)
    const dy = Math.abs(to.y - from.y)
    if (dx === 0 && dy === 0) continue
    if (dy <= slope * dx && dy / 2 <= tolerance) {
      candidates.push({ edge, axis: 'y', value: (from.y + to.y) / 2, shift: dy / 2 })
    } else if (dx <= slope * dy && dx / 2 <= tolerance) {
      candidates.push({ edge, axis: 'x', value: (from.x + to.x) / 2, shift: dx / 2 })
    }
  }
  // The midpoint and the priority of conflicting constraints are independent of winding.
  candidates.sort(
    (a, b) =>
      a.shift - b.shift || Number(a.axis === 'y') - Number(b.axis === 'y') || a.value - b.value,
  )
  for (const {
    edge: { from, to },
    axis,
    value,
  } of candidates) {
    const key = axis === 'x' ? 'snappedX' : 'snappedY'
    const other = axis === 'x' ? 'snappedY' : 'snappedX'
    const across = axis === 'x' ? 'y' : 'x'
    if (
      (from[key] !== undefined && from[key] !== value) ||
      (to[key] !== undefined && to[key] !== value)
    )
      continue
    if (
      Math.hypot(value - from[axis], (from[other] ?? from[across]) - from[across]) > tolerance ||
      Math.hypot(value - to[axis], (to[other] ?? to[across]) - to[across]) > tolerance
    )
      continue
    from[key] = value
    to[key] = value
  }
}

const COLLINEAR_SLOPE = Math.tan(RAD)

function sameDirection(a: Edge, b: Edge): boolean {
  const ax = a.to.x - a.from.x
  const ay = a.to.y - a.from.y
  const bx = b.to.x - b.from.x
  const by = b.to.y - b.from.y
  const dot = ax * bx + ay * by
  return dot > 0 && Math.abs(ax * by - ay * bx) < COLLINEAR_SLOPE * dot
}

function mergeLines(edges: Edge[], closed: boolean): Edge[] {
  const length = edges.length
  const breaks: number[] = []
  for (let i = 0; i < length; i++) {
    const previous = edges[(i + length - 1) % length]!
    const current = edges[i]!
    if (
      (!closed && i === 0) ||
      previous.curve ||
      current.curve ||
      !sameDirection(previous, current)
    )
      breaks.push(i)
  }
  if (breaks.length === 0) return edges
  const merged: (Edge | undefined)[] = [...edges]
  for (let i = 0; i < breaks.length; i++) {
    const start = breaks[i]!
    const end = breaks[i + 1] ?? (closed ? length + breaks[0]! : length)
    if (end - start < 2) continue
    const span = { from: edges[start]!.from, to: edges[(end - 1) % length]!.to }
    let next = start
    while (next < end && sameDirection(span, edges[next % length]!)) next++
    // Short local turns can accumulate into a curve that its full chord cannot replace.
    if (next < end) continue
    merged[start] = span
    for (let j = start + 1; j < end; j++) merged[j % length] = undefined
  }
  return merged.filter((edge): edge is Edge => edge !== undefined)
}

export function snapLines(sub: SubPath, tolerance: number): SubPath {
  const move = sub[0]
  if (move?.type !== 'M') return sub
  const closed = sub.at(-1)?.type === 'Z'
  const start: Vertex = { x: move.x, y: move.y }
  const vertices = [start]
  const edges: Edge[] = []
  let from = start
  const end = closed ? sub.length - 1 : sub.length
  for (let i = 1; i < end; i++) {
    const cmd = sub[i]!
    if (cmd.type !== 'L' && cmd.type !== 'C') return sub
    const to =
      closed && i === end - 1 && cmd.x === start.x && cmd.y === start.y
        ? start
        : { x: cmd.x, y: cmd.y }
    if (to !== start) vertices.push(to)
    if (cmd.type === 'C' && !followsChord(from, cmd, tolerance))
      edges.push({ from, to, curve: cmd })
    else edges.push({ from, to })
    from = to
  }
  const implicitClose = closed && from !== start
  if (implicitClose) edges.push({ from, to: start })
  // Snap a split straight edge as a unit so its middle vertices cannot skew the result.
  const joined = mergeLines(edges, closed)
  snapAxes(joined, tolerance)
  for (const vertex of vertices) {
    vertex.x = vertex.snappedX ?? vertex.x
    vertex.y = vertex.snappedY ?? vertex.y
  }

  const simplified = mergeLines(joined, closed)
  const first = simplified[0]?.from ?? start
  const path: SubPath = [{ type: 'M', x: first.x, y: first.y }]
  for (let i = 0; i < simplified.length; i++) {
    const {
      to: { x, y },
      curve,
    } = simplified[i]!
    if (curve) path.push({ ...curve, x, y })
    else if (!implicitClose || i + 1 < simplified.length) path.push({ type: 'L', x, y })
  }
  if (closed) path.push({ type: 'Z' })
  return path
}

/**
 * A straight-sided outline (a star, a triangle: 3 to 12 sides) as an exact polygon: the
 * corners where the outline turns (Ramer–Douglas–Peucker), each side the least-squares line
 * through the middle of its points, each corner where two sides meet (so a tip the curve fit
 * rounded is sharp again). Null unless every point lies within `tolerance` of the polygon.
 */
export function fitPolygon(subpaths: SubPath[], tolerance: number): SubPath | null {
  if (subpaths.length !== 1) return null
  const flat = flatten(subpaths[0]!)
  if (!flat || flat.points.length < 12) return null
  const points = flat.points
  const n = points.length
  // the corners: RDP on the closed ring, from the point farthest from the first
  let far = 0
  for (let i = 1; i < n; i++)
    if (dist2(points[i]!, points[0]!) > dist2(points[far]!, points[0]!)) far = i
  const keep = new Set([0, far])
  const split = (a: number, b: number) => {
    const span = (b - a + n) % n
    if (span < 2) return
    let worst = -1
    let at = -1
    for (let k = 1; k < span; k++) {
      const i = (a + k) % n
      const d = lineDistance(points[i]!, points[a]!, points[b]!)
      if (d > worst) [worst, at] = [d, i]
    }
    if (worst > tolerance * 1.5) {
      keep.add(at)
      split(a, at)
      split(at, b)
    }
  }
  split(0, far)
  split(far, 0)
  // a tip the curve fit cut off leaves a short side across it: drop it, so the two long
  // sides meet at the tip
  let corners = [...keep].sort((a, b) => a - b)
  corners = corners.filter((a, i) => {
    const b = corners[(i + 1) % corners.length]!
    return Math.sqrt(dist2(points[a]!, points[b]!)) > tolerance * 6
  })
  if (corners.length < 3 || corners.length > 12) return null
  // each side's line through the middle 70 % of its points
  let curved = false
  const lines = corners.map((a, i) => {
    const b = corners[(i + 1) % corners.length]!
    const span = (b - a + n) % n
    const members: Point[] = []
    for (let k = Math.floor(span * 0.15); k <= Math.ceil(span * 0.85); k++)
      members.push(points[(a + k) % n]!)
    const line = fitLine(members.length >= 2 ? members : [points[a]!, points[b]!])
    // a side is straight: its points stay near its line (a curve's chord bows away)
    for (const p of members)
      if (Math.abs((p.x - line.x) * line.dy - (p.y - line.y) * line.dx) > tolerance * 0.75)
        curved = true
    return line
  })
  if (curved) return null
  // neighbouring sides on one line (a corner the cut tip added) are one side
  for (let i = lines.length - 1; i >= 0 && lines.length > 3; i--) {
    const a = lines[i]!
    const b = lines[(i + 1) % lines.length]!
    if (Math.abs(a.dx * b.dy - a.dy * b.dx) < Math.sin(8 * RAD))
      lines.splice((i + 1) % lines.length, 1)
  }
  // the corners where the sides meet; a side shorter than a few tolerances (across a tip
  // the curve fit cut) goes, and its neighbours meet at the tip instead
  let vertices: Point[] = []
  for (;;) {
    if (lines.length < 3) return null
    vertices = []
    for (let i = 0; i < lines.length; i++) {
      const v = meet(lines[(i + lines.length - 1) % lines.length]!, lines[i]!)
      if (!v) return null
      vertices.push(v)
    }
    const short = vertices.findIndex(
      (v, i) => Math.sqrt(dist2(v, vertices[(i + 1) % vertices.length]!)) < tolerance * 6,
    )
    if (short < 0) break
    lines.splice(short, 1)
  }
  // every corner turns sharply (a curve the tracer cut into short lines turns by little)
  for (let i = 0; i < lines.length; i++) {
    const a = vertices[(i + vertices.length - 1) % vertices.length]!
    const v = vertices[i]!
    const b = vertices[(i + 1) % vertices.length]!
    const turn = Math.abs(
      Math.atan2(
        (v.x - a.x) * (b.y - v.y) - (v.y - a.y) * (b.x - v.x),
        (v.x - a.x) * (b.x - v.x) + (v.y - a.y) * (b.y - v.y),
      ),
    )
    if (turn < 35 * RAD) return null
  }
  // every point near the polygon, but for the few by a sharp tip the curve fit rounded (a
  // curve along a side, as a letter's shoulder, is no polygon)
  const polygon = vertices.map((v, i) => [v, vertices[(i + 1) % vertices.length]!] as const)
  let off = 0
  for (const p of points) {
    const d = Math.min(...polygon.map(([a, b]) => segmentDistance(p, a, b)))
    if (d <= tolerance) continue
    if (Math.min(...vertices.map((v) => Math.sqrt(dist2(p, v)))) > tolerance * 8) return null
    off++
  }
  if (off > n * 0.05) return null
  return [
    { type: 'M', x: vertices[0]!.x, y: vertices[0]!.y },
    ...vertices.slice(1).map((v) => ({ type: 'L' as const, x: v.x, y: v.y })),
    { type: 'Z' },
  ]
}

const dist2 = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2

function lineDistance(p: Point, a: Point, b: Point): number {
  const length = Math.sqrt(dist2(a, b))
  if (length < 1e-9) return Math.sqrt(dist2(p, a))
  return Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / length
}

function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)),
  )
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)
}

/** the least-squares line through points: a point on it and its direction */
function fitLine(points: Point[]) {
  let mx = 0
  let my = 0
  for (const p of points) {
    mx += p.x
    my += p.y
  }
  mx /= points.length
  my /= points.length
  let xx = 0
  let yy = 0
  let xy = 0
  for (const p of points) {
    xx += (p.x - mx) ** 2
    yy += (p.y - my) ** 2
    xy += (p.x - mx) * (p.y - my)
  }
  const angle = Math.atan2(2 * xy, xx - yy) / 2
  return { x: mx, y: my, dx: Math.cos(angle), dy: Math.sin(angle) }
}

function meet(a: ReturnType<typeof fitLine>, b: ReturnType<typeof fitLine>): Point | null {
  const det = a.dx * b.dy - a.dy * b.dx
  if (Math.abs(det) < 1e-6) return null
  const t = ((b.x - a.x) * b.dy - (b.y - a.y) * b.dx) / det
  return { x: a.x + t * a.dx, y: a.y + t * a.dy }
}

/** a perfect shape as one outline of lines and quarter-circle curves (a counter's hole) */
export function perfectPath(shape: PerfectShape): SubPath {
  const angle = (shape.rotation * Math.PI) / 180
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const cx = shape.type === 'ellipse' ? shape.cx : shape.x + shape.width / 2
  const cy = shape.type === 'ellipse' ? shape.cy : shape.y + shape.height / 2
  const at = (x: number, y: number) => ({ x: cx + cos * x - sin * y, y: cy + sin * x + cos * y })
  const [hw, hh, r] =
    shape.type === 'ellipse'
      ? [shape.rx, shape.ry, Math.min(shape.rx, shape.ry)]
      : [shape.width / 2, shape.height / 2, Math.min(shape.r, shape.width / 2, shape.height / 2)]
  // an ellipse is a rounded rectangle whose corners are quarter ellipses
  const [rx, ry] = shape.type === 'ellipse' ? [hw, hh] : [r, r]
  const k = 0.5523
  const sub: SubPath = []
  // corners clockwise from the top right: the corner's centre and its start and end directions
  const corners = [
    [hw - rx, ry - hh, 0, -1, 1, 0],
    [hw - rx, hh - ry, 1, 0, 0, 1],
    [rx - hw, hh - ry, 0, 1, -1, 0],
    [rx - hw, ry - hh, -1, 0, 0, -1],
  ] as const
  for (const [x, y, sx, sy, ex, ey] of corners) {
    const start = at(x + sx * rx, y + sy * ry)
    const end = at(x + ex * rx, y + ey * ry)
    sub.push(sub.length ? { type: 'L', ...start } : { type: 'M', ...start })
    if (rx > 0 && ry > 0) {
      const c1 = at(x + sx * rx + ex * rx * k, y + sy * ry + ey * ry * k)
      const c2 = at(x + ex * rx + sx * rx * k, y + ey * ry + sy * ry * k)
      sub.push({ type: 'C', x1: c1.x, y1: c1.y, x2: c2.x, y2: c2.y, x: end.x, y: end.y })
    }
  }
  sub.push({ type: 'Z' })
  return sub
}
