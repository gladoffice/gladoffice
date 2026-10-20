// SPDX-License-Identifier: Apache-2.0
/**
 * Drawn lines (docs/spec/editors.md, Drawn and compound lines): a stroke's path in the
 * element's px, its kind, parameters, width and element id → filled pieces in the stroke
 * colour. Pure, no DOM: the canvas, the SVG export and the PowerPoint export all draw
 * from this, so they look the same.
 *
 * The path is flattened, resampled, smoothed (corners rounded about half the width, so
 * the edges never fold) and wanders by `wobble`; then it is cut into dashes or stitches
 * and each run becomes a ribbon (its two edges, round or flat ends) or, for yarn, a row of
 * plies, with holes for specks and streaks. Each piece is one `<path>` (nonzero rule): its
 * rings never cross one another, so PowerPoint draws it the same. Open runs are split into
 * pieces wherever they turn more than 150°, so a piece never overlaps itself.
 *
 * The realistic kinds (LAYERED_STROKE_KINDS) are drawn by drawnReal.ts in layers of
 * shading; the plain ones are one opaque body layer.
 */
import {
  LAYERED_STROKE_KINDS,
  type StrokeCompound,
  type StrokeKind,
  type StrokeParams,
} from '../types'
import { parseColor, formatColor } from './color'
import { layeredGeometry, type DrawnLight } from './drawnReal'
import {
  DRAWN_DEFAULTS,
  DRAWN_TONE_MIX,
  type DrawnGeometry,
  type DrawnLayer,
  type DrawnTone,
} from './drawnKinds'
import { compoundBands } from './outline'
import {
  along,
  hashId,
  makeRun,
  orient,
  pointAt,
  prng,
  resample,
  ribbon,
  signedArea,
  slice,
  smooth,
  flatten,
  type End,
  type Run,
} from './drawnPath'

export interface DrawnStroke {
  /** the element id: the seed */
  id: string
  kind: StrokeKind
  params?: StrokeParams
  /** the stroke width, px */
  width: number
  /** the stroke's path in px */
  d: string
  dash?: 'solid' | 'dashed' | 'dotted' | 'dash-dot'
  compound?: StrokeCompound
  /** the element's rotation (degrees clockwise) and flips: the light stays at the top
   * left of the page (realistic kinds only; the plain kinds ignore them) */
  rotation?: number
  flipH?: boolean
  flipV?: boolean
}

export {
  DRAWN_DEFAULTS,
  DRAWN_FOOTPRINT,
  type DrawnGeometry,
  type DrawnLayer,
  type DrawnTone,
} from './drawnKinds'

const LAYERED = new Set<StrokeKind>(LAYERED_STROKE_KINDS)

/** a realistic kind: drawn in layers, its own pattern (no dash, no compound) */
export function isLayeredKind(kind: StrokeKind | undefined): boolean {
  return !!kind && LAYERED.has(kind)
}

// ───────────────────────────────────────────── cache

const CACHE_SIZE = 2000
const cache = new Map<string, DrawnGeometry>()

export function clearDrawnCache(): void {
  cache.clear()
}

/** The drawn stroke's geometry, cached per element (the last 2000). */
export function drawnGeometry(stroke: DrawnStroke): DrawnGeometry {
  const params = paramsOf(stroke.kind, stroke.params)
  if (LAYERED.has(stroke.kind)) return layered(stroke, params)
  const key = JSON.stringify([
    stroke.id,
    stroke.kind,
    params.wobble,
    params.pressure,
    params.grain,
    params.taper,
    params.segment,
    stroke.width,
    stroke.dash ?? 'solid',
    stroke.compound ?? '',
    stroke.d,
  ])
  const hit = cache.get(key)
  if (hit) {
    cache.delete(key)
    cache.set(key, hit)
    return hit
  }
  const g = generate(stroke, params)
  cache.set(key, g)
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!)
  return g
}

/** a realistic kind's geometry, cached with the light (rotation and flips) */
function layered(stroke: DrawnStroke, params: StrokeParams): DrawnGeometry {
  const rotation = ((Math.round(stroke.rotation ?? 0) % 360) + 360) % 360
  const flipH = !!stroke.flipH
  const flipV = !!stroke.flipV
  const key = JSON.stringify([
    stroke.id,
    stroke.kind,
    params.wobble,
    params.pressure,
    params.grain,
    params.taper,
    params.segment,
    stroke.width,
    stroke.d,
    rotation,
    flipH,
    flipV,
  ])
  const hit = cache.get(key)
  if (hit) {
    cache.delete(key)
    cache.set(key, hit)
    return hit
  }
  const raw = layeredGeometry(stroke.id, stroke.kind, params, stroke.width, stroke.d, {
    ...lightOf(rotation, flipH, flipV),
  })
  const layers = raw.flatMap((l) => {
    const out = finish(l.pieces)
    return out.pieces.length
      ? [{ tone: l.tone, alpha: l.alpha, pieces: out.pieces, paths: out.paths }]
      : []
  })
  const g: DrawnGeometry = {
    layers,
    opacity: 1,
    points: layers.reduce((a, l) => a + countPoints(l.pieces), 0),
  }
  cache.set(key, g)
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!)
  return g
}

/**
 * The light in the element's own space: towards the top left of the page, turned back by
 * the element's rotation and flips (so it does not turn with the element), and the
 * shadow's offset per px of width at pressure 0.5, `(0.3, 0.45)` on the page.
 */
export function lightOf(rotation: number, flipH: boolean, flipV: boolean): DrawnLight {
  const a = (-rotation * Math.PI) / 180
  const [c, s] = [Math.cos(a), Math.sin(a)]
  const turn = (x: number, y: number): [number, number] => [
    (x * c - y * s) * (flipH ? -1 : 1),
    (x * s + y * c) * (flipV ? -1 : 1),
  ]
  const [sx, sy] = turn(0.3, 0.45)
  const l = Math.hypot(sx, sy)
  return { lx: -sx / l, ly: -sy / l, sx, sy }
}

/** a tone's colour mixed from the stroke colour (an unreadable colour stays itself) */
export function drawnToneColor(color: string, tone: DrawnTone): string {
  const mix = DRAWN_TONE_MIX[tone]
  if (!mix) return color
  if (mix[1] >= 1) return mix[0]
  const c = parseColor(color)
  if (!c) return color
  const m = parseColor(mix[0])!
  return formatColor({
    r: c.r + (m.r - c.r) * mix[1],
    g: c.g + (m.g - c.g) * mix[1],
    b: c.b + (m.b - c.b) * mix[1],
    a: c.a,
  })
}

/** The geometry as SVG markup in `color` (safe for `{@html}`: only the colour's own text). */
export function drawnSvg(g: DrawnGeometry, color: string): string {
  const paint = color.replace(/["<>&]/g, '')
  const opacity = g.opacity < 1 ? ` opacity="${g.opacity}"` : ''
  const paths = (l: DrawnLayer) => l.paths.map((d) => `<path d="${d}"/>`).join('')
  const only = g.layers.length === 1 ? g.layers[0]! : null
  // a plain kind: one opaque body layer, as it always was
  if (only && only.tone === 'body' && only.alpha >= 1)
    return `<g fill="${paint}"${opacity}>${paths(only)}</g>`
  const layers = g.layers
    .map(
      (l) =>
        `<g fill="${drawnToneColor(paint, l.tone)}"${l.alpha < 1 ? ` fill-opacity="${l.alpha}"` : ''} data-tone="${l.tone}">${paths(l)}</g>`,
    )
    .join('')
  return `<g${opacity} data-layers="${g.layers.length}">${layers}</g>`
}

function paramsOf(kind: StrokeKind, p?: StrokeParams): StrokeParams {
  const base = DRAWN_DEFAULTS[kind]
  if (!p) return base
  const clamp = (v: number, d: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d)
  return {
    wobble: clamp(p.wobble, base.wobble),
    pressure: clamp(p.pressure, base.pressure),
    grain: clamp(p.grain, base.grain),
    taper: clamp(p.taper, base.taper),
    segment: clamp(p.segment, base.segment),
  }
}

// ───────────────────────────────────────────── generating

const ROUGH = new Set<StrokeKind>(['chalk', 'crayon', 'woodcut'])

/** how far each kind wanders (× wobble) and over how long a wave */
const WANDER: Partial<Record<StrokeKind, [number, number, number, number]>> = {
  // [px per width, px, wave px, wave per width]
  'hand-drawn': [0.45, 2.5, 50, 8],
  yarn: [0.3, 1.5, 60, 8],
  stitch: [0.25, 1, 70, 8],
  chalk: [0.3, 1.5, 45, 6],
  woodcut: [0.3, 1.5, 50, 6],
  brush: [0.35, 2, 60, 8],
  crayon: [0.3, 1.5, 45, 6],
}

function generate(stroke: DrawnStroke, p: StrokeParams): DrawnGeometry {
  const w = stroke.width
  const kind = stroke.kind
  const pieces: number[][][] = []
  if (!(w > 0)) return plain(pieces, kind)
  const seed = hashId(stroke.id)
  const rand = prng(seed)
  const step = ROUGH.has(kind)
    ? Math.min(2.5, Math.max(0.8, w * 0.3))
    : Math.min(4, Math.max(1.5, w * 0.5))
  const [aw, a0, wave0, wave1] = WANDER[kind]!
  const amp = p.wobble * (aw * w + a0)
  const wave = wave0 + wave1 * w
  const polys = flatten(stroke.d)
  polys.forEach((poly, pi) => {
    const r = resample(poly, step)
    smooth(r.x, r.y, poly.closed, Math.round(Math.min(w * 0.7, 8) / step))
    let run = makeRun(r.x, r.y, poly.closed)
    if (run.len < 1e-3) return
    if (kind === 'hand-drawn') run = overshoot(run, w, p, rand)
    // wander
    if (amp > 0) {
      const x = run.x.slice()
      const y = run.y.slice()
      for (let i = 0; i < x.length; i++) {
        const off = amp * along(seed + 7 + pi * 13, run.s[i]!, wave, run)
        x[i] = x[i]! + run.nx[i]! * off
        y[i] = y[i]! + run.ny[i]! * off
      }
      run = makeRun(x, y, run.closed)
    }
    // compound bands, each its own drawn line along the same wandering path
    const bands = keptBands(stroke.compound)
    bands.forEach((band, bi) => {
      let line = run
      if (band.offset !== 0) {
        const x = run.x.map((v, i) => v + run.nx[i]! * band.offset * w)
        const y = run.y.map((v, i) => v + run.ny[i]! * band.offset * w)
        line = makeRun(x, y, run.closed)
      }
      const ctx: Ctx = {
        kind,
        p,
        w: band.width * w,
        seed: (seed + 1009 * (pi * 7 + bi + 1)) >>> 0,
        rand: prng((seed ^ (0x5bd1e995 * (pi * 7 + bi + 1))) >>> 0),
        emit: (piece) => {
          if (piece.length) pieces.push(piece)
        },
      }
      drawLine(line, stroke.dash ?? 'solid', ctx)
    })
  })
  return plain(pieces, kind)
}

/** the bands a compound line keeps: their centre (× width, across) and width (× width) */
function keptBands(compound?: StrokeCompound): { offset: number; width: number }[] {
  const bands = compoundBands(compound)
  if (!bands.length) return [{ offset: 0, width: 1 }]
  // nested centred bands, widest first: what lies between a band and the next is its own
  const out: { offset: number; width: number }[] = []
  for (let i = 0; i < bands.length; i++) {
    if (!bands[i]!.keep) continue
    const outer = bands[i]!.width / 2
    const inner = (bands[i + 1]?.width ?? 0) / 2
    if (inner === 0) out.push({ offset: 0, width: 2 * outer })
    else {
      const mid = (outer + inner) / 2
      out.push({ offset: -mid, width: outer - inner }, { offset: mid, width: outer - inner })
    }
  }
  return out.sort((a, b) => a.offset - b.offset)
}

/** a hand-drawn line runs a little past its ends; a closed one past its start, outside it */
function overshoot(run: Run, w: number, p: StrokeParams, rand: () => number): Run {
  const n = run.x.length
  const reach = p.wobble * (w + 4)
  if (reach <= 0) return run
  if (!run.closed) {
    const ext = (i: number, dir: 1 | -1, len: number, curl: number): [number[], number[]] => {
      // along the end's tangent, curling a little
      const tx = run.ny[i]! * dir
      const ty = -run.nx[i]! * dir
      const xs: number[] = []
      const ys: number[] = []
      const m = Math.max(1, Math.round(len / 2))
      for (let k = 1; k <= m; k++) {
        const t = k / m
        xs.push(run.x[i]! + tx * len * t + run.nx[i]! * curl * t * t)
        ys.push(run.y[i]! + ty * len * t + run.ny[i]! * curl * t * t)
      }
      return [xs, ys]
    }
    const [sx, sy] = ext(0, -1, (0.3 + 0.7 * rand()) * reach, (rand() - 0.5) * reach * 0.6)
    const [ex, ey] = ext(n - 1, 1, (0.3 + 0.7 * rand()) * reach, (rand() - 0.5) * reach * 0.6)
    return makeRun([...sx.reverse(), ...run.x, ...ex], [...sy.reverse(), ...run.y, ...ey], false)
  }
  // a loop: start anywhere, go round once and on past the start, spiralling outwards
  let area = 0
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    area += run.x[i]! * run.y[j]! - run.x[j]! * run.y[i]!
  }
  const out = area > 0 ? -1 : 1
  const step = run.len / n
  const over = Math.min(w * 6 + 30, Math.max(w * 2 + 6, (0.04 + 0.06 * rand()) * run.len))
  const extra = Math.min(n - 1, Math.round(over / step))
  const drift = (0.4 + p.wobble) * (w * 0.6 + 2)
  // start on a straight or gently curved stretch, not at a corner
  const bend = (i: number) => {
    let sum = 0
    for (let k = -2; k <= extra + 2; k++) {
      const a = (((i + k) % n) + n) % n
      const b = (a + 1) % n
      sum += Math.abs(run.nx[a]! * run.ny[b]! - run.ny[a]! * run.nx[b]!)
    }
    return sum
  }
  let start = Math.floor(rand() * n)
  let least = bend(start)
  for (let c = 0; c < 6; c++) {
    const i = Math.floor(rand() * n)
    const b = bend(i)
    if (b < least - 1e-9) [start, least] = [i, b]
  }
  const total = n + extra
  const x: number[] = []
  const y: number[] = []
  for (let k = 0; k <= total; k++) {
    const i = (start + k) % n
    const off = out * drift * (k / total - 0.5)
    x.push(run.x[i]! + run.nx[i]! * off)
    y.push(run.y[i]! + run.ny[i]! * off)
  }
  return makeRun(x, y, false)
}

interface Ctx {
  kind: StrokeKind
  p: StrokeParams
  w: number
  seed: number
  rand: () => number
  emit: (piece: number[][]) => void
}

/** cut the line into dashes, dots or stitches and draw each */
function drawLine(run: Run, dash: NonNullable<DrawnStroke['dash']>, ctx: Ctx): void {
  const { w, kind, p } = ctx
  if (kind === 'stitch' && p.segment > 0 && dash !== 'dotted') return stitches(run, ctx)
  if (dash === 'dotted') {
    const period = 2 * w + 3
    const count = run.closed
      ? Math.max(1, Math.round(run.len / period))
      : Math.max(1, Math.floor(run.len / period) + 1)
    const gap = run.closed ? run.len / count : count > 1 ? run.len / (count - 1) : 0
    const rings: number[][] = []
    for (let k = 0; k < count; k++)
      rings.push(dot(run, k * gap + (count > 1 ? 0 : run.len / 2), ctx))
    return ctx.emit(rings)
  }
  if (dash === 'dashed' || dash === 'dash-dot') {
    const on = 3 * w + 4
    const off = dash === 'dashed' ? 2 * w + 3 : 1.5 * w + 2
    const pattern = dash === 'dashed' ? [on, off] : [on, off, 0, off]
    const period = pattern.reduce((a, b) => a + b, 0)
    // a loop holds a whole number of patterns; a line starts and ends on a dash
    const count = run.closed
      ? Math.max(1, Math.round(run.len / period))
      : Math.max(1, Math.round((run.len + pattern.at(-1)!) / period))
    const scale = run.closed
      ? run.len / (count * period)
      : (run.len + pattern.at(-1)!) / (count * period)
    let at = 0
    const dots: number[][] = []
    for (let k = 0; k < count; k++)
      for (let i = 0; i < pattern.length; i++) {
        const len = pattern[i]! * scale
        if (!run.closed && at >= run.len) break
        if (i % 2 === 0) {
          if (pattern[i] === 0) dots.push(dot(run, at, ctx))
          else stretch(slice(run, at, Math.min(at + len, run.closed ? Infinity : run.len)), ctx)
        }
        at += len
      }
    if (dots.length) ctx.emit(dots)
    return
  }
  stretch(run, ctx)
}

/** a running stitch: stitches of `w × (1 + 11 × segment)`, gaps of two thirds of that */
function stitches(run: Run, ctx: Ctx): void {
  const { w, p, rand } = ctx
  const len = w * (1 + 11 * p.segment)
  const period = len * (5 / 3)
  let count: number
  let first: number
  let pitch = period
  if (run.closed) {
    count = Math.max(2, Math.round(run.len / period))
    pitch = run.len / count
    first = 0
  } else {
    count = Math.max(1, Math.floor((run.len + period - len) / period))
    first = Math.max(0, (run.len - (count * period - (period - len))) / 2)
  }
  const stitchLen = len * (pitch / period)
  const rings: number[][] = []
  for (let k = 0; k < count; k++) {
    const jitter = 1 + (rand() - 0.5) * 0.16 * (0.5 + p.wobble)
    const l = Math.min(stitchLen * jitter, pitch * 0.85)
    const mid = first + k * pitch + stitchLen / 2 + (rand() - 0.5) * 0.1 * stitchLen * p.wobble
    const piece = slice(run, mid - l / 2, run.closed ? mid + l / 2 : Math.min(run.len, mid + l / 2))
    // tilted a little, fuller in the middle
    const tilt = (rand() - 0.5) * w * (0.3 + 1.2 * p.wobble)
    const n = piece.x.length
    const x = piece.x.map((v, i) => v + piece.nx[i]! * tilt * (i / Math.max(1, n - 1) - 0.5))
    const y = piece.y.map((v, i) => v + piece.ny[i]! * tilt * (i / Math.max(1, n - 1) - 0.5))
    const st = makeRun(x, y, false)
    const half = st.s.map((s) => (w / 2) * (0.78 + 0.22 * Math.sin((Math.PI * s) / (st.len || 1))))
    rings.push(...ribbon(st, half, half, 'round', 'round'))
  }
  ctx.emit(rings)
}

/** one dot (dotted lines and dash-dot): round, or a little stitch, in the kind's hand */
function dot(run: Run, at: number, ctx: Ctx): number[] {
  const { w, kind, rand, p } = ctx
  const [cx, cy, nx, ny] = pointAt(run, at)
  const tx = ny
  const ty = -nx
  const r = w / 2
  const m = Math.max(8, Math.min(24, Math.round(r * 3)))
  const rough =
    kind === 'chalk'
      ? 0.12 + 0.2 * p.grain
      : kind === 'crayon'
        ? 0.08 + 0.12 * p.grain
        : kind === 'woodcut'
          ? 0.15
          : kind === 'hand-drawn'
            ? 0.06 + 0.08 * p.wobble
            : 0.04
  const sides = kind === 'woodcut' ? 5 + Math.floor(rand() * 3) : m
  // a stitch dot is a short stitch; a brush dot a dab along the line
  const along = kind === 'stitch' ? 1.5 : kind === 'brush' ? 1.25 : 1
  const turn = rand() * Math.PI * 2
  const ring: number[] = []
  for (let k = 0; k < sides; k++) {
    const a = turn + (k / sides) * Math.PI * 2
    const rr = r * (1 + rough * (rand() * 2 - 1))
    const u = Math.cos(a) * rr * along
    const v = Math.sin(a) * rr
    ring.push(cx + tx * u + nx * v, cy + ty * u + ny * v)
  }
  return ring
}

/** a continuous stretch of line in the kind */
function stretch(run: Run, ctx: Ctx): void {
  if (run.len < 1e-3) return
  const { kind } = ctx
  if (kind === 'yarn') return yarn(run, ctx)
  if (kind === 'stitch') return thread(run, ctx)
  const { hl, hr, holes, breaks, start, end } = profile(run, ctx)
  // breaks cut the line (chalk, crayon); each part keeps its own edges
  const parts: [number, number][] = []
  let from = 0
  for (const [a, b] of breaks) {
    if (a > from) parts.push([from, a])
    from = b
  }
  if (!parts.length && from === 0) {
    emitRibbon(run, hl, hr, holes, start, end, ctx)
    return
  }
  if (from < run.len) parts.push([from, run.len])
  const n = run.x.length
  for (const [a, b] of parts) {
    // the samples inside the part, with the edges they had
    const idx: number[] = []
    for (let i = 0; i < n; i++) if (run.s[i]! >= a && run.s[i]! <= b) idx.push(i)
    if (idx.length < 2) continue
    const part = makeRun(
      idx.map((i) => run.x[i]!),
      idx.map((i) => run.y[i]!),
      false,
    )
    const off = run.s[idx[0]!]!
    emitRibbon(
      part,
      idx.map((i) => hl[i]!),
      idx.map((i) => hr[i]!),
      holes
        .filter((h) => h.from >= a && h.to <= b)
        .map((h) => ({ ...h, from: h.from - off, to: h.to - off })),
      'flat',
      'flat',
      ctx,
    )
  }
}

/** a hole inside the line: from `from` to `to` along it, at `v` across (× half width) */
interface Hole {
  from: number
  to: number
  v: number
  /** its half thickness, × half width */
  half: number
}

/** each kind's two edges along the run, its holes, breaks and ends */
function profile(
  run: Run,
  ctx: Ctx,
): { hl: number[]; hr: number[]; holes: Hole[]; breaks: [number, number][]; start: End; end: End } {
  const { kind, p, w, seed, rand } = ctx
  const n = run.x.length
  const L = run.len
  const half = w / 2
  const hl: number[] = new Array<number>(n)
  const hr: number[] = new Array<number>(n)
  const holes: Hole[] = []
  const breaks: [number, number][] = []
  /** narrowing towards the ends: 1 in the middle, about 0.1 at the tips */
  const taper = (s: number, startScale: number, endScale: number, tip = 0.08) => {
    if (p.taper <= 0 || run.closed) return 1
    const reach = (w * 1.5 + 4) * (0.5 + 4 * p.taper)
    const f = Math.min(
      1,
      s / Math.min(L * 0.4, reach * startScale),
      (L - s) / Math.min(L * 0.45, reach * endScale),
    )
    const m = 1 - (1 - Math.max(0, f)) ** 2
    return tip + (1 - tip) * m
  }
  let start: End = 'round'
  let end: End = 'round'
  if (kind === 'hand-drawn') {
    for (let i = 0; i < n; i++) {
      const h = half * (1 + 0.3 * p.pressure * along(seed + 11, run.s[i]!, 30 + 5 * w, run))
      hl[i] = hr[i] = h
    }
  } else if (kind === 'brush') {
    for (let i = 0; i < n; i++) {
      const s = run.s[i]!
      const body = Math.max(0.15, 1 + 0.6 * p.pressure * along(seed + 11, s, 25 + 6 * w, run))
      const h = half * body * taper(s, 0.55, 1.1, 0.06)
      hl[i] = h * (1 + 0.08 * along(seed + 21, s, 8 + 2 * w, run))
      hr[i] = h * (1 + 0.08 * along(seed + 31, s, 8 + 2 * w, run))
    }
    // dry-brush streaks in the tail
    if (w >= 3 && p.grain > 0 && !run.closed) {
      const count = Math.round(1 + p.grain * 5)
      for (let k = 0; k < count; k++) {
        const from = L * (0.5 + 0.3 * rand())
        holes.push({
          from,
          to: Math.min(L * 0.985, from + L * (0.15 + 0.3 * rand())),
          v: (rand() * 2 - 1) * 0.6,
          half: 0.05 + 0.12 * p.grain * rand() + 0.03,
        })
      }
    }
  } else if (kind === 'chalk') {
    const rough = 0.06 + 0.22 * p.grain
    const fine = Math.max(0.8, w * 0.3)
    for (let i = 0; i < n; i++) {
      const s = run.s[i]!
      const h = half * (1 + 0.25 * p.pressure * along(seed + 11, s, 30 + 5 * w, run))
      // a thin line shows its grain as thinner and thicker spots
      const thin = w < 2.5 ? 1 + 0.4 * p.grain * along(seed + 41, s, 2 + w, run) : 1
      hl[i] = h * thin * (1 + rough * along(seed + 21, s, fine, run))
      hr[i] = h * thin * (1 + rough * along(seed + 31, s, fine, run))
    }
    start = end = 'flat'
    if (p.grain > 0) {
      // the stick skips now and then
      const mean = (w < 2.5 ? w * 40 + 80 : w * 40 + 120) * (1.3 - p.grain)
      for (let at = mean * rand(); at < L; at += mean * (0.4 + 1.2 * rand())) {
        const gap = (0.3 + 0.7 * rand()) * (w * 0.4 + 1)
        if (at > 2 && at + gap < L - 2) breaks.push([at, at + gap])
      }
      // paper showing through, mostly towards the edges
      if (w >= 2.5) {
        const count = Math.min(1500, Math.round((p.grain * L * w) / 10))
        for (let k = 0; k < count; k++) {
          const at = rand() * L
          const len = w * (0.08 + 0.3 * rand()) + 0.3
          const side = rand() < 0.5 ? -1 : 1
          holes.push({
            from: at,
            to: at + len,
            v: side * (0.2 + 0.65 * Math.sqrt(rand())),
            half: 0.06 + 0.12 * rand(),
          })
        }
      }
    }
  } else if (kind === 'crayon') {
    const rough = 0.06 + 0.16 * p.grain
    const fine = Math.max(0.6, w * 0.15)
    for (let i = 0; i < n; i++) {
      const s = run.s[i]!
      const h =
        half *
        (1 + 0.2 * p.pressure * along(seed + 11, s, 30 + 5 * w, run)) *
        taper(s, 0.25, 0.25, 0.5)
      const thin = w < 2.5 ? 1 + 0.35 * p.grain * along(seed + 41, s, 2 + w, run) : 1
      hl[i] = h * thin * (1 + rough * along(seed + 21, s, fine, run))
      hr[i] = h * thin * (1 + rough * along(seed + 31, s, fine, run))
    }
    if (p.grain > 0) {
      if (w >= 2.5) {
        // paper tooth: short streaks along the line
        const count = Math.min(2000, Math.round((p.grain * L * w) / 40))
        for (let k = 0; k < count; k++) {
          const at = rand() * L
          const len = w * (0.3 + 0.9 * rand())
          holes.push({
            from: at,
            to: at + len,
            v: (rand() * 2 - 1) * 0.75,
            half: 0.05 + 0.08 * rand(),
          })
        }
      } else {
        const mean = (w * 40 + 80) * (1.3 - p.grain)
        for (let at = mean * rand(); at < L; at += mean * (0.4 + 1.2 * rand())) {
          const gap = (0.3 + 0.7 * rand()) * (w * 0.5 + 0.6)
          if (at > 2 && at + gap < L - 2) breaks.push([at, at + gap])
        }
      }
    }
  } else {
    // woodcut: straight facets between knots, chips notched in, ends cut to points
    const edge = (salt: number): number[] => {
      const knots: [number, number][] = []
      const r = prng(seed + salt)
      for (let at = 0; ; at += (0.7 + 0.9 * r()) * (w + 2)) {
        const chip = r() < p.grain * 0.3
        const v = chip ? -(0.35 + 0.3 * r()) : (r() * 2 - 1) * (0.08 + 0.2 * p.grain)
        knots.push([Math.min(at, L), v])
        if (at >= L) break
      }
      // a loop's edge meets itself
      if (run.closed) knots[knots.length - 1]![1] = knots[0]![1]
      const out = new Array<number>(n)
      let k = 0
      for (let i = 0; i < n; i++) {
        const s = run.s[i]!
        while (k < knots.length - 2 && knots[k + 1]![0] < s) k++
        const [s0, v0] = knots[k]!
        const [s1, v1] = knots[k + 1] ?? knots[k]!
        out[i] = s1 > s0 ? v0 + ((v1 - v0) * (s - s0)) / (s1 - s0) : v0
      }
      return out
    }
    const left = edge(21)
    const right = edge(31)
    for (let i = 0; i < n; i++) {
      const s = run.s[i]!
      const body = Math.max(0.3, 1 + 0.5 * p.pressure * along(seed + 11, s, 6 * w + 20, run, 1))
      const h = half * body * taper(s, 0.8, 0.8, 0.02)
      hl[i] = Math.max(0.05, h * (1 + left[i]!))
      hr[i] = Math.max(0.05, h * (1 + right[i]!))
    }
    start = end = 'flat'
    // nicks left in a wide cut
    if (w >= 6 && p.grain > 0) {
      const count = Math.round((p.grain * L) / (w * 12))
      for (let k = 0; k < count; k++) {
        const at = rand() * L * 0.8 + L * 0.1
        holes.push({
          from: at,
          to: at + w * (0.5 + 0.7 * rand()),
          v: (rand() * 2 - 1) * 0.4,
          half: 0.15 + 0.12 * rand(),
        })
      }
    }
  }
  return { hl, hr, holes, breaks, start, end }
}

/** a stitch line with segment 0: one continuous thread */
function thread(run: Run, ctx: Ctx): void {
  const half = run.s.map(
    (s) => (ctx.w / 2) * (1 + 0.1 * along(ctx.seed + 11, s, 20 + 3 * ctx.w, run)),
  )
  emitRibbon(run, half, half, [], 'round', 'round', ctx)
}

/** yarn: slanted plies parted by thin diagonal grooves */
function yarn(run: Run, ctx: Ctx): void {
  const { w, p, seed, rand } = ctx
  const L = run.len
  const half = w / 2
  let pitch = Math.max(1.6, w * (1.5 - 0.9 * p.grain))
  const slant = w * 0.8
  const gap = Math.max(0.35, w * 0.13)
  let count: number
  let first: number
  if (run.closed) {
    count = Math.max(3, Math.round(L / pitch))
    pitch = L / count
    first = 0
  } else {
    count = Math.ceil((L + slant) / pitch) + 1
    first = -slant - rand() * pitch
  }
  const grooves: number[] = []
  for (let k = 0; k <= count; k++)
    grooves.push(
      first + k * pitch + (k > 0 && k < count ? (rand() - 0.5) * pitch * 0.35 * p.wobble : 0),
    )
  const width = (s: number) => half * (1 + 0.15 * p.pressure * along(seed + 11, s, 30 + 5 * w, run))
  const place = (s: number, v: number): [number, number] => {
    const at = run.closed ? s : Math.min(L, Math.max(0, s))
    const [x, y, nx, ny] = pointAt(run, at)
    const h = width(at)
    return [x + nx * v * h, y + ny * v * h]
  }
  // the groove k at height v (+1 left edge, -1 right edge)
  const groove = (k: number, v: number) =>
    grooves[k]! + (slant * (1 - v)) / 2 + slant * 0.22 * (1 - v * v)
  const rings: number[][] = []
  const steps = Math.max(2, Math.ceil(w / 2))
  for (let k = 0; k < count; k++) {
    if (!run.closed && (groove(k + 1, 1) - gap / 2 <= 0 || groove(k, -1) + gap / 2 >= L)) continue
    const fuzz = 1 + 0.04 * (rand() * 2 - 1) * (0.5 + p.grain)
    const pts: [number, number][] = []
    const edgeSteps = Math.max(1, Math.ceil(pitch / 4))
    // left edge forward
    for (let i = 0; i <= edgeSteps; i++) {
      const s = groove(k, 1) + gap / 2 + ((pitch - gap) * i) / edgeSteps
      pts.push([s, fuzz])
    }
    // down the next groove
    for (let i = 1; i < steps; i++) {
      const v = 1 - (2 * i) / steps
      pts.push([groove(k + 1, v) - gap / 2, v * fuzz])
    }
    // right edge back
    for (let i = 0; i <= edgeSteps; i++) {
      const s = groove(k + 1, -1) - gap / 2 - ((pitch - gap) * i) / edgeSteps
      pts.push([s, -fuzz])
    }
    // up this groove
    for (let i = 1; i < steps; i++) {
      const v = -1 + (2 * i) / steps
      pts.push([groove(k, v) + gap / 2, v * fuzz])
    }
    // clip to the line's ends
    const clipped = run.closed
      ? pts
      : pts.map(([s, v]) => [Math.min(L, Math.max(0, s)), v] as [number, number])
    const ring: number[] = []
    for (const [s, v] of clipped) ring.push(...place(s, v))
    const soft = chaikin(ring)
    if (soft.length >= 6 && Math.abs(signedArea(soft)) > 0.02) rings.push(soft)
  }
  chunkRings(run, rings, (r) => ctx.emit(r))
}

/** one round of corner cutting: soft plies */
function chaikin(ring: number[]): number[] {
  const out: number[] = []
  const n = ring.length / 2
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const [x0, y0, x1, y1] = [ring[2 * i]!, ring[2 * i + 1]!, ring[2 * j]!, ring[2 * j + 1]!]
    out.push(
      0.75 * x0 + 0.25 * x1,
      0.75 * y0 + 0.25 * y1,
      0.25 * x0 + 0.75 * x1,
      0.25 * y0 + 0.75 * y1,
    )
  }
  return out
}

/** yarn plies, grouped so no piece turns more than 150° (they never overlap in a piece) */
function chunkRings(run: Run, rings: number[][], emit: (rings: number[][]) => void): void {
  if (run.closed) return emit(rings)
  const cuts = turnCuts(run)
  if (cuts.length === 0) return emit(rings)
  const groups: number[][][] = cuts.map(() => [])
  groups.push([])
  for (const ring of rings) {
    // the ring's first point, placed by the nearest sample
    let best = 0
    let bd = Infinity
    for (let i = 0; i < run.x.length; i += 2) {
      const dd = (run.x[i]! - ring[0]!) ** 2 + (run.y[i]! - ring[1]!) ** 2
      if (dd < bd) {
        bd = dd
        best = i
      }
    }
    let g = 0
    while (g < cuts.length && cuts[g]! <= best) g++
    groups[g]!.push(ring)
  }
  for (const g of groups) if (g.length) emit(g)
}

/** sample indexes where an open run has turned 150° since the last cut */
function turnCuts(run: Run): number[] {
  const cuts: number[] = []
  let turn = 0
  for (let i = 1; i < run.x.length; i++) {
    const a = Math.atan2(run.ny[i - 1]!, run.nx[i - 1]!)
    const b = Math.atan2(run.ny[i]!, run.nx[i]!)
    let d = b - a
    if (d > Math.PI) d -= 2 * Math.PI
    if (d < -Math.PI) d += 2 * Math.PI
    turn += d
    if (Math.abs(turn) > (150 * Math.PI) / 180) {
      cuts.push(i)
      turn = 0
    }
  }
  return cuts
}

/** a ribbon with its holes, as pieces that never overlap themselves */
function emitRibbon(
  run: Run,
  hl: number[],
  hr: number[],
  holes: Hole[],
  start: End,
  end: End,
  ctx: Ctx,
): void {
  if (run.closed) {
    const rings = ribbon(run, hl, hr, start, end)
    const band =
      Math.abs(signedArea(rings[0]!)) > Math.abs(signedArea(rings[1]!)) ? rings[0]! : rings[1]!
    const sign = Math.sign(signedArea(band))
    for (const h of holes) {
      const ring = holeRing(run, hl, hr, h)
      if (ring) rings.push(orient(ring, -sign))
    }
    ctx.emit(rings)
    return
  }
  const cuts = turnCuts(run)
  const bounds = [0, ...cuts, run.x.length - 1]
  for (let c = 0; c + 1 < bounds.length; c++) {
    // overlap the next piece by a sample, so no seam shows
    const a = bounds[c]!
    const b = Math.min(run.x.length - 1, bounds[c + 1]! + (c + 2 < bounds.length ? 1 : 0))
    if (b - a < 1) continue
    const part: Run = {
      x: run.x.slice(a, b + 1),
      y: run.y.slice(a, b + 1),
      nx: run.nx.slice(a, b + 1),
      ny: run.ny.slice(a, b + 1),
      s: run.s.slice(a, b + 1).map((s) => s - run.s[a]!),
      len: run.s[b]! - run.s[a]!,
      closed: false,
    }
    const rings = ribbon(
      part,
      hl.slice(a, b + 1),
      hr.slice(a, b + 1),
      c === 0 ? start : 'flat',
      c + 2 === bounds.length ? end : 'flat',
    )
    const sign = Math.sign(signedArea(rings[0]!))
    const from = run.s[a]!
    const to = run.s[b]!
    for (const h of holes) {
      if (h.from < from || h.to > to) continue
      const ring = holeRing(run, hl, hr, h)
      if (ring) rings.push(orient(ring, -sign))
    }
    ctx.emit(rings)
  }
}

/** a hole: a thin lens following the line, inside its edges */
function holeRing(run: Run, hl: number[], hr: number[], h: Hole): number[] | null {
  const len = h.to - h.from
  if (len <= 0 || (!run.closed && (h.from < 0 || h.to > run.len))) return null
  const m = Math.max(3, Math.min(24, Math.ceil(len / 1.5)))
  const top: number[] = []
  const bottom: number[] = []
  const halfAt = (at: number): [number, number] => {
    // the edges' half widths at `at` (nearest sample)
    let lo = 0
    let hi = run.s.length - 1
    const t = run.closed ? ((at % run.len) + run.len) % run.len : at
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (run.s[mid]! <= t) lo = mid
      else hi = mid - 1
    }
    return [hl[lo]!, hr[lo]!]
  }
  for (let i = 0; i <= m; i++) {
    const at = h.from + (len * i) / m
    const [x, y, nx, ny] = pointAt(run, at)
    const [l, r] = halfAt(at)
    const scale = (l + r) / 2
    const lens = Math.sin((Math.PI * i) / m)
    const c = h.v * scale
    const t = h.half * scale * lens
    // keep inside the edges
    const upper = Math.min(c + t, l * 0.85)
    const lower = Math.max(c - t, -r * 0.85)
    if (upper - lower < 0.05 && i > 0 && i < m) return null
    top.push(x + nx * upper, y + ny * upper)
    bottom.push(x + nx * lower, y + ny * lower)
  }
  const ring = [...top]
  for (let i = bottom.length - 2; i > 0; i -= 2) ring.push(bottom[i]!, bottom[i + 1]!)
  return ring
}

// ───────────────────────────────────────────── output

function finish(raw: number[][][]): { pieces: number[][][]; paths: string[]; points: number } {
  const pieces: number[][][] = []
  let points = 0
  for (const piece of raw) {
    const rings: number[][] = []
    for (const ring of piece) {
      const out = new Array<number>(ring.length)
      let n = 0
      for (let i = 0; i < ring.length; i += 2) {
        const x = Math.round(ring[i]! * 100) / 100
        const y = Math.round(ring[i + 1]! * 100) / 100
        if (n && out[n - 2] === x && out[n - 1] === y) continue
        out[n++] = x
        out[n++] = y
      }
      out.length = n
      if (out.length >= 6) {
        rings.push(out)
        points += out.length / 2
      }
    }
    if (rings.length) pieces.push(rings)
  }
  return { pieces, paths: pieces.map(piecePath), points }
}

/** the plain kinds' geometry: one opaque body layer */
function plain(raw: number[][][], kind: StrokeKind): DrawnGeometry {
  const { pieces, paths, points } = finish(raw)
  return {
    layers: [{ tone: 'body', alpha: 1, pieces, paths }],
    opacity: kind === 'crayon' ? 0.85 : 1,
    points,
  }
}

function countPoints(pieces: number[][][]): number {
  return pieces.reduce((a, p) => a + p.reduce((b, r) => b + r.length / 2, 0), 0)
}

function piecePath(piece: number[][]): string {
  let d = ''
  for (const ring of piece) {
    d += `M${num(ring[0]!)} ${num(ring[1]!)}`
    for (let i = 2; i < ring.length; i += 2) d += `L${num(ring[i]!)} ${num(ring[i + 1]!)}`
    d += 'Z'
  }
  return d
}

/**
 * A number rounded to 0.01 as `String` writes it, from its whole hundredths (integers
 * format much faster than fractions)
 */
function num(v: number): string {
  const c = Math.round(v * 100)
  if (!Number.isSafeInteger(c)) return String(v)
  const a = c < 0 ? -c : c
  const whole = Math.floor(a / 100)
  const frac = a - whole * 100
  const sign = c < 0 ? '-' : ''
  if (frac === 0) return c === 0 ? '0' : `${sign}${whole}`
  return frac % 10 === 0
    ? `${sign}${whole}.${frac / 10}`
    : `${sign}${whole}.${frac < 10 ? '0' : ''}${frac}`
}

/** the layers dropped first, in order, when a drawing is over its point budget */
const DROP: ((l: DrawnLayer) => boolean)[] = [
  (l) => l.tone === 'highlight',
  (l) => l.tone === 'shade' && l.alpha < 1,
  (l) => l.tone === 'hole',
  (l) => l.tone === 'shadow',
]

/**
 * The geometry with at most `max` points (the PowerPoint export's budget): first whole
 * layers go, in order (highlights, translucent shade, holes, shadows; never the body,
 * tint or opaque shade); then each ring is simplified (Ramer–Douglas–Peucker) with a
 * tolerance doubled from 0.25 px until it fits.
 */
export function simplifyDrawn(g: DrawnGeometry, max: number): DrawnGeometry {
  if (g.points <= max) return g
  let layers = g.layers
  for (const drop of DROP) {
    if (!layers.some(drop)) continue
    layers = layers.filter((l) => !drop(l))
    const points = layers.reduce((a, l) => a + countPoints(l.pieces), 0)
    if (points <= max) return { layers, opacity: g.opacity, points }
  }
  for (let tol = 0.25; ; tol *= 2) {
    const out = layers.map((l) => {
      const pieces = l.pieces
        .map((piece) => piece.map((ring) => simplifyRing(ring, tol)).filter((r) => r.length >= 6))
        .filter((piece) => piece.length)
      return { tone: l.tone, alpha: l.alpha, pieces, paths: pieces.map(piecePath) }
    })
    const n = out.reduce((a, l) => a + countPoints(l.pieces), 0)
    if (n <= max || tol > 64) return { layers: out, opacity: g.opacity, points: n }
  }
}

function simplifyRing(ring: number[], tol: number): number[] {
  const n = ring.length / 2
  if (n <= 4) return ring
  // split at the point farthest from the first, simplify both halves
  let far = 0
  let fd = -1
  for (let i = 1; i < n; i++) {
    const d = (ring[2 * i]! - ring[0]!) ** 2 + (ring[2 * i + 1]! - ring[1]!) ** 2
    if (d > fd) {
      fd = d
      far = i
    }
  }
  const keep = new Uint8Array(n + 1)
  keep[0] = keep[far] = keep[n] = 1
  const at = (i: number) => (i % n) * 2
  const rdp = (a: number, b: number) => {
    const [ax, ay, bx, by] = [ring[at(a)]!, ring[at(a) + 1]!, ring[at(b)]!, ring[at(b) + 1]!]
    const len = Math.hypot(bx - ax, by - ay) || 1
    let best = -1
    let bd = tol
    for (let i = a + 1; i < b; i++) {
      const d =
        Math.abs((bx - ax) * (ay - ring[at(i) + 1]!) - (ax - ring[at(i)]!) * (by - ay)) / len
      if (d > bd) {
        bd = d
        best = i
      }
    }
    if (best >= 0) {
      keep[best] = 1
      rdp(a, best)
      rdp(best, b)
    }
  }
  rdp(0, far)
  rdp(far, n)
  const out: number[] = []
  for (let i = 0; i < n; i++) if (keep[i]) out.push(ring[2 * i]!, ring[2 * i + 1]!)
  return out
}
