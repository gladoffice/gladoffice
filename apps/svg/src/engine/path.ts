// SPDX-License-Identifier: Apache-2.0
import type { Vec2 } from '../model/types'

interface PathSegment {
  command: string
  values: number[]
}

export interface CubicPath {
  vertices: Vec2[]
  inTangents: Vec2[]
  outTangents: Vec2[]
  closed: boolean
}

const PATH_ARITY: Record<string, number> = {
  M: 2,
  L: 2,
  H: 1,
  V: 1,
  C: 6,
  S: 4,
  Q: 4,
  T: 2,
  A: 7,
  Z: 0,
}

function tokenizePath(path: string): Array<string | number> | null {
  const tokens: Array<string | number> = []
  const numberPattern = /^[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/
  let index = 0
  while (index < path.length) {
    const rest = path.slice(index)
    const separator = rest.match(/^[\s,]+/)
    if (separator) {
      index += separator[0].length
      continue
    }
    const command = rest[0]
    if (/[a-zA-Z]/.test(command)) {
      if (!(command.toUpperCase() in PATH_ARITY)) return null
      tokens.push(command)
      index += 1
      continue
    }
    const numberMatch = rest.match(numberPattern)
    if (!numberMatch) return null
    const value = Number(numberMatch[0])
    if (!Number.isFinite(value)) return null
    tokens.push(value)
    index += numberMatch[0].length
  }
  return tokens
}

/** Parse SVG path data while retaining its original commands and coordinates. */
export function parsePathData(path: string): PathSegment[] | null {
  const tokens = tokenizePath(path)
  if (!tokens || tokens.length === 0) return null
  const segments: PathSegment[] = []
  let index = 0
  let command: string | null = null

  while (index < tokens.length) {
    if (typeof tokens[index] === 'string') command = tokens[index++] as string
    if (!command) return null
    const upper = command.toUpperCase()
    const arity = PATH_ARITY[upper]
    if (arity === undefined) return null
    if (arity === 0) {
      segments.push({ command, values: [] })
      command = null
      continue
    }
    if (index + arity > tokens.length) return null
    const values = tokens.slice(index, index + arity)
    if (values.some((value) => typeof value !== 'number')) return null
    segments.push({ command, values: values as number[] })
    index += arity
    if (upper === 'M') command = command === 'M' ? 'L' : 'l'
  }

  return segments
}

function point(x: number, y: number): Vec2 {
  return { x, y }
}

function samePoint(left: Vec2, right: Vec2): boolean {
  return Math.abs(left.x - right.x) < 1e-9 && Math.abs(left.y - right.y) < 1e-9
}

function rotatePoint(value: Vec2, radians: number): Vec2 {
  const cosine = Math.cos(radians)
  const sine = Math.sin(radians)
  return {
    x: cosine * value.x - sine * value.y,
    y: sine * value.x + cosine * value.y,
  }
}

interface CubicSegment {
  control1: Vec2
  control2: Vec2
  end: Vec2
}

function vectorAngle(from: Vec2, to: Vec2): number {
  const denominator = Math.hypot(from.x, from.y) * Math.hypot(to.x, to.y)
  if (denominator === 0) return 0
  const cosine = Math.min(1, Math.max(-1, (from.x * to.x + from.y * to.y) / denominator))
  const sign = from.x * to.y - from.y * to.x < 0 ? -1 : 1
  return sign * Math.acos(cosine)
}

function arcToCubics(
  start: Vec2,
  radiusX: number,
  radiusY: number,
  rotationDegrees: number,
  largeArc: boolean,
  sweep: boolean,
  end: Vec2,
): CubicSegment[] {
  let rx = Math.abs(radiusX)
  let ry = Math.abs(radiusY)
  if (rx === 0 || ry === 0 || samePoint(start, end)) {
    return samePoint(start, end) ? [] : [{ control1: start, control2: end, end }]
  }

  const phi = ((rotationDegrees % 360) * Math.PI) / 180
  const cosine = Math.cos(phi)
  const sine = Math.sin(phi)
  const dx = (start.x - end.x) / 2
  const dy = (start.y - end.y) / 2
  const transformedX = cosine * dx + sine * dy
  const transformedY = -sine * dx + cosine * dy
  const radiiScale = transformedX ** 2 / rx ** 2 + transformedY ** 2 / ry ** 2
  if (radiiScale > 1) {
    const scale = Math.sqrt(radiiScale)
    rx *= scale
    ry *= scale
  }

  const numerator = Math.max(
    0,
    rx ** 2 * ry ** 2 - rx ** 2 * transformedY ** 2 - ry ** 2 * transformedX ** 2,
  )
  const denominator = rx ** 2 * transformedY ** 2 + ry ** 2 * transformedX ** 2
  const coefficient =
    (largeArc === sweep ? -1 : 1) * Math.sqrt(denominator === 0 ? 0 : numerator / denominator)
  const centerPrime = {
    x: (coefficient * rx * transformedY) / ry,
    y: (coefficient * -ry * transformedX) / rx,
  }
  const center = {
    x: cosine * centerPrime.x - sine * centerPrime.y + (start.x + end.x) / 2,
    y: sine * centerPrime.x + cosine * centerPrime.y + (start.y + end.y) / 2,
  }

  const startVector = {
    x: (transformedX - centerPrime.x) / rx,
    y: (transformedY - centerPrime.y) / ry,
  }
  const endVector = {
    x: (-transformedX - centerPrime.x) / rx,
    y: (-transformedY - centerPrime.y) / ry,
  }
  const startAngle = vectorAngle({ x: 1, y: 0 }, startVector)
  let sweepAngle = vectorAngle(startVector, endVector)
  if (!sweep && sweepAngle > 0) sweepAngle -= Math.PI * 2
  if (sweep && sweepAngle < 0) sweepAngle += Math.PI * 2

  const count = Math.max(1, Math.ceil(Math.abs(sweepAngle) / (Math.PI / 2)))
  const step = sweepAngle / count
  const result: CubicSegment[] = []
  for (let index = 0; index < count; index += 1) {
    const angle1 = startAngle + index * step
    const angle2 = angle1 + step
    const alpha = (4 / 3) * Math.tan(step / 4)
    const localStart = point(rx * Math.cos(angle1), ry * Math.sin(angle1))
    const localEnd = point(rx * Math.cos(angle2), ry * Math.sin(angle2))
    const derivativeStart = point(-rx * Math.sin(angle1), ry * Math.cos(angle1))
    const derivativeEnd = point(-rx * Math.sin(angle2), ry * Math.cos(angle2))
    const rotatedStart = rotatePoint(localStart, phi)
    const rotatedEnd = rotatePoint(localEnd, phi)
    const rotatedDerivativeStart = rotatePoint(derivativeStart, phi)
    const rotatedDerivativeEnd = rotatePoint(derivativeEnd, phi)
    result.push({
      control1: point(
        center.x + rotatedStart.x + alpha * rotatedDerivativeStart.x,
        center.y + rotatedStart.y + alpha * rotatedDerivativeStart.y,
      ),
      control2: point(
        center.x + rotatedEnd.x - alpha * rotatedDerivativeEnd.x,
        center.y + rotatedEnd.y - alpha * rotatedDerivativeEnd.y,
      ),
      end: index === count - 1 ? end : point(center.x + rotatedEnd.x, center.y + rotatedEnd.y),
    })
  }
  return result
}

function absolutePoint(values: number[], relative: boolean, cursor: Vec2, offset = 0): Vec2 {
  return point(
    values[offset] + (relative ? cursor.x : 0),
    values[offset + 1] + (relative ? cursor.y : 0),
  )
}

/** Convert every SVG segment to absolute cubic geometry suitable for Lottie paths. */
export function pathDataToCubicPaths(path: string): CubicPath[] | null {
  const segments = parsePathData(path)
  if (!segments) return null
  const paths: CubicPath[] = []
  let current: CubicPath | null = null
  let cursor = point(0, 0)
  let start = point(0, 0)
  let previousCommand = ''
  let cubicControl: Vec2 | null = null
  let quadraticControl: Vec2 | null = null

  const finish = () => {
    if (!current || current.vertices.length === 0) return
    if (
      current.closed &&
      current.vertices.length > 1 &&
      samePoint(current.vertices[0], current.vertices.at(-1)!)
    ) {
      current.inTangents[0] = current.inTangents.at(-1)!
      current.vertices.pop()
      current.inTangents.pop()
      current.outTangents.pop()
    }
    paths.push(current)
    current = null
  }

  const addCubic = (control1: Vec2, control2: Vec2, end: Vec2) => {
    if (!current) return
    const previousIndex = current.vertices.length - 1
    current.outTangents[previousIndex] = point(control1.x - cursor.x, control1.y - cursor.y)
    current.vertices.push(end)
    current.inTangents.push(point(control2.x - end.x, control2.y - end.y))
    current.outTangents.push(point(0, 0))
    cursor = end
  }

  for (const segment of segments) {
    const upper = segment.command.toUpperCase()
    const relative = segment.command === segment.command.toLowerCase()
    const values = segment.values

    // a drawing command after Z starts a new subpath where the closed one started (SVG 2,
    // 9.3.4), so a contour drawn without its own M is still a contour
    if (upper !== 'M' && upper !== 'Z' && current?.closed) {
      finish()
      current = {
        vertices: [start],
        inTangents: [point(0, 0)],
        outTangents: [point(0, 0)],
        closed: false,
      }
    }

    if (upper === 'M') {
      finish()
      cursor = absolutePoint(values, relative, cursor)
      start = cursor
      current = {
        vertices: [cursor],
        inTangents: [point(0, 0)],
        outTangents: [point(0, 0)],
        closed: false,
      }
    } else if (!current) {
      return null
    } else if (upper === 'L') {
      const end = absolutePoint(values, relative, cursor)
      addCubic(cursor, end, end)
    } else if (upper === 'H') {
      const end = point(values[0] + (relative ? cursor.x : 0), cursor.y)
      addCubic(cursor, end, end)
    } else if (upper === 'V') {
      const end = point(cursor.x, values[0] + (relative ? cursor.y : 0))
      addCubic(cursor, end, end)
    } else if (upper === 'C') {
      const base = cursor
      const control1 = absolutePoint(values, relative, base)
      const control2 = absolutePoint(values, relative, base, 2)
      const end = absolutePoint(values, relative, base, 4)
      addCubic(control1, control2, end)
      cubicControl = control2
    } else if (upper === 'S') {
      const base = cursor
      const control1 =
        (previousCommand === 'C' || previousCommand === 'S') && cubicControl
          ? point(base.x * 2 - cubicControl.x, base.y * 2 - cubicControl.y)
          : base
      const control2 = absolutePoint(values, relative, base)
      const end = absolutePoint(values, relative, base, 2)
      addCubic(control1, control2, end)
      cubicControl = control2
    } else if (upper === 'Q') {
      const base = cursor
      const control = absolutePoint(values, relative, base)
      const end = absolutePoint(values, relative, base, 2)
      addCubic(
        point(base.x + (2 / 3) * (control.x - base.x), base.y + (2 / 3) * (control.y - base.y)),
        point(end.x + (2 / 3) * (control.x - end.x), end.y + (2 / 3) * (control.y - end.y)),
        end,
      )
      quadraticControl = control
    } else if (upper === 'T') {
      const base = cursor
      const control: Vec2 =
        (previousCommand === 'Q' || previousCommand === 'T') && quadraticControl
          ? point(base.x * 2 - quadraticControl.x, base.y * 2 - quadraticControl.y)
          : base
      const end = absolutePoint(values, relative, base)
      addCubic(
        point(base.x + (2 / 3) * (control.x - base.x), base.y + (2 / 3) * (control.y - base.y)),
        point(end.x + (2 / 3) * (control.x - end.x), end.y + (2 / 3) * (control.y - end.y)),
        end,
      )
      quadraticControl = control
    } else if (upper === 'A') {
      const base = cursor
      const end = absolutePoint(values, relative, base, 5)
      const cubics = arcToCubics(
        base,
        values[0],
        values[1],
        values[2],
        values[3] !== 0,
        values[4] !== 0,
        end,
      )
      cubics.forEach((cubic) => addCubic(cubic.control1, cubic.control2, cubic.end))
    } else if (upper === 'Z') {
      if (!samePoint(cursor, start)) {
        const lastIndex = current.vertices.length - 1
        current.outTangents[lastIndex] = point(0, 0)
        current.inTangents[0] = point(0, 0)
      }
      current.closed = true
      cursor = start
    }

    if (upper !== 'C' && upper !== 'S') cubicControl = null
    if (upper !== 'Q' && upper !== 'T') quadraticControl = null
    previousCommand = upper
  }
  finish()
  return paths
}
