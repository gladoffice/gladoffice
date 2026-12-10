// SPDX-License-Identifier: Apache-2.0
// Shape layers' source (docs/spec/image-editor.md, Layer model › Shape layers): the geometry,
// fill and stroke a shape layer's pixels are always drawn from, as a text layer's are from its
// text. Pure, so it runs in the PSD worker and in tests; loaded with the shape tools.
import { hexRgb } from '../adjust/maths'
import { blank, type Pixels } from '../pixels'
import { fillSelected, lassoMask } from '../selection'
import { boxOf } from '../tools/paint/drag'
import { flattenPath, type Anchor, type PenPath } from '../tools/pen/path'
import { apply, homography, type Box, type Point, type Quad } from '../transform'

/** the geometry in picture pixels; a box is [x0, y0, x1, y1] with x0 ≤ x1 and y0 ≤ y1 */
export type ShapeGeometry =
  | { kind: 'rect'; box: Box }
  | { kind: 'ellipse'; box: Box }
  | { kind: 'rounded'; box: Box; radius: number }
  | { kind: 'polygon'; box: Box; sides: number }
  | { kind: 'star'; box: Box; points: number }
  | { kind: 'line'; from: Point; to: Point; width: number }
  | { kind: 'arrow'; from: Point; to: Point; width: number }
  | { kind: 'path'; paths: PenPath[] }

/** what a shape layer keeps beside its pixels; never changed in place (a change sets a new one) */
export interface ShapeSource {
  geometry: ShapeGeometry
  /** `#rrggbb`, or null for none */
  fill: string | null
  /**
   * on a closed edge inside it, centred on it or outside it (`align`, inside when absent);
   * centred on an open path; null for none. `cap` and `join` round when absent; `dash` the
   * dash and gap lengths in stroke widths, as Photoshop's (solid when absent)
   */
  stroke: {
    color: string
    width: number
    align?: StrokeAlign
    cap?: StrokeCap
    join?: StrokeJoin
    dash?: number[]
  } | null
}

/** where a closed shape's stroke lies against its edge (Photoshop's Align) */
export type StrokeAlign = 'inside' | 'center' | 'outside'
/** how an open stroke and each dash ends (Photoshop's Caps) */
export type StrokeCap = 'butt' | 'round' | 'square'
/** how a stroke turns a corner (Photoshop's Corners) */
export type StrokeJoin = 'miter' | 'round' | 'bevel'

/** the shape tools' kinds as geometry kinds */
export const KINDS = {
  shapeRect: 'rect',
  shapeRounded: 'rounded',
  shapeEllipse: 'ellipse',
  shapePolygon: 'polygon',
  shapeStar: 'star',
  shapeLine: 'line',
  shapeArrow: 'arrow',
} as const
export type ShapeKind = keyof typeof KINDS

/** the drag's settings a geometry takes */
interface ShapeSettings {
  /** a line's or arrow's width */
  width: number
  radius: number
  sides: number
  points: number
}

const clampCount = (n: number) => Math.min(12, Math.max(3, Math.round(n)))
const spanOf = (a: Point, b: Point): Box => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[0], b[0]),
  Math.max(a[1], b[1]),
]

/** the geometry of a drag from a to b with a shape tool; null when too small */
export function dragGeometry(
  kind: ShapeKind,
  s: ShapeSettings,
  a: Point,
  b: Point,
): ShapeGeometry | null {
  const k = KINDS[kind]
  if (k === 'line' || k === 'arrow')
    return Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.5
      ? null
      : { kind: k, from: a, to: b, width: Math.max(1, s.width) }
  const box = spanOf(a, b)
  if (box[2] - box[0] < 0.5 || box[3] - box[1] < 0.5) return null
  if (k === 'rounded') return { kind: k, box, radius: Math.max(0, s.radius) }
  if (k === 'polygon') return { kind: k, box, sides: clampCount(s.sides) }
  if (k === 'star') return { kind: k, box, points: clampCount(s.points) }
  return { kind: k, box }
}

/** a regular polygon (a star: every other corner at half the radius), its first corner at the top */
function regular(n: number, star: boolean): Point[] {
  const count = star ? n * 2 : n
  return Array.from({ length: count }, (_, k) => {
    const angle = -Math.PI / 2 + (k * 2 * Math.PI) / count
    const r = star && k % 2 ? 0.5 : 1
    return [Math.cos(angle) * r, Math.sin(angle) * r]
  })
}

/** an outline to rasterise: a polygon, or an open polyline */
interface Outline {
  points: Point[]
  closed: boolean
}

/** the geometry as polygons (a path: each subpath flattened) */
export function outlines(g: ShapeGeometry): Outline[] {
  if (g.kind === 'path') return g.paths.map((p) => ({ points: flattenPath(p), closed: p.closed }))
  if (g.kind === 'line' || g.kind === 'arrow') {
    const [a, b] = [g.from, g.to]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const len = Math.hypot(dx, dy) || 1
    const at = (along: number, across: number): Point => [
      a[0] + (dx * along - dy * across) / len,
      a[1] + (dy * along + dx * across) / len,
    ]
    const hw = g.width / 2
    if (g.kind === 'line')
      return [{ points: [at(0, -hw), at(len, -hw), at(len, hw), at(0, hw)], closed: true }]
    // the head: three widths long and three wide, at the end
    const base = Math.max(0, len - 3 * g.width)
    const head = 1.5 * g.width
    return [
      {
        points: [
          at(0, -hw),
          at(base, -hw),
          at(base, -head),
          at(len, 0),
          at(base, head),
          at(base, hw),
          at(0, hw),
        ],
        closed: true,
      },
    ]
  }
  const [x0, y0, x1, y1] = g.box
  const w = x1 - x0
  const h = y1 - y0
  if (g.kind === 'rounded') {
    const r = Math.min(Math.max(0, g.radius), w / 2, h / 2)
    const steps = Math.min(64, Math.max(4, Math.ceil(r)))
    const corners: [number, number, number][] = [
      [x0 + w - r, y0 + r, -Math.PI / 2],
      [x0 + w - r, y0 + h - r, 0],
      [x0 + r, y0 + h - r, Math.PI / 2],
      [x0 + r, y0 + r, Math.PI],
    ]
    const points = corners.flatMap(([cx, cy, from]) =>
      Array.from({ length: steps + 1 }, (_, k): Point => {
        const angle = from + (k * Math.PI) / 2 / steps
        return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]
      }),
    )
    return [{ points, closed: true }]
  }
  // a unit shape, stretched so that its box is the shape's
  const unit: Point[] =
    g.kind === 'rect'
      ? [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ]
      : g.kind === 'ellipse'
        ? regular(Math.min(512, Math.max(24, 4 * Math.ceil((w + h) / 2))), false)
        : regular(clampCount(g.kind === 'star' ? g.points : g.sides), g.kind === 'star')
  const xs = unit.map((q) => q[0])
  const ys = unit.map((q) => q[1])
  const [ux, uy] = [Math.min(...xs), Math.min(...ys)]
  const [uw, uh] = [Math.max(...xs) - ux, Math.max(...ys) - uy]
  return [
    {
      points: unit.map(([x, y]): Point => [x0 + ((x - ux) / uw) * w, y0 + ((y - uy) / uh) * h]),
      closed: true,
    },
  ]
}

/**
 * The coverage (0–255 a pixel) of the band within `reach` of an outline's edges: a closed
 * outline's band of that width inside its edge, an open one's centred band (reach: half its width).
 */
function band(
  width: number,
  height: number,
  outline: Outline,
  reach: number,
  align: StrokeAlign = 'inside',
  look: Look | null = null,
): Uint8Array {
  const { points, closed } = outline
  const out = new Uint8Array(width * height)
  const segments = closed ? points.length : points.length - 1
  if (look) styledBand(out, width, height, outline, reach, look)
  else
    for (let i = 0; i < segments; i++) {
      const [ax, ay] = points[i]!
      const [bx, by] = points[(i + 1) % points.length]!
      const dx = bx - ax
      const dy = by - ay
      const len2 = dx * dx + dy * dy || 1
      const [x0, y0, x1, y1] = boxOf(
        [
          [ax, ay],
          [bx, by],
        ],
        reach + 1,
        width,
        height,
      ) as Box
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          // the distance from the pixel's centre to the edge
          const t = Math.min(1, Math.max(0, ((x + 0.5 - ax) * dx + (y + 0.5 - ay) * dy) / len2))
          const d = Math.hypot(x + 0.5 - ax - t * dx, y + 0.5 - ay - t * dy)
          const q = y * width + x
          out[q] = Math.max(out[q]!, Math.round(Math.min(1, Math.max(0, reach - d + 0.5)) * 255))
        }
    }
  if (closed && align !== 'center') {
    const inside = lassoMask(width, height, points)
    for (let q = 0; q < out.length; q++)
      out[q] = Math.min(out[q]!, align === 'inside' ? inside[q]! : 255 - inside[q]!)
  }
  return out
}

/** a stroke's caps, joins and dashes (dash and gap lengths in pixels), when not round and solid */
interface Look {
  cap: StrokeCap
  join: StrokeJoin
  dash: number[] | null
}

/** Photoshop's and SVG's default: a miter longer than 4 stroke widths becomes a bevel */
const MITER_LIMIT = 4

/**
 * `band`'s coverage with caps, joins and dashes: each segment covers the pixels whose
 * foot lies on it (butt ends), an open outline's ends get its caps, each corner its join,
 * and a dash pattern runs along the outline's length, each dash ended by the caps
 */
function styledBand(
  out: Uint8Array,
  width: number,
  height: number,
  { points, closed }: Outline,
  reach: number,
  { cap, join, dash }: Look,
): void {
  const n = points.length
  const segments = closed ? n : n - 1
  const period = dash?.reduce((a, b) => a + b, 0) ?? 0
  /** how far (along the outline) `s` lies from the nearest dash; 0 on one */
  const offDash = (s: number): number => {
    if (!dash || period <= 0) return 0
    const at = ((s % period) + period) % period
    let best = Infinity
    for (let k = 0, from = 0; k < dash.length; from += dash[k]!, k++) {
      if (k % 2) continue
      const to = from + dash[k]!
      if (at >= from && at <= to) return 0
      // the dash before and after, the pattern repeated
      for (const shift of [-period, 0, period])
        best = Math.min(best, Math.abs(at - (to + shift)), Math.abs(from + shift - at))
    }
    return best
  }
  // where each point lies along the outline
  const lengths = [0]
  for (let i = 1; i < n; i++)
    lengths.push(
      lengths[i - 1]! +
        Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]),
    )
  const put = (q: number, coverage: number) => {
    const v = Math.round(Math.min(1, Math.max(0, coverage)) * 255)
    if (v > out[q]!) out[q] = v
  }
  const edge = (gap: number, d: number): number =>
    // past a dash's or the outline's end by `gap`: the cap decides
    gap <= 0
      ? reach - d + 0.5
      : cap === 'butt'
        ? Math.min(reach - d, 0.5 - gap) + 0.5
        : cap === 'square'
          ? Math.min(reach - d, reach - gap) + 0.5
          : reach - Math.hypot(gap, d) + 0.5
  let along = 0
  for (let i = 0; i < segments; i++) {
    const [ax, ay] = points[i]!
    const [bx, by] = points[(i + 1) % n]!
    const dx = bx - ax
    const dy = by - ay
    const len = Math.hypot(dx, dy) || 1
    const first = !closed && i === 0
    const last = !closed && i === segments - 1
    const [x0, y0, x1, y1] = boxOf(
      [
        [ax, ay],
        [bx, by],
      ],
      reach * 1.5 + 1,
      width,
      height,
    ) as Box
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const px = x + 0.5 - ax
        const py = y + 0.5 - ay
        const t = (px * dx + py * dy) / len
        const d = Math.abs(px * dy - py * dx) / len
        // before the start or past the end of the segment: an outline's end (its cap), or a
        // corner (its join, below)
        const before = t < 0 ? -t : t > len ? t - len : 0
        if (before && !((t < 0 && first) || (t > len && last))) continue
        const s = along + Math.min(len, Math.max(0, t))
        put(y * width + x, edge(Math.max(before, offDash(s)), d))
      }
    along += len
  }
  // the corners: the wedge outside between two segments, as `join` says
  for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
    const p = points[i]!
    const a = points[(i - 1 + n) % n]!
    const b = points[(i + 1) % n]!
    const d1 = norm(p[0] - a[0], p[1] - a[1])
    const d2 = norm(b[0] - p[0], b[1] - p[1])
    const cross = d1[0] * d2[1] - d1[1] * d2[0]
    // a straight run, or a corner that falls in a dash's gap
    if (Math.abs(cross) < 1e-6 || offDash(lengths[i]!) > 0) continue
    const side = cross > 0 ? 1 : -1
    const n1: Point = [d1[1] * side, -d1[0] * side]
    const n2: Point = [d2[1] * side, -d2[0] * side]
    const around = join === 'miter' ? reach * MITER_LIMIT : reach
    const [x0, y0, x1, y1] = boxOf([p], around + 1, width, height) as Box
    if (join === 'round') {
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++)
          put(y * width + x, reach - Math.hypot(x + 0.5 - p[0], y + 0.5 - p[1]) + 0.5)
      continue
    }
    const e1: Point = [p[0] + n1[0] * reach, p[1] + n1[1] * reach]
    const e2: Point = [p[0] + n2[0] * reach, p[1] + n2[1] * reach]
    const dot = n1[0] * n2[0] + n1[1] * n2[1]
    const k = reach / (1 + dot)
    const tip: Point = [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k]
    const mitred =
      join === 'miter' && Math.hypot(tip[0] - p[0], tip[1] - p[1]) <= reach * MITER_LIMIT
    const polygon = mitred ? [p, e1, tip, e2] : [p, e1, e2]
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) put(y * width + x, inConvex(polygon, x + 0.5, y + 0.5) + 0.5)
  }
}

const norm = (x: number, y: number): Point => {
  const l = Math.hypot(x, y) || 1
  return [x / l, y / l]
}

/** how far (x, y) lies inside a convex polygon: the least signed distance to its edges */
function inConvex(polygon: Point[], x: number, y: number): number {
  let area = 0
  for (let i = 0; i < polygon.length; i++) {
    const [ax, ay] = polygon[i]!
    const [bx, by] = polygon[(i + 1) % polygon.length]!
    area += ax * by - bx * ay
  }
  const sign = area >= 0 ? 1 : -1
  let least = Infinity
  for (let i = 0; i < polygon.length; i++) {
    const [ax, ay] = polygon[i]!
    const [bx, by] = polygon[(i + 1) % polygon.length]!
    const l = Math.hypot(bx - ax, by - ay) || 1
    least = Math.min(least, (sign * ((bx - ax) * (y - ay) - (by - ay) * (x - ax))) / l)
  }
  return least
}

/** the union (largest coverage) of masks */
function union(masks: Uint8Array[], size: number): Uint8Array {
  const out = new Uint8Array(size)
  for (const m of masks) for (let q = 0; q < size; q++) if (m[q]! > out[q]!) out[q] = m[q]!
  return out
}

/** the shape drawn on a transparent picture of `width` × `height`: the fill, then the stroke over it */
export function drawShape(src: ShapeSource, width: number, height: number): Pixels {
  const out = blank(width, height)
  const lines = outlines(src.geometry).filter((o) => o.points.length >= 2)
  const size = width * height
  if (src.fill)
    fillSelected(
      out,
      union(
        lines.filter((o) => o.points.length >= 3).map((o) => lassoMask(width, height, o.points)),
        size,
      ),
      hexRgb(src.fill),
    )
  if (src.stroke && src.stroke.width > 0) {
    const { width: w, align = 'inside', cap = 'round', join = 'round', dash } = src.stroke
    const reach = (o: Outline) => (o.closed && align !== 'center' ? w : w / 2)
    const dashed = dash?.length && dash.some((v) => v > 0) ? dash.map((v) => v * w) : null
    const look = cap !== 'round' || join !== 'round' || dashed ? { cap, join, dash: dashed } : null
    fillSelected(
      out,
      union(
        lines.map((o) => band(width, height, o, reach(o), align, look)),
        size,
      ),
      hexRgb(src.stroke.color),
    )
  }
  return out
}

/** the circle's handle length for a quarter arc, as a share of the radius */
const KAPPA = 0.5522847498

const corner = (x: number, y: number): Anchor => ({ x, y, in: null, out: null, smooth: false })

/** the geometry as Bézier subpaths (a rectangle's corners, an ellipse's four arcs…) */
export function shapePaths(g: ShapeGeometry): PenPath[] {
  if (g.kind === 'path') return g.paths
  if (g.kind === 'rect') {
    const [x0, y0, x1, y1] = g.box
    return [
      { anchors: [corner(x0, y0), corner(x1, y0), corner(x1, y1), corner(x0, y1)], closed: true },
    ]
  }
  if (g.kind === 'ellipse') {
    const [x0, y0, x1, y1] = g.box
    const [cx, cy, rx, ry] = [(x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2]
    const [kx, ky] = [rx * KAPPA, ry * KAPPA]
    const smooth = (x: number, y: number, inn: Point, out: Point): Anchor => ({
      x,
      y,
      in: inn,
      out,
      smooth: true,
    })
    return [
      {
        anchors: [
          smooth(cx, y0, [cx - kx, y0], [cx + kx, y0]),
          smooth(x1, cy, [x1, cy - ky], [x1, cy + ky]),
          smooth(cx, y1, [cx + kx, y1], [cx - kx, y1]),
          smooth(x0, cy, [x0, cy + ky], [x0, cy - ky]),
        ],
        closed: true,
      },
    ]
  }
  if (g.kind === 'rounded') {
    const [x0, y0, x1, y1] = g.box
    const r = Math.min(Math.max(0, g.radius), (x1 - x0) / 2, (y1 - y0) / 2)
    if (!r) return shapePaths({ kind: 'rect', box: g.box })
    const k = r * KAPPA
    const a = (x: number, y: number, inn: Point | null, out: Point | null): Anchor => ({
      x,
      y,
      in: inn,
      out,
      smooth: false,
    })
    return [
      {
        anchors: [
          a(x0 + r, y0, [x0 + r - k, y0], null),
          a(x1 - r, y0, null, [x1 - r + k, y0]),
          a(x1, y0 + r, [x1, y0 + r - k], null),
          a(x1, y1 - r, null, [x1, y1 - r + k]),
          a(x1 - r, y1, [x1 - r + k, y1], null),
          a(x0 + r, y1, null, [x0 + r - k, y1]),
          a(x0, y1 - r, [x0, y1 - r + k], null),
          a(x0, y0 + r, null, [x0, y0 + r - k]),
        ],
        closed: true,
      },
    ]
  }
  // polygon, star, line and arrow: their outline's corners
  return outlines(g).map((o) => ({ anchors: o.points.map(([x, y]) => corner(x, y)), closed: true }))
}

/** whether every subpath is closed (a stroke inside the edge) */
export const closedShape = (g: ShapeGeometry): boolean =>
  g.kind !== 'path' || g.paths.every((p) => p.closed)

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6

/**
 * The geometry mapped from `box` onto `quad` (the Move tool's drag and the free transform): a
 * pure scale and move keeps a rectangle, rounded rectangle or ellipse (an unflipped one a
 * polygon or star, a uniform one a line or arrow, its width scaled); anything else becomes a
 * path whose anchors and handles go through the homography. The stroke's width stays.
 */
export function mapShape(src: ShapeSource, box: Box, quad: Quad): ShapeSource {
  const m = homography(box, quad)
  const f = ([x, y]: Point): Point => apply(m, x, y)
  const g = src.geometry
  const [[ax, ay], [bx, by], [cx, cy], [dx, dy]] = quad
  const axis = near(ay, by) && near(bx, cx) && near(cy, dy) && near(dx, ax)
  const kx = (bx - ax) / (box[2] - box[0])
  const ky = (dy - ay) / (box[3] - box[1])
  const mapped = (geometry: ShapeGeometry): ShapeSource => ({ ...src, geometry })
  if (axis && g.kind !== 'path') {
    if (g.kind === 'line' || g.kind === 'arrow') {
      if (near(Math.abs(kx), Math.abs(ky)))
        return mapped({ ...g, from: f(g.from), to: f(g.to), width: g.width * Math.abs(kx) })
    } else if ((g.kind !== 'polygon' && g.kind !== 'star') || (kx > 0 && ky > 0))
      return mapped({ ...g, box: spanOf(f([g.box[0], g.box[1]]), f([g.box[2], g.box[3]])) })
  }
  const point = (p: Point | null) => (p ? f(p) : null)
  return mapped({
    kind: 'path',
    paths: shapePaths(g).map((p) => ({
      closed: p.closed,
      anchors: p.anchors.map((a) => {
        const [x, y] = f([a.x, a.y])
        return { x, y, in: point(a.in), out: point(a.out), smooth: a.smooth }
      }),
    })),
  })
}
