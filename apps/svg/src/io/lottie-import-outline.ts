// SPDX-License-Identifier: Apache-2.0
// Lottie import: shape outlines built as players build them (lottie-web's rectangle,
// ellipse and polystar paths, its rounded corners and trim paths), as cubic paths in the
// shape list's own coordinates. Tangents are relative to their vertex, as in Lottie files.
import type { CubicPath } from '../engine/path'
import type { Vec2 } from '../model/types'
import {
  type ImportContext,
  type JsonObject,
  type ParsedProperty,
  decodeScalar,
  decodeShape,
  decodeVector,
  readProperty,
  shapeToPath,
} from './lottie-import-read'
import { mixShapes, valueAt } from './lottie-import-sample'

/** Players' handle ratio for a quarter circle (lottie-web's `roundCorner`). */
const ROUND = 0.5519

/** A time before every key: a property's first value. */
export const FIRST = -Infinity

export interface Outline {
  /** the outline at `time` (ms), one cubic path per subpath */
  at: (time: number) => CubicPath[]
  /** the Lottie properties it reads */
  sources: ReadonlyArray<ParsedProperty<unknown>>
  /** it moves in a straight line with any one of its sources alone */
  affine: boolean
  /** each source moves its own subpaths (joined contours) */
  independent?: boolean
}

export function isStatic(outline: Outline): boolean {
  return outline.sources.every((source) => !source.keyframes)
}

/** Path data for an outline; with `curves`, every segment is a cubic (one structure for every key). */
export function outlineData(paths: readonly CubicPath[], curves = false): string {
  return paths
    .filter((path) => path.vertices.length > 0)
    .map((path) => shapeToPath(path, curves))
    .join(' ')
}

/** Builds a path from vertices with absolute handles, as lottie-web's `setTripleAt` does. */
function builder(closed: boolean) {
  const path: CubicPath = { vertices: [], inTangents: [], outTangents: [], closed }
  return {
    path,
    add(vx: number, vy: number, ox: number, oy: number, ix: number, iy: number) {
      path.vertices.push({ x: vx, y: vy })
      path.outTangents.push({ x: ox - vx, y: oy - vy })
      path.inTangents.push({ x: ix - vx, y: iy - vy })
    },
  }
}

/**
 * lottie-web's rectangle: it starts on the right edge below the top-right corner and runs
 * clockwise (`reversed`: anticlockwise); `rounded` keeps the eight vertices of rounded
 * corners even at radius 0, so that an animated radius keeps one structure.
 */
export function rectPath(
  position: number[],
  size: number[],
  radius: number,
  reversed: boolean,
  rounded: boolean,
): CubicPath {
  const [px, py] = position
  const w = size[0] / 2
  const h = size[1] / 2
  const round = Math.max(0, Math.min(w, h, radius))
  const c = round * (1 - ROUND)
  const { path, add } = builder(true)
  if (!rounded) {
    const corners: Array<[number, number]> = reversed
      ? [
          [w, -h],
          [-w, -h],
          [-w, h],
          [w, h],
        ]
      : [
          [w, -h],
          [w, h],
          [-w, h],
          [-w, -h],
        ]
    for (const [x, y] of corners) add(px + x, py + y, px + x, py + y, px + x, py + y)
    return path
  }
  if (!reversed) {
    add(px + w, py - h + round, px + w, py - h + round, px + w, py - h + c)
    add(px + w, py + h - round, px + w, py + h - c, px + w, py + h - round)
    add(px + w - round, py + h, px + w - round, py + h, px + w - c, py + h)
    add(px - w + round, py + h, px - w + c, py + h, px - w + round, py + h)
    add(px - w, py + h - round, px - w, py + h - round, px - w, py + h - c)
    add(px - w, py - h + round, px - w, py - h + c, px - w, py - h + round)
    add(px - w + round, py - h, px - w + round, py - h, px - w + c, py - h)
    add(px + w - round, py - h, px + w - c, py - h, px + w - round, py - h)
  } else {
    add(px + w, py - h + round, px + w, py - h + c, px + w, py - h + round)
    add(px + w - round, py - h, px + w - round, py - h, px + w - c, py - h)
    add(px - w + round, py - h, px - w + c, py - h, px - w + round, py - h)
    add(px - w, py - h + round, px - w, py - h + round, px - w, py - h + c)
    add(px - w, py + h - round, px - w, py + h - c, px - w, py + h - round)
    add(px - w + round, py + h, px - w + round, py + h, px - w + c, py + h)
    add(px + w - round, py + h, px + w - c, py + h, px + w - round, py + h)
    add(px + w, py + h - round, px + w, py + h - round, px + w, py + h - c)
  }
  return path
}

/** lottie-web's ellipse: four vertices from the top, clockwise (`reversed`: anticlockwise). */
export function ellipsePath(position: number[], size: number[], reversed: boolean): CubicPath {
  const [px, py] = position
  const sx = size[0] / 2
  const sy = size[1] / 2
  const k = ROUND
  const d = reversed ? -1 : 1
  const { path, add } = builder(true)
  add(px, py - sy, px + d * sx * k, py - sy, px - d * sx * k, py - sy)
  add(px + d * sx, py, px + d * sx, py + sy * k, px + d * sx, py - sy * k)
  add(px, py + sy, px - d * sx * k, py + sy, px + d * sx * k, py + sy)
  add(px - d * sx, py, px - d * sx, py - sy * k, px - d * sx, py + sy * k)
  return path
}

export interface StarValues {
  star: boolean
  points: number
  position: number[]
  /** degrees */
  rotation: number
  outerRadius: number
  innerRadius: number
  /** percent */
  outerRoundness: number
  innerRoundness: number
  reversed: boolean
}

/** lottie-web's polystar: a star (outer and inner points by turns) or a polygon, from the top. */
export function starPath(values: StarValues): CubicPath {
  const count = Math.max(0, Math.floor(values.points)) * (values.star ? 2 : 1)
  const { path, add } = builder(true)
  if (count === 0) return path
  const angle = (Math.PI * 2) / count
  const dir = values.reversed ? -1 : 1
  let current = -Math.PI / 2 + (values.rotation * Math.PI) / 180
  for (let index = 0; index < count; index += 1) {
    const outer = !values.star || index % 2 === 0
    const radius = outer ? values.outerRadius : values.innerRadius
    const roundness = (outer ? values.outerRoundness : values.innerRoundness) / 100
    // a polygon's handles are a quarter of its side's arc, a star's half of its point's
    const perimeter = (2 * Math.PI * radius) / (values.star ? count * 2 : count * 4)
    const x = radius * Math.cos(current)
    const y = radius * Math.sin(current)
    const length = Math.hypot(x, y)
    const ox = length === 0 ? 0 : y / length
    const oy = length === 0 ? 0 : -x / length
    const hx = ox * perimeter * roundness * dir
    const hy = oy * perimeter * roundness * dir
    const vx = x + values.position[0]
    const vy = y + values.position[1]
    add(vx, vy, vx - hx, vy - hy, vx + hx, vy + hy)
    current += angle * dir
  }
  return path
}

const isZero = (value: Vec2) => value.x === 0 && value.y === 0

/**
 * lottie-web's rounded corners: each vertex without handles (but the ends of an open path)
 * becomes two vertices `min(radius, half the edge)` along its edges, joined by an arc.
 */
export function roundCorners(path: CubicPath, radius: number): CubicPath {
  const { path: result, add } = builder(path.closed)
  const count = path.vertices.length
  path.vertices.forEach((vertex, index) => {
    const outHandle = path.outTangents[index]
    const inHandle = path.inTangents[index]
    const end = !path.closed && (index === 0 || index === count - 1)
    if (radius <= 0 || end || !isZero(outHandle) || !isZero(inHandle)) {
      add(
        vertex.x,
        vertex.y,
        vertex.x + outHandle.x,
        vertex.y + outHandle.y,
        vertex.x + inHandle.x,
        vertex.y + inHandle.y,
      )
      return
    }
    const along = (other: Vec2) => {
      const distance = Math.hypot(other.x - vertex.x, other.y - vertex.y)
      const share = distance ? Math.min(distance / 2, radius) / distance : 0
      return {
        x: vertex.x + (other.x - vertex.x) * share,
        y: vertex.y + (other.y - vertex.y) * share,
      }
    }
    const before = along(path.vertices[(index - 1 + count) % count])
    const after = along(path.vertices[(index + 1) % count])
    add(
      before.x,
      before.y,
      before.x - (before.x - vertex.x) * ROUND,
      before.y - (before.y - vertex.y) * ROUND,
      before.x,
      before.y,
    )
    add(
      after.x,
      after.y,
      after.x,
      after.y,
      after.x - (after.x - vertex.x) * ROUND,
      after.y - (after.y - vertex.y) * ROUND,
    )
  })
  return result
}

// ---- lengths and trimming -------------------------------------------------------------

type Cubic = [Vec2, Vec2, Vec2, Vec2]

/** Samples per cubic for its length table (players use a table too). */
const SAMPLES = 48

interface Segment {
  cubic: Cubic
  /** cumulative length at t = i / SAMPLES */
  table: number[]
  length: number
}

const same = (a: Vec2, b: Vec2) => a.x === b.x && a.y === b.y

const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
})

function pointAt([p0, p1, p2, p3]: Cubic, t: number): Vec2 {
  const a = lerp(p0, p1, t)
  const b = lerp(p1, p2, t)
  const c = lerp(p2, p3, t)
  return lerp(lerp(a, b, t), lerp(b, c, t), t)
}

function segmentsOf(path: CubicPath): Segment[] {
  const count = path.vertices.length
  const segments: Segment[] = []
  const last = path.closed ? count : count - 1
  for (let index = 0; index < last; index += 1) {
    const next = (index + 1) % count
    const from = path.vertices[index]
    const to = path.vertices[next]
    const cubic: Cubic = [
      from,
      { x: from.x + path.outTangents[index].x, y: from.y + path.outTangents[index].y },
      { x: to.x + path.inTangents[next].x, y: to.y + path.inTangents[next].y },
      to,
    ]
    const table = [0]
    let previous = from
    for (let step = 1; step <= SAMPLES; step += 1) {
      const point = pointAt(cubic, step / SAMPLES)
      table.push(table[step - 1] + Math.hypot(point.x - previous.x, point.y - previous.y))
      previous = point
    }
    segments.push({ cubic, table, length: table[SAMPLES] })
  }
  return segments
}

function pathLength(path: CubicPath): number {
  return segmentsOf(path).reduce((sum, segment) => sum + segment.length, 0)
}

/** The total length of an outline's subpaths. */
export function outlineLength(paths: readonly CubicPath[]): number {
  return paths.reduce((sum, path) => sum + pathLength(path), 0)
}

/** The curve parameter at `distance` along a segment, from its length table. */
function parameterAt(segment: Segment, distance: number): number {
  const { table } = segment
  if (distance <= 0) return 0
  if (distance >= segment.length) return 1
  let step = 1
  while (table[step] < distance) step += 1
  const span = table[step] - table[step - 1]
  const within = span > 0 ? (distance - table[step - 1]) / span : 0
  return (step - 1 + within) / SAMPLES
}

/** The part of a cubic between t0 and t1, by de Casteljau. */
function subCubic([p0, p1, p2, p3]: Cubic, t0: number, t1: number): Cubic {
  // the part before t1
  const a = lerp(p0, p1, t1)
  const b = lerp(p1, p2, t1)
  const c = lerp(p2, p3, t1)
  const d = lerp(a, b, t1)
  const e = lerp(b, c, t1)
  const left: Cubic = [p0, a, d, lerp(d, e, t1)]
  if (t1 <= 0) return [p0, p0, p0, p0]
  // its part after t0 / t1
  const t = t0 / t1
  const f = lerp(left[0], left[1], t)
  const g = lerp(left[1], left[2], t)
  const h = lerp(left[2], left[3], t)
  const i = lerp(f, g, t)
  const j = lerp(g, h, t)
  return [lerp(i, j, t), j, h, left[3]]
}

/** The piece of one subpath from length `from` to `to` (both within it), as an open path. */
function piece(segments: Segment[], from: number, to: number): CubicPath | null {
  if (to - from <= 1e-9) return null
  const { path, add } = builder(false)
  let start = 0
  for (const segment of segments) {
    const end = start + segment.length
    if (end > from && start < to) {
      const [a, b, c, d] = segment.cubic
      // a straight segment stays one, without handles
      const straight = same(a, b) && same(c, d)
      const lineAt = (distance: number) =>
        lerp(a, d, Math.min(1, Math.max(0, segment.length ? distance / segment.length : 0)))
      const [p0, p1, p2, p3] = straight
        ? [lineAt(from - start), lineAt(from - start), lineAt(to - start), lineAt(to - start)]
        : subCubic(
            segment.cubic,
            parameterAt(segment, from - start),
            parameterAt(segment, to - start),
          )
      if (path.vertices.length === 0) add(p0.x, p0.y, p0.x, p0.y, p0.x, p0.y)
      const lastIndex = path.vertices.length - 1
      path.outTangents[lastIndex] = { x: p1.x - p0.x, y: p1.y - p0.y }
      add(p3.x, p3.y, p3.x, p3.y, p2.x, p2.y)
    }
    start = end
  }
  return path.vertices.length > 1 ? path : null
}

/** A piece continued by another that starts where it ends. */
function joined(first: CubicPath, second: CubicPath): CubicPath {
  return {
    vertices: [...first.vertices, ...second.vertices.slice(1)],
    inTangents: [...first.inTangents, ...second.inTangents.slice(1)],
    outTangents: [...first.outTangents.slice(0, -1), ...second.outTangents],
    closed: false,
  }
}

/**
 * Trim paths' start and end (percent) and offset (degrees) as lottie-web turns them into
 * fractions of the length: each end kept within 0..1, the offset added, swapped when the
 * start is past the end. The end may pass 1 (the trimmed part wraps around).
 */
export function trimRange(start: number, end: number, offset: number): [number, number] {
  let turn = (offset % 360) / 360
  if (turn < 0) turn += 1
  let s = Math.min(1, Math.max(0, start / 100)) + turn
  let e = Math.min(1, Math.max(0, end / 100)) + turn
  if (s > e) [s, e] = [e, s]
  return [Math.round(s * 10000) / 10000, Math.round(e * 10000) / 10000]
}

/** An outline trimmed to the fractions `s`..`e` of its whole length (`trimRange`). */
export function trimPaths(paths: readonly CubicPath[], s: number, e: number): CubicPath[] {
  if (s === e) return []
  if ((s === 0 && e === 1) || (s === 1 && e === 0)) return [...paths]
  const parts = paths.map(segmentsOf)
  const lengths = parts.map((segments) =>
    segments.reduce((sum, segment) => sum + segment.length, 0),
  )
  const total = lengths.reduce((sum, length) => sum + length, 0)
  const ranges: Array<[number, number]> =
    e <= 1
      ? [[s, e]]
      : s >= 1
        ? [[s - 1, e - 1]]
        : [
            [s, 1],
            [0, e - 1],
          ]
  const pieces = ranges.map((range) => {
    const result: CubicPath[] = []
    let start = 0
    parts.forEach((segments, index) => {
      const from = Math.max(range[0] * total, start) - start
      const to = Math.min(range[1] * total, start + lengths[index]) - start
      const part = to > from ? piece(segments, from, to) : null
      if (part) result.push(part)
      start += lengths[index]
    })
    return result
  })
  // around the start of a single closed path, the two pieces are one stroke
  if (pieces.length === 2 && paths.length === 1 && paths[0].closed) {
    const [[first], [second]] = pieces
    if (first && second) return [joined(first, second)]
  }
  return pieces.flat()
}

// ---- outlines of shape items ----------------------------------------------------------

/** The outline of a rectangle, ellipse, polystar or path item; null for other items. */
export function geometryOutline(
  item: JsonObject,
  path: string,
  context: ImportContext,
): Outline | null {
  const reversed = item.d === 3
  const vector = (key: string, fallback: number[]) =>
    readProperty(item[key], `${path}.${key}`, fallback, decodeVector, context)
  const scalar = (key: string, fallback = 0) =>
    readProperty(item[key], `${path}.${key}`, fallback, decodeScalar, context)
  if (item.ty === 'rc') {
    const position = vector('p', [0, 0])
    const size = vector('s', [0, 0])
    const radius = scalar('r')
    const rounded = radius.keyframes !== null || radius.value > 0
    return {
      at: (time) => [
        rectPath(
          valueAt(position, time),
          valueAt(size, time),
          valueAt(radius, time),
          reversed,
          rounded,
        ),
      ],
      sources: [position, size, radius],
      // the corner radius is kept within half the size
      affine: !radius.keyframes,
    }
  }
  if (item.ty === 'el') {
    const position = vector('p', [0, 0])
    const size = vector('s', [0, 0])
    return {
      at: (time) => [ellipsePath(valueAt(position, time), valueAt(size, time), reversed)],
      sources: [position, size],
      affine: true,
    }
  }
  if (item.ty === 'sr') {
    const star = item.sy !== 2
    const position = vector('p', [0, 0])
    const points = scalar('pt', 5)
    const rotation = scalar('r')
    const outerRadius = scalar('or')
    const outerRoundness = scalar('os')
    const innerRadius = star ? scalar('ir') : outerRadius
    const innerRoundness = star ? scalar('is') : outerRoundness
    return {
      at: (time) => [
        starPath({
          star,
          points: valueAt(points, time),
          position: valueAt(position, time),
          rotation: valueAt(rotation, time),
          outerRadius: valueAt(outerRadius, time),
          innerRadius: valueAt(innerRadius, time),
          outerRoundness: valueAt(outerRoundness, time),
          innerRoundness: valueAt(innerRoundness, time),
          reversed,
        }),
      ],
      sources: [
        position,
        points,
        rotation,
        outerRadius,
        outerRoundness,
        innerRadius,
        innerRoundness,
      ],
      // the vertices move in a straight line with the position, a radius or a roundness
      affine: !points.keyframes && !rotation.keyframes,
    }
  }
  if (item.ty === 'sh') {
    const shape = readProperty(
      item.ks,
      `${path}.ks`,
      { vertices: [], inTangents: [], outTangents: [], closed: false },
      decodeShape,
      context,
    )
    return {
      // the source path data (`smD`) is dropped: the vertices are what modifiers change
      at: (time) => {
        const { vertices, inTangents, outTangents, closed } = valueAt(shape, time, mixShapes)
        return [{ vertices, inTangents, outTangents, closed }]
      },
      sources: [shape],
      affine: true,
    }
  }
  return null
}
