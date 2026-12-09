// SPDX-License-Identifier: Apache-2.0
// Square-cornered glyphs, Latin and CJK, drawn anti-aliased at any size with their exact
// corners, and a ring with its exact circles: the measure of how sharp a trace keeps a
// glyph's corners and how true it keeps its curves (TODO, glyph corners).
import type { Rgba, TraceResult } from '../src/types'

type Point = [x: number, y: number]

/** points along a circle from `from` to `to` degrees (y down), both ends included */
const arc = (cx: number, cy: number, r: number, from: number, to: number): Point[] =>
  Array.from({ length: 49 }, (_, i) => {
    const a = ((from + ((to - from) * i) / 48) * Math.PI) / 180
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)]
  })

/**
 * Outlines in a 10-unit em, even-odd. A corner is a vertex that turns more than 45°; the arcs'
 * own points turn a few degrees each. D, P and U join their straight sides to curves, as
 * most letters do, so the tracer cannot make them polygons.
 */
const GLYPHS: Record<string, Point[][]> = {
  D: [
    [[0, 0], ...arc(4, 5, 5, -90, 90), [0, 10]],
    [[2, 2], ...arc(4, 5, 3, -90, 90), [2, 8]],
  ],
  P: [
    [[0, 0], ...arc(4, 3, 3, -90, 90), [2, 6], [2, 10], [0, 10]],
    [[2, 1.6], ...arc(4, 3, 1.4, -90, 90), [2, 4.4]],
  ],
  U: [[[0, 0], [2, 0], ...arc(4, 6, 2, 180, 0), [6, 0], [8, 0], ...arc(4, 6, 4, 0, 180)]],
  L: [
    [
      [0, 0],
      [2, 0],
      [2, 8],
      [7, 8],
      [7, 10],
      [0, 10],
    ],
  ],
  T: [
    [
      [0, 0],
      [8, 0],
      [8, 2],
      [5, 2],
      [5, 10],
      [3, 10],
      [3, 2],
      [0, 2],
    ],
  ],
  E: [
    [
      [0, 0],
      [7, 0],
      [7, 2],
      [2, 2],
      [2, 4],
      [6, 4],
      [6, 6],
      [2, 6],
      [2, 8],
      [7, 8],
      [7, 10],
      [0, 10],
    ],
  ],
  H: [
    [
      [0, 0],
      [2, 0],
      [2, 4],
      [6, 4],
      [6, 0],
      [8, 0],
      [8, 10],
      [6, 10],
      [6, 6],
      [2, 6],
      [2, 10],
      [0, 10],
    ],
  ],
  口: [
    [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ],
    [
      [2, 2],
      [8, 2],
      [8, 8],
      [2, 8],
    ],
  ],
  田: [
    [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ],
    ...[
      [2, 2],
      [5.75, 2],
      [2, 5.75],
      [5.75, 5.75],
    ].map(([x, y]): Point[] => [
      [x!, y!],
      [x! + 2.25, y!],
      [x! + 2.25, y! + 2.25],
      [x!, y! + 2.25],
    ]),
  ],
  工: [
    [
      [0, 0],
      [10, 0],
      [10, 1.5],
      [6, 1.5],
      [6, 8.5],
      [10, 8.5],
      [10, 10],
      [0, 10],
      [0, 8.5],
      [4, 8.5],
      [4, 1.5],
      [0, 1.5],
    ],
  ],
  十: [
    [
      [4, 0],
      [6, 0],
      [6, 4],
      [10, 4],
      [10, 6],
      [6, 6],
      [6, 10],
      [4, 10],
      [4, 6],
      [0, 6],
      [0, 4],
      [4, 4],
    ],
  ],
}

const SAMPLES = 4

/** a corner and the straight sides that meet there: the vertices before and after it */
interface Corner {
  at: Point
  from: Point
  to: Point
}

/** the vertices of a closed outline that turn more than 45° */
function cornersOf(points: Point[]): Corner[] {
  return points.flatMap((p, i) => {
    const a = points[(i + points.length - 1) % points.length]!
    const b = points[(i + 1) % points.length]!
    const turn = Math.abs(
      Math.atan2(
        (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]),
        (p[0] - a[0]) * (b[0] - p[0]) + (p[1] - a[1]) * (b[1] - p[1]),
      ),
    )
    return turn > Math.PI / 4 ? [{ at: p, from: a, to: b }] : []
  })
}

interface GlyphPicture {
  picture: Rgba
  /** the corners in picture pixels */
  corners: Corner[]
  /** the ring's centre and radii in picture pixels, for the ring only */
  ring?: { cx: number; cy: number; radii: [number, number] }
}

const inside = (contours: Point[][], x: number, y: number) => {
  let odd = false
  for (const points of contours)
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [ax, ay] = points[i]!
      const [bx, by] = points[j]!
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd
    }
  return odd
}

type Rgb = [number, number, number]
/** a logo's navy on cream, so the glyphs trace as a flat picture (black on white is line art) */
const INK: [ink: Rgb, paper: Rgb] = [
  [28, 44, 120],
  [250, 244, 228],
]

/** `ink` on `paper`, `SAMPLES`² samples a pixel */
function draw(
  size: number,
  inked: (x: number, y: number) => boolean,
  [ink, paper]: [Rgb, Rgb],
): Rgba {
  const data = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let hits = 0
      for (let sy = 0; sy < SAMPLES; sy++)
        for (let sx = 0; sx < SAMPLES; sx++)
          if (inked(x + (sx + 0.5) / SAMPLES, y + (sy + 0.5) / SAMPLES)) hits++
      const a = hits / SAMPLES ** 2
      const mix = (i: number) => Math.round(paper[i]! + (ink[i]! - paper[i]!) * a)
      data.set([mix(0), mix(1), mix(2), 255], (y * size + x) * 4)
    }
  return { width: size, height: size, data }
}

/** the glyph `name` with an em of `em` pixels, off the pixel grid as rendered text is */
export function glyph(name: string, em: number): GlyphPicture {
  const margin = Math.round(em * 0.4) + 0.37
  const size = Math.ceil(em + 2 * margin)
  const contours = GLYPHS[name]!.map((points) =>
    points.map(([x, y]): Point => [margin + (x * em) / 10, margin + (y * em) / 10]),
  )
  return {
    picture: draw(size, (x, y) => inside(contours, x, y), INK),
    corners: contours.flatMap(cornersOf),
  }
}

/** an O: a ring between two circles, for the curves a corner pass must leave alone */
export function ring(em: number): GlyphPicture {
  const margin = Math.round(em * 0.4) + 0.37
  const size = Math.ceil(em + 2 * margin)
  const c = margin + em / 2
  const radii: [number, number] = [em * 0.3, em / 2]
  return {
    picture: draw(
      size,
      (x, y) => {
        const d = Math.hypot(x - c, y - c)
        return d >= radii[0] && d <= radii[1]
      },
      INK,
    ),
    corners: [],
    ring: { cx: c, cy: c, radii },
  }
}

/** a full stop: a disc `diameter` px across, off the pixel grid, in a 60 px picture */
export function dot(diameter: number): Rgba {
  return draw(60, (x, y) => Math.hypot(x - 35.3, y - 25.3) <= diameter / 2, INK)
}

/** a 30 × 20 px rectangle with corners rounded by `radius` px, in a 60 × 60 px picture */
export function roundedBox(radius: number): Rgba {
  const [x0, y0, x1, y1] = [15.3, 20.3, 45.3, 40.3]
  return draw(
    60,
    (x, y) => {
      const dx = Math.max(x0 + radius - x, 0, x - (x1 - radius))
      const dy = Math.max(y0 + radius - y, 0, y - (y1 - radius))
      return x >= x0 && x <= x1 && y >= y0 && y <= y1 && Math.hypot(dx, dy) <= radius
    },
    INK,
  )
}

export const GLYPH_NAMES = Object.keys(GLYPHS)

/** every outline of the trace as points, each curve sampled finely */
function outlinePoints(result: TraceResult): Point[] {
  const points: Point[] = []
  for (const shape of result.shapes)
    for (const sub of shape.subpaths) {
      let at: Point = [0, 0]
      let start: Point = [0, 0]
      for (const c of sub) {
        if (c.type === 'M') at = start = [c.x, c.y]
        else if (c.type === 'Z' || c.type === 'L') {
          const to: Point = c.type === 'Z' ? start : [c.x, c.y]
          for (let i = 1; i <= 16; i++)
            points.push([at[0] + ((to[0] - at[0]) * i) / 16, at[1] + ((to[1] - at[1]) * i) / 16])
          at = to
        } else {
          for (let i = 1; i <= 32; i++) {
            const t = i / 32
            const u = 1 - t
            const p = (a: number, b: number, d: number, e: number) =>
              u ** 3 * a + 3 * u * u * t * b + 3 * u * t * t * d + t ** 3 * e
            points.push([p(at[0], c.x1, c.x2, c.x), p(at[1], c.y1, c.y2, c.y)])
          }
          at = [c.x, c.y]
        }
      }
    }
  return points
}

const nearest = (points: Point[], [x, y]: Point) =>
  Math.min(...points.map(([px, py]) => Math.hypot(px - x, py - y)))

/**
 * Where the traced sides meet: each true side moved to where the trace draws it (the mean
 * offset of the traced points along it, 2 px and more from either end), then crossed. The
 * outline's distance from this point is the rounding alone, apart from any shift of the sides.
 */
function tracedCorner(points: Point[], { at, from, to }: Corner): Point | undefined {
  const offset = (a: Point, b: Point) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1])
    const u: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
    const n: Point = [-u[1], u[0]]
    const near = points
      .map(([x, y]) => {
        const d: Point = [x - a[0], y - a[1]]
        return [d[0] * u[0] + d[1] * u[1], d[0] * n[0] + d[1] * n[1]] as const
      })
      .filter(([t, s]) => t >= 2 && t <= length - 2 && Math.abs(s) < 2)
    if (near.length < 3) return undefined
    const s = near.reduce((sum, [, side]) => sum + side, 0) / near.length
    return { n, c: n[0] * a[0] + n[1] * a[1] + s }
  }
  const first = offset(from, at)
  const second = offset(at, to)
  if (!first || !second) return undefined
  const det = first.n[0] * second.n[1] - first.n[1] * second.n[0]
  return [
    (first.c * second.n[1] - second.c * first.n[1]) / det,
    (first.n[0] * second.c - second.n[0] * first.c) / det,
  ]
}

/**
 * Per corner, in pixels: `gap`, the true corner's distance from the traced outline; `round`,
 * how far the outline passes from where its own sides meet (the rounding of the corner).
 */
export function cornerError(
  result: TraceResult,
  corners: Corner[],
): { gap: number; round: number; maxRound: number } {
  const points = outlinePoints(result)
  const gaps = corners.map((corner) => nearest(points, corner.at))
  const rounds = corners.flatMap((corner) => {
    const meet = tracedCorner(points, corner)
    return meet ? [nearest(points, meet)] : []
  })
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length
  return { gap: mean(gaps), round: mean(rounds), maxRound: Math.max(...rounds) }
}

/** the largest distance from the traced outline to the ring's nearer circle, in pixels */
export function ringError(result: TraceResult, ring: NonNullable<GlyphPicture['ring']>): number {
  const { cx, cy, radii } = ring
  let worst = 0
  const traced = [false, false]
  for (const [x, y] of outlinePoints(result)) {
    const d = Math.hypot(x - cx, y - cy)
    // the picture's own frame is no part of the ring
    if (d > radii[1] + 3) continue
    const off = radii.map((r) => Math.abs(d - r))
    worst = Math.max(worst, Math.min(...off))
    off.forEach((o, i) => (traced[i] ||= o < 1))
  }
  // a ring that lost a circle is no true ring
  return traced.every(Boolean) ? worst : Infinity
}
