// SPDX-License-Identifier: Apache-2.0
// Bounding boxes of SVG shapes and 2D matrices for the asset checker
// (docs/spec/svg-asset-library.md). Curves are sampled, so a box is exact to well under
// a unit at the asset's 1000-unit scale.

const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g

/** The numbers in an attribute such as `points` or a path's `d`. */
function numbers(text) {
  return (String(text).match(NUMBER) ?? []).map(Number)
}

export function emptyBox() {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
}

export function isEmptyBox(box) {
  return !(box.minX <= box.maxX && box.minY <= box.maxY)
}

function addPoint(box, x, y, pad = 0) {
  box.minX = Math.min(box.minX, x - pad)
  box.minY = Math.min(box.minY, y - pad)
  box.maxX = Math.max(box.maxX, x + pad)
  box.maxY = Math.max(box.maxY, y + pad)
}

export function unionBox(a, b) {
  if (isEmptyBox(b)) return a
  addPoint(a, b.minX, b.minY)
  addPoint(a, b.maxX, b.maxY)
  return a
}

const STEPS = 16

/** The points a path's outline passes through, curves and arcs sampled. */
function pathPoints(d) {
  const tokens =
    String(d).match(/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []
  const points = []
  const starts = []
  let i = 0
  let cmd = ''
  let x = 0
  let y = 0
  let startX = 0
  let startY = 0
  let lastCtrl = null
  let lastQuad = null
  const lines = []
  let curves = 0
  /** A straight segment from the last point to (x, y). */
  const line = () => {
    const [px, py] = points[points.length - 1] ?? [x, y]
    lines.push([px, py, x, y])
    points.push([x, y])
  }
  const num = () => {
    const value = Number(tokens[i++])
    if (!Number.isFinite(value)) throw new Error(`bad number in path data near token ${i}`)
    return value
  }
  const cubic = (x1, y1, x2, y2, ex, ey) => {
    curves++
    for (let s = 1; s <= STEPS; s++) {
      const t = s / STEPS
      const u = 1 - t
      points.push([
        u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * ex,
        u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * ey,
      ])
    }
  }
  const quad = (x1, y1, ex, ey) => {
    curves++
    for (let s = 1; s <= STEPS; s++) {
      const t = s / STEPS
      const u = 1 - t
      points.push([
        u * u * x + 2 * u * t * x1 + t * t * ex,
        u * u * y + 2 * u * t * y1 + t * t * ey,
      ])
    }
  }
  while (i < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[i])) cmd = tokens[i++]
    else if (!cmd) throw new Error('path data must start with a command')
    const rel = cmd === cmd.toLowerCase()
    const ox = rel ? x : 0
    const oy = rel ? y : 0
    switch (cmd.toUpperCase()) {
      case 'M': {
        x = ox + num()
        y = oy + num()
        startX = x
        startY = y
        // a move starts a new subpath: nothing is drawn from the previous point
        if (points.length) starts.push(points.length)
        points.push([x, y])
        cmd = rel ? 'l' : 'L'
        lastCtrl = lastQuad = null
        break
      }
      case 'L':
        x = ox + num()
        y = oy + num()
        line()
        lastCtrl = lastQuad = null
        break
      case 'H':
        x = ox + num()
        line()
        lastCtrl = lastQuad = null
        break
      case 'V':
        y = oy + num()
        line()
        lastCtrl = lastQuad = null
        break
      case 'C': {
        const x1 = ox + num(),
          y1 = oy + num(),
          x2 = ox + num(),
          y2 = oy + num()
        const ex = ox + num(),
          ey = oy + num()
        cubic(x1, y1, x2, y2, ex, ey)
        lastCtrl = [x2, y2]
        lastQuad = null
        x = ex
        y = ey
        break
      }
      case 'S': {
        const x1 = lastCtrl ? 2 * x - lastCtrl[0] : x
        const y1 = lastCtrl ? 2 * y - lastCtrl[1] : y
        const x2 = ox + num(),
          y2 = oy + num(),
          ex = ox + num(),
          ey = oy + num()
        cubic(x1, y1, x2, y2, ex, ey)
        lastCtrl = [x2, y2]
        lastQuad = null
        x = ex
        y = ey
        break
      }
      case 'Q': {
        const x1 = ox + num(),
          y1 = oy + num(),
          ex = ox + num(),
          ey = oy + num()
        quad(x1, y1, ex, ey)
        lastQuad = [x1, y1]
        lastCtrl = null
        x = ex
        y = ey
        break
      }
      case 'T': {
        const x1 = lastQuad ? 2 * x - lastQuad[0] : x
        const y1 = lastQuad ? 2 * y - lastQuad[1] : y
        const ex = ox + num(),
          ey = oy + num()
        quad(x1, y1, ex, ey)
        lastQuad = [x1, y1]
        lastCtrl = null
        x = ex
        y = ey
        break
      }
      case 'A': {
        const rx = Math.abs(num()),
          ry = Math.abs(num()),
          phi = num(),
          large = num(),
          sweep = num()
        const ex = ox + num(),
          ey = oy + num()
        arcPoints(points, x, y, rx, ry, phi, large, sweep, ex, ey)
        curves++
        x = ex
        y = ey
        lastCtrl = lastQuad = null
        break
      }
      case 'Z':
        x = startX
        y = startY
        line() // the closing edge is drawn
        lastCtrl = lastQuad = null
        cmd = ''
        break
      default:
        throw new Error(`unknown path command ${cmd}`)
    }
  }
  // Indices where a subpath starts (no line drawn into them), for outline measures.
  points.starts = starts
  // The straight segments [x1, y1, x2, y2] and the count of curved ones (style rules, section 4).
  points.lines = lines
  points.curves = curves
  return points
}

/** Samples an SVG elliptical arc (endpoint form, SVG 1.1 F.6.5) into `out`. */
function arcPoints(out, x1, y1, rx, ry, phiDeg, large, sweep, x2, y2) {
  if (rx === 0 || ry === 0) {
    out.push([x2, y2])
    return
  }
  const phi = (phiDeg * Math.PI) / 180
  const cos = Math.cos(phi)
  const sin = Math.sin(phi)
  const dx = (x1 - x2) / 2
  const dy = (y1 - y2) / 2
  const x1p = cos * dx + sin * dy
  const y1p = -sin * dx + cos * dy
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
  if (lambda > 1) {
    rx *= Math.sqrt(lambda)
    ry *= Math.sqrt(lambda)
  }
  const sign = large !== sweep ? 1 : -1
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p
  const coef = sign * Math.sqrt(Math.max(0, num / (rx * rx * y1p * y1p + ry * ry * x1p * x1p)))
  const cxp = (coef * rx * y1p) / ry
  const cyp = (-coef * ry * x1p) / rx
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2
  const angle = (ux, uy, vx, vy) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
    return a
  }
  const theta = angle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry)
  let delta = angle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
  if (!sweep && delta > 0) delta -= 2 * Math.PI
  if (sweep && delta < 0) delta += 2 * Math.PI
  const steps = STEPS * 2
  for (let s = 1; s <= steps; s++) {
    const t = theta + (delta * s) / steps
    const px = rx * Math.cos(t)
    const py = ry * Math.sin(t)
    out.push([cos * px - sin * py + cx, sin * px + cos * py + cy])
  }
}

const num0 = (value) => (value === undefined ? 0 : Number(value))

/** The geometry box of one shape element (no stroke), or null for a non-shape. */
export function shapeBox(element) {
  const a = (name) => element.attrs.get(name)
  const box = emptyBox()
  switch (element.name) {
    case 'path':
      for (const [x, y] of pathPoints(a('d') ?? '')) addPoint(box, x, y)
      return box
    case 'circle': {
      const r = num0(a('r'))
      addPoint(box, num0(a('cx')), num0(a('cy')), r)
      return box
    }
    case 'ellipse': {
      const cx = num0(a('cx')),
        cy = num0(a('cy'))
      addPoint(box, cx - num0(a('rx')), cy - num0(a('ry')))
      addPoint(box, cx + num0(a('rx')), cy + num0(a('ry')))
      return box
    }
    case 'rect': {
      const x = num0(a('x')),
        y = num0(a('y'))
      addPoint(box, x, y)
      addPoint(box, x + num0(a('width')), y + num0(a('height')))
      return box
    }
    case 'line':
      addPoint(box, num0(a('x1')), num0(a('y1')))
      addPoint(box, num0(a('x2')), num0(a('y2')))
      return box
    case 'polygon':
    case 'polyline': {
      const values = numbers(a('points') ?? '')
      for (let i = 0; i + 1 < values.length; i += 2) addPoint(box, values[i], values[i + 1])
      return box
    }
    default:
      return null
  }
}

// Matrices are [a, b, c, d, e, f] as in SVG's matrix().

// The matrix maths of posing is one copy, the rigs' own.
export {
  IDENTITY,
  multiply,
  rotateAbout,
  translate,
} from '../../../packages/artboard/src/rig/pose.ts'

export function applyMatrix(m, x, y) {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

/** The matrix of a `transform="matrix(a b c d e f)"` value, or null for any other transform. */
export function parseMatrix(value) {
  const found = /^\s*matrix\(([^)]*)\)\s*$/.exec(String(value))
  const values = found ? numbers(found[1]) : []
  return values.length === 6 && values.every(Number.isFinite) ? values : null
}

/** The direction from (x1, y1) to (x2, y2) in degrees, clockwise from +x (y down). */
export function direction(x1, y1, x2, y2) {
  return (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI
}

/** The signed smallest difference a − b of two angles, in (−180, 180]. */
export function angleDiff(a, b) {
  let d = (a - b) % 360
  if (d > 180) d -= 360
  if (d <= -180) d += 360
  return d
}

/** Points along a shape's outline (curves and round shapes sampled), for posed bounds. */
export function shapePoints(element) {
  const a = (name) => num0(element.attrs.get(name))
  const round = (cx, cy, rx, ry) =>
    Array.from({ length: 32 }, (_, i) => {
      const t = (i / 32) * 2 * Math.PI
      return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)]
    })
  switch (element.name) {
    case 'path':
      return pathPoints(element.attrs.get('d') ?? '')
    case 'circle':
      return round(a('cx'), a('cy'), a('r'), a('r'))
    case 'ellipse':
      return round(a('cx'), a('cy'), a('rx'), a('ry'))
    case 'rect': {
      const [x, y, w, h] = [a('x'), a('y'), a('width'), a('height')]
      return [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ]
    }
    case 'line':
      return [
        [a('x1'), a('y1')],
        [a('x2'), a('y2')],
      ]
    case 'polygon':
    case 'polyline': {
      const values = numbers(element.attrs.get('points') ?? '')
      const out = []
      for (let i = 0; i + 1 < values.length; i += 2) out.push([values[i], values[i + 1]])
      return out
    }
    default:
      return []
  }
}

/**
 * A shape's drawn segments: `lines`, its straight edges as [x1, y1, x2, y2], and `curves`, how
 * many curved ones it has (a circle or an ellipse is one curve).
 */
export function shapeSegments(element) {
  if (element.name === 'path') {
    const { lines, curves } = pathPoints(element.attrs.get('d') ?? '')
    return { lines, curves }
  }
  if (element.name === 'circle' || element.name === 'ellipse') return { lines: [], curves: 1 }
  const points = shapePoints(element)
  if ((element.name === 'rect' || element.name === 'polygon') && points.length)
    points.push(points[0])
  const lines = []
  for (let i = 1; i < points.length; i++) lines.push([...points[i - 1], ...points[i]])
  return { lines, curves: 0 }
}

/** The geometry box of a shape after the matrix `m` (curves and round shapes sampled). */
export function transformedBox(element, m) {
  const box = emptyBox()
  for (const [x, y] of shapePoints(element)) addPoint(box, ...applyMatrix(m, x, y))
  return box
}
