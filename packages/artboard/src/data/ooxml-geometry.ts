// SPDX-License-Identifier: Apache-2.0
/**
 * DrawingML preset geometry (ECMA-376 Part 1, 20.1.9; docs/spec/parity/slides-replacement.md,
 * rows 83 and 185): evaluates a preset's guide formulas, paths and handles at a box size, as
 * PowerPoint draws its preset shapes and WordArt warps. The definitions are generated data
 * (ooxml-shapes.ts, ooxml-warps.ts, by tools/ooxml-presets.mjs).
 */

export type PresetShade = 'darken' | 'darkenLess' | 'lighten' | 'lightenLess'

export interface PresetPath {
  /** commands and their guide or number operands: `M x y`, `L x y`, `A wR hR stAng swAng`,
   * `Q x1 y1 x y`, `C x1 y1 x2 y2 x y`, `Z` */
  d: string
  /** the path's own coordinate space, scaled to the box */
  w?: number
  h?: number
  /** `none`: outline only; a shade: the fill, darker or lighter */
  fill?: 'none' | PresetShade
  /** false: filled, never outlined */
  stroke?: false
}

export interface PresetDef {
  /** adjustments and their defaults */
  av?: Record<string, number>
  /** guide formulas, `name=formula;…` in order */
  gd?: string
  /** the text rectangle, `left top right bottom`, where it is not the whole box */
  rect?: string
  /** handles: `xy refX minX maxX refY minY maxY x y` or `polar refR minR maxR refAng minAng maxAng x y`
   * (`-` for none) */
  ah?: string[]
  path: PresetPath[]
}

/** what a preset draws, in the 0 0 100 100 view box */
export interface PresetDrawing {
  /** the filled outline */
  d: string
  /** the stroked outline, where it differs from the filled one (open lines, inner edges) */
  line?: string
  /** parts drawn darker or lighter than the fill (a cube's sides, a scroll's curls) */
  shades?: Array<{ d: string; shade: PresetShade }>
}

/** 1/60000 degree → radians */
const ANGLE = Math.PI / 10800000
const FULL = 2 * Math.PI

type Guides = Map<string, number>

function builtins(w: number, h: number): Guides {
  const ss = Math.min(w, h)
  const g: Guides = new Map([
    ['l', 0],
    ['t', 0],
    ['r', w],
    ['b', h],
    ['w', w],
    ['h', h],
    ['hc', w / 2],
    ['vc', h / 2],
    ['ss', ss],
    ['ls', Math.max(w, h)],
    ['cd2', 10800000],
    ['cd4', 5400000],
    ['cd8', 2700000],
    ['3cd4', 16200000],
    ['3cd8', 8100000],
    ['5cd8', 13500000],
    ['7cd8', 18900000],
  ])
  for (const n of [2, 3, 4, 5, 6, 8, 10, 12, 16, 32]) {
    g.set(`wd${n}`, w / n)
    g.set(`hd${n}`, h / n)
    g.set(`ssd${n}`, ss / n)
  }
  return g
}

const value = (g: Guides, token: string | undefined): number => {
  if (token === undefined) return 0
  const v = g.get(token)
  if (v !== undefined) return v
  const n = Number(token)
  return Number.isFinite(n) ? n : 0
}

/** one guide formula (ECMA-376 Part 1, 20.1.9.11) */
function formula(f: string, g: Guides): number {
  const [op, ...args] = f.split(' ')
  const x = value(g, args[0])
  const y = value(g, args[1])
  const z = value(g, args[2])
  switch (op) {
    case '*/':
      return z ? (x * y) / z : 0
    case '+-':
      return x + y - z
    case '+/':
      return z ? (x + y) / z : 0
    case '?:':
      return x > 0 ? y : z
    case 'abs':
      return Math.abs(x)
    case 'at2':
      return Math.atan2(y, x) / ANGLE
    case 'cat2':
      return x * Math.cos(Math.atan2(z, y))
    case 'cos':
      return x * Math.cos(y * ANGLE)
    case 'max':
      return Math.max(x, y)
    case 'min':
      return Math.min(x, y)
    case 'mod':
      return Math.sqrt(x * x + y * y + z * z)
    case 'pin':
      return y < x ? x : y > z ? z : y
    case 'sat2':
      return x * Math.sin(Math.atan2(z, y))
    case 'sin':
      return x * Math.sin(y * ANGLE)
    case 'sqrt':
      return Math.sqrt(Math.max(0, x))
    case 'tan':
      return x * Math.tan(y * ANGLE)
    default:
      return x
  }
}

const parsed = new WeakMap<PresetDef, Array<[string, string]>>()

/** every guide's value at a box size, with the shape's adjustments over the defaults */
export function presetGuides(
  def: PresetDef,
  w: number,
  h: number,
  adjust?: Record<string, number>,
): Guides {
  const g = builtins(w, h)
  for (const [name, v] of Object.entries(def.av ?? {})) g.set(name, adjust?.[name] ?? v)
  let list = parsed.get(def)
  if (!list) {
    list = (def.gd ? def.gd.split(';') : []).map((item) => {
      const i = item.indexOf('=')
      return [item.slice(0, i), item.slice(i + 1)]
    })
    parsed.set(def, list)
  }
  for (const [name, f] of list) g.set(name, formula(f, g))
  return g
}

interface Sink {
  M(x: number, y: number): void
  L(x: number, y: number): void
  C(x1: number, y1: number, x2: number, y2: number, x: number, y: number): void
  Z(): void
}

/** a path's commands in box px; arcs and quadratic curves come as cubic curves */
function walk(path: PresetPath, g: Guides, w: number, h: number, sink: Sink): void {
  const sx = path.w ? w / path.w : 1
  const sy = path.h ? h / path.h : 1
  const tokens = path.d.split(' ')
  let i = 0
  let cx = 0
  let cy = 0
  let startX = 0
  let startY = 0
  const X = () => value(g, tokens[i++]) * sx
  const Y = () => value(g, tokens[i++]) * sy
  while (i < tokens.length) {
    const c = tokens[i++]
    if (c === 'M' || c === 'L') {
      cx = X()
      cy = Y()
      if (c === 'M') {
        startX = cx
        startY = cy
        sink.M(cx, cy)
      } else sink.L(cx, cy)
    } else if (c === 'Q') {
      const x1 = X()
      const y1 = Y()
      const x = X()
      const y = Y()
      sink.C(
        cx + ((x1 - cx) * 2) / 3,
        cy + ((y1 - cy) * 2) / 3,
        x + ((x1 - x) * 2) / 3,
        y + ((y1 - y) * 2) / 3,
        x,
        y,
      )
      cx = x
      cy = y
    } else if (c === 'C') {
      const x1 = X()
      const y1 = Y()
      const x2 = X()
      const y2 = Y()
      cx = X()
      cy = Y()
      sink.C(x1, y1, x2, y2, cx, cy)
    } else if (c === 'A') {
      const rx = X()
      const ry = Y()
      const st = value(g, tokens[i++]) * ANGLE
      const sw = value(g, tokens[i++]) * ANGLE
      ;[cx, cy] = arc(sink, cx, cy, rx, ry, st, sw)
    } else if (c === 'Z') {
      sink.Z()
      cx = startX
      cy = startY
    }
  }
}

/**
 * `arcTo`: the angles are true angles on the ellipse (the presets place the arcs' ends with
 * `cat2`/`sat2`), turned into the ellipse's parameter, then drawn as quarter-turn cubics.
 */
function arc(
  sink: Sink,
  x0: number,
  y0: number,
  rx: number,
  ry: number,
  st: number,
  sw: number,
): [number, number] {
  if (!sw || (!rx && !ry)) return [x0, y0]
  const param = (a: number) => Math.atan2(rx * Math.sin(a), ry * Math.cos(a))
  const t1 = param(st)
  let dt = param(st + sw) - t1
  if (sw > 0) while (dt < 0) dt += FULL
  if (sw < 0) while (dt > 0) dt -= FULL
  while (Math.abs(sw) - Math.abs(dt) > Math.PI) dt += Math.sign(sw) * FULL
  const ox = x0 - rx * Math.cos(t1)
  const oy = y0 - ry * Math.sin(t1)
  const segments = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9))
  const step = dt / segments
  const k = (4 / 3) * Math.tan(step / 4)
  let a = t1
  for (let s = 0; s < segments; s++) {
    const b = a + step
    const ax = ox + rx * Math.cos(a)
    const ay = oy + ry * Math.sin(a)
    const bx = ox + rx * Math.cos(b)
    const by = oy + ry * Math.sin(b)
    sink.C(
      ax - k * rx * Math.sin(a),
      ay + k * ry * Math.cos(a),
      bx + k * rx * Math.sin(b),
      by - k * ry * Math.cos(b),
      bx,
      by,
    )
    a = b
  }
  return [ox + rx * Math.cos(a), oy + ry * Math.sin(a)]
}

const r2 = (v: number) => Math.round(v * 100) / 100 || 0

/** a path as SVG path data in the 0 0 100 100 view box */
function svgPath(path: PresetPath, g: Guides, w: number, h: number): string {
  const out: string[] = []
  const X = (x: number) => r2((x / w) * 100)
  const Y = (y: number) => r2((y / h) * 100)
  walk(path, g, w, h, {
    M: (x, y) => out.push(`M${X(x)} ${Y(y)}`),
    L: (x, y) => out.push(`L${X(x)} ${Y(y)}`),
    C: (x1, y1, x2, y2, x, y) => out.push(`C${X(x1)} ${Y(y1)} ${X(x2)} ${Y(y2)} ${X(x)} ${Y(y)}`),
    Z: () => out.push('Z'),
  })
  return out.join('')
}

/** What a preset draws at a box size (px), in the 0 0 100 100 view box. */
export function presetDrawing(
  def: PresetDef,
  w: number,
  h: number,
  adjust?: Record<string, number>,
): PresetDrawing {
  w = Math.max(1, w)
  h = Math.max(1, h)
  const g = presetGuides(def, w, h, adjust)
  const fills: string[] = []
  const lines: string[] = []
  const shades: NonNullable<PresetDrawing['shades']> = []
  let separate = false
  for (const path of def.path) {
    const d = svgPath(path, g, w, h)
    if (path.fill !== 'none') fills.push(d)
    if (path.stroke !== false) lines.push(d)
    if (path.fill && path.fill !== 'none') shades.push({ d, shade: path.fill })
    if (path.fill === 'none' || path.stroke === false) separate = true
  }
  return {
    d: fills.join(''),
    ...(separate ? { line: lines.join('') } : {}),
    ...(shades.length ? { shades } : {}),
  }
}

/** Each path as a polyline in box px, its curves flattened (text warps follow these). */
export function presetPolylines(
  def: PresetDef,
  w: number,
  h: number,
  adjust?: Record<string, number>,
): Array<Array<[number, number]>> {
  const g = presetGuides(def, w, h, adjust)
  return def.path.map((path) => {
    const pts: Array<[number, number]> = []
    let x0 = 0
    let y0 = 0
    walk(path, g, w, h, {
      M: (x, y) => {
        pts.push([x, y])
        x0 = x
        y0 = y
      },
      L: (x, y) => {
        pts.push([x, y])
        x0 = x
        y0 = y
      },
      C: (x1, y1, x2, y2, x, y) => {
        for (let i = 1; i <= 16; i++) {
          const t = i / 16
          const u = 1 - t
          pts.push([
            u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x,
            u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y,
          ])
        }
        x0 = x
        y0 = y
      },
      Z: () => {},
    })
    return pts
  })
}

interface PresetHandle {
  /** the adjustments it sets */
  refs: string[]
  /** where it sits, in box px */
  x: number
  y: number
}

/** A preset's text rectangle in box px; none where it is the whole box or has no room. */
export function presetTextRect(
  def: PresetDef,
  w: number,
  h: number,
  adjust?: Record<string, number>,
): { x: number; y: number; width: number; height: number } | undefined {
  if (!def.rect) return undefined
  const g = presetGuides(def, w, h, adjust)
  const [x, y, r, b] = def.rect.split(' ').map((side) => value(g, side)) as [
    number,
    number,
    number,
    number,
  ]
  return r - x >= 1 && b - y >= 1 ? { x, y, width: r - x, height: b - y } : undefined
}

/** A preset's yellow handles at a box size. */
export function presetHandles(
  def: PresetDef,
  w: number,
  h: number,
  adjust?: Record<string, number>,
): PresetHandle[] {
  if (!def.ah) return []
  const g = presetGuides(def, w, h, adjust)
  return def.ah.map((spec) => {
    const t = spec.split(' ')
    return {
      refs: [t[1]!, t[4]!].filter((r) => r !== '-'),
      x: value(g, t[7]),
      y: value(g, t[8]),
    }
  })
}

/**
 * The adjustments a handle dragged to (x, y) px sets: each of its adjustments in turn takes
 * the value, within its limits, that brings the handle nearest the pointer (an `xy` handle
 * along its own axis, a polar one by distance).
 */
export function presetMove(
  def: PresetDef,
  index: number,
  x: number,
  y: number,
  w: number,
  h: number,
  adjust?: Record<string, number>,
): Record<string, number> {
  const t = def.ah?.[index]?.split(' ')
  if (!t) return {}
  const polar = t[0] === 'polar'
  let a: Record<string, number> = { ...def.av, ...adjust }
  const out: Record<string, number> = {}
  const axes: Array<[string, string, string, 'x' | 'y']> = [
    [t[1]!, t[2]!, t[3]!, 'x'],
    [t[4]!, t[5]!, t[6]!, 'y'],
  ]
  // a polar handle turns first: its radius is only found along the right direction
  if (polar) axes.reverse()
  for (const [ref, min, max, axis] of [...axes, ...axes]) {
    if (ref === '-') continue
    const g0 = presetGuides(def, w, h, a)
    const lo = Math.min(value(g0, min), value(g0, max))
    const hi = Math.max(value(g0, min), value(g0, max))
    const cost = (v: number) => {
      const g = presetGuides(def, w, h, { ...a, [ref]: v })
      const dx = value(g, t[7]) - x
      const dy = value(g, t[8]) - y
      return polar ? Math.hypot(dx, dy) : Math.abs(axis === 'x' ? dx : dy)
    }
    const best = search(lo, hi, cost)
    a = { ...a, [ref]: best }
    out[ref] = Math.round(best)
  }
  return out
}

/** the value in [lo, hi] where `cost` is least: a coarse scan, then a golden-section search */
function search(lo: number, hi: number, cost: (v: number) => number): number {
  const N = 64
  let best = lo
  let bestCost = Infinity
  for (let i = 0; i <= N; i++) {
    const v = lo + ((hi - lo) * i) / N
    const c = cost(v)
    if (c < bestCost) {
      bestCost = c
      best = v
    }
  }
  let a = Math.max(lo, best - (hi - lo) / N)
  let b = Math.min(hi, best + (hi - lo) / N)
  const phi = (Math.sqrt(5) - 1) / 2
  for (let i = 0; i < 40 && b - a > 1; i++) {
    const c = b - phi * (b - a)
    const d = a + phi * (b - a)
    if (cost(c) < cost(d)) b = d
    else a = c
  }
  const mid = (a + b) / 2
  return cost(mid) <= bestCost ? mid : best
}
