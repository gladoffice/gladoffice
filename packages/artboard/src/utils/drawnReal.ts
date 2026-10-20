// SPDX-License-Identifier: Apache-2.0
/**
 * The realistic drawn kinds (docs/spec/editors.md, Drawn and compound lines): thread,
 * cord and hardware lying on the page, as layers of filled pieces in tones of the stroke
 * colour, painted in order. Pure, no DOM; drawn.ts caches and rounds the result.
 *
 * Each kind lays its repeats (stitches, plies, beads, links, teeth) along the smoothed
 * path, in the path's frame (u along it, v across, +v to the left of its direction) or
 * as straight chords between two points of it. The light comes from `DrawnLight`, already
 * turned into the element's space. A translucent layer's pieces never overlap (each is
 * filled on its own in PowerPoint): shapes are built not to touch, a continuous line's
 * shadow is one silhouette, and `disjoint` drops whatever still would.
 */
import type { StrokeKind, StrokeParams } from '../types'
import type { DrawnTone } from './drawnKinds'
import {
  along,
  flatten,
  hashId,
  makeRun,
  pointAt,
  prng,
  resample,
  ribbon,
  signedArea,
  smooth,
  type Run,
} from './drawnPath'

/** the light in the element's space */
export interface DrawnLight {
  /** unit vector towards the light */
  lx: number
  ly: number
  /** the shadow's offset per px of width at pressure 0.5 */
  sx: number
  sy: number
}

export interface RawLayer {
  tone: DrawnTone
  alpha: number
  pieces: number[][][]
}

type Ring = number[]
type Group = Ring[]

// ───────────────────────────────────────────── layers

interface Layer {
  tone: DrawnTone
  alpha: number
  /** drawn at this width (level of detail) */
  on: boolean
  /** opaque groups that never overlap go into one piece */
  merge: boolean
  groups: Group[]
  /** groups built apart from one another (bands at different heights): never checked against each other */
  apart: Set<Group>
}

interface Ctx {
  w: number
  p: StrokeParams
  seed: number
  rand: () => number
  light: DrawnLight
  /** the shadow's offset in px */
  ox: number
  oy: number
  /** the shadow's alpha */
  sa: number
  /** 0: opaque layers only, 1: and the shadow, 2: everything */
  level: number
  layers: Layer[]
}

/** a new layer, painted after the ones before it; `detail` for opaque extras (hairs) */
function layer(
  ctx: Ctx,
  tone: DrawnTone,
  alpha: number,
  opts: { merge?: boolean; detail?: boolean } = {},
): Layer {
  const opaque = alpha >= 1 && tone !== 'shadow' && tone !== 'hole' && tone !== 'highlight'
  const on = opts.detail
    ? ctx.level >= 2
    : opaque
      ? true
      : tone === 'shadow'
        ? ctx.level >= 1
        : ctx.level >= 2
  const l: Layer = {
    tone,
    alpha: Math.round(alpha * 100) / 100,
    on,
    merge: !!opts.merge,
    groups: [],
    apart: new Set(),
  }
  ctx.layers.push(l)
  return l
}

function add(l: Layer, ...rings: Ring[]): void {
  if (!l.on) return
  const kept = rings.filter((r) => r.length >= 6)
  if (kept.length) l.groups.push(kept)
}

/** a band at its own height along the run: apart from the layer's other bands */
function addBand(l: Layer, rings: Ring[]): void {
  if (!l.on) return
  add(l, ...rings)
  const g = l.groups.at(-1)
  if (g) l.apart.add(g)
}

/** a ring moved by the shadow's offset (× `k`) */
function shifted(ctx: Ctx, ring: Ring, k = 1): Ring {
  const out = new Array<number>(ring.length)
  for (let i = 0; i < ring.length; i += 2) {
    out[i] = ring[i]! + ctx.ox * k
    out[i + 1] = ring[i + 1]! + ctx.oy * k
  }
  return out
}

// ───────────────────────────────────────────── frames

/** maps (u along, v across) to the element's px */
type Frame = (u: number, v: number) => [number, number]

interface Chord {
  at: Frame
  len: number
  /** the left normal's facing of the light, -1 (away) to 1 (towards) */
  lit: number
  tx: number
  ty: number
  nx: number
  ny: number
}

function chord(ctx: Ctx, ax: number, ay: number, bx: number, by: number): Chord {
  const len = Math.hypot(bx - ax, by - ay) || 1e-6
  const tx = (bx - ax) / len
  const ty = (by - ay) / len
  const nx = -ty
  const ny = tx
  return {
    at: (u, v) => [ax + tx * u + nx * v, ay + ty * u + ny * v],
    len,
    lit: nx * ctx.light.lx + ny * ctx.light.ly,
    tx,
    ty,
    nx,
    ny,
  }
}

function runFrame(run: Run): Frame {
  return (u, v) => {
    const [x, y, nx, ny] = pointAt(run, u)
    return [x + nx * v, y + ny * v]
  }
}

/** a ring of (u, v) pairs mapped through a frame */
function mapped(F: Frame, uv: number[]): Ring {
  const out = new Array<number>(uv.length)
  for (let i = 0; i < uv.length; i += 2) {
    const [x, y] = F(uv[i]!, uv[i + 1]!)
    out[i] = x
    out[i + 1] = y
  }
  return out
}

/** the chord between two points of the run */
function chordOn(ctx: Ctx, F: Frame, u0: number, v0: number, u1: number, v1: number): Chord {
  const [ax, ay] = F(u0, v0)
  const [bx, by] = F(u1, v1)
  return chord(ctx, ax, ay, bx, by)
}

// ───────────────────────────────────────────── shapes (u, v)

/**
 * A thread from u0 to u1 at height v: round ends that reach u0 and u1, narrowing towards
 * them by `taper` (a thread entering the cloth)
 */
function capsule(u0: number, u1: number, v: number, width: number, taper: number): number[] {
  const he = (width / 2) * (1 - taper)
  let s0 = u0 + he
  let s1 = u1 - he
  if (s1 < s0) s0 = s1 = (u0 + u1) / 2
  const n = Math.min(8, Math.max(2, Math.ceil((s1 - s0) / Math.max(2, width))))
  const h = (t: number) => (width / 2) * (1 - taper * (1 - Math.sqrt(Math.sin(Math.PI * t))))
  const out: number[] = []
  for (let i = 0; i <= n; i++) out.push(s0 + ((s1 - s0) * i) / n, v + h(i / n))
  const m = width > 4 ? 5 : width > 1.2 ? 3 : 2
  for (let k = 1; k < m; k++) {
    const a = (Math.PI * k) / m
    out.push(s1 + he * Math.sin(a), v + he * Math.cos(a))
  }
  for (let i = n; i >= 0; i--) out.push(s0 + ((s1 - s0) * i) / n, v - h(i / n))
  for (let k = 1; k < m; k++) {
    const a = Math.PI + (Math.PI * k) / m
    out.push(s0 + he * Math.sin(a), v + he * Math.cos(a))
  }
  return out
}

function ellipse(cu: number, cv: number, rx: number, ry: number, n: number, turn = 0): number[] {
  const out: number[] = []
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * k) / n
    const x = rx * Math.cos(a)
    const y = ry * Math.sin(a)
    out.push(cu + x * c - y * s, cv + x * s + y * c)
  }
  return out
}

function reversed(ring: Ring): Ring {
  const out: number[] = []
  for (let i = ring.length - 2; i >= 0; i -= 2) out.push(ring[i]!, ring[i + 1]!)
  return out
}

/** a circle in px */
function circle(cx: number, cy: number, r: number): Ring {
  const n = Math.min(24, Math.max(10, Math.round(r * 2.5)))
  return ellipse(cx, cy, r, r, n)
}

/** a band along the run from `u0` to `u1` (a loop: all round), its centre `v(i)` and half width `h(i)` at each sample */
function band(
  run: Run,
  v: (i: number) => number,
  h: (i: number) => number,
  u0 = 0,
  u1 = run.len,
): Ring[] {
  const n = run.x.length
  const left: number[] = []
  const right: number[] = []
  const at = (i: number) => {
    const c = v(i)
    const hw = h(i)
    left.push(run.x[i]! + run.nx[i]! * (c + hw), run.y[i]! + run.ny[i]! * (c + hw))
    right.push(run.x[i]! + run.nx[i]! * (c - hw), run.y[i]! + run.ny[i]! * (c - hw))
  }
  if (run.closed) {
    for (let i = 0; i < n; i++) at(i)
    return [left, reversed(right)]
  }
  // the ends at u0 and u1, with the samples between
  const ends = (u: number) => {
    const [x, y, nx, ny] = pointAt(run, u)
    const i = nearest(run, u)
    const c = v(i)
    const hw = h(i)
    left.push(x + nx * (c + hw), y + ny * (c + hw))
    right.push(x + nx * (c - hw), y + ny * (c - hw))
  }
  ends(u0)
  for (let i = 0; i < n; i++) if (run.s[i]! > u0 + 1e-6 && run.s[i]! < u1 - 1e-6) at(i)
  ends(u1)
  return [[...left, ...reversed(right)]]
}

function nearest(run: Run, u: number): number {
  let lo = 0
  let hi = run.s.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (run.s[mid]! <= u) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** how much the run's left normal at sample i faces the light */
function litAt(ctx: Ctx, run: Run, i: number): number {
  return run.nx[i]! * ctx.light.lx + run.ny[i]! * ctx.light.ly
}

// ───────────────────────────────────────────── threads

interface ThreadLayers {
  body: Layer
  lens?: Layer
  twist?: Layer
  hl?: Layer
}

interface ThreadStyle {
  taper: number
  /** twist marks every `twist` × width (0: none), slanted by `slant` degrees */
  twist?: number
  slant?: number
  /** strands side by side (floss) */
  strands?: number
}

/** a thread along a chord: its body, a darker side away from the light, twist marks and a highlight */
function thread(c: Chord, w: number, st: ThreadStyle, L: ThreadLayers): void {
  const S = st.strands ?? 1
  const sw = S > 1 ? (w / S) * 1.2 : w
  const lit = Math.max(-1, Math.min(1, c.lit * 1.5))
  const e0 = Math.min(c.len * 0.18, sw * 1.2)
  for (let k = 0; k < S; k++) {
    const v = (k - (S - 1) / 2) * (w / S)
    add(L.body, mapped(c.at, capsule(0, c.len, v, sw, st.taper)))
    if (L.lens && c.len > sw)
      add(
        L.lens,
        mapped(c.at, capsule(e0 * 0.5, c.len - e0 * 0.5, v - lit * sw * 0.25, sw * 0.42, 0.5)),
      )
    if (L.twist && st.twist && c.len > 2 * sw) {
      const k2 = Math.tan(((st.slant ?? 35) * Math.PI) / 180) * sw * 0.4
      const half = sw * 0.1
      for (let u = e0 + k2 + half; u <= c.len - e0 - k2 - half; u += sw * st.twist)
        add(
          L.twist,
          mapped(c.at, [
            u - k2 - half,
            v + sw * 0.4,
            u - k2 + half,
            v + sw * 0.4,
            u + k2 + half,
            v - sw * 0.4,
            u + k2 - half,
            v - sw * 0.4,
          ]),
        )
    }
    if (L.hl && c.len > sw * 1.5)
      add(L.hl, mapped(c.at, capsule(e0, c.len - e0, v + lit * sw * 0.2, sw * 0.2, 0.6)))
  }
}

/** a thread's shadow: its outline a little wider, `trim` shorter at each end, moved by the offset */
function threadShadow(ctx: Ctx, l: Layer, c: Chord, width: number, taper: number, trim = 0): void {
  if (!l.on || c.len <= 2 * trim) return
  add(l, shifted(ctx, mapped(c.at, capsule(trim, c.len - trim, 0, width, taper))))
}

/** a needle hole at (u, 0) of a chord */
function hole(l: Layer, c: Chord, u: number, rx: number, ry: number): void {
  if (rx > 0.05) add(l, mapped(c.at, ellipse(u, 0, rx, ry, rx > 3 ? 12 : 8)))
}

/** fibres standing off a thread: thin slivers from its edge */
function hairs(ctx: Ctx, l: Layer, c: Chord, count: number, reach: number): void {
  const { w, rand } = ctx
  for (let i = 0; i < count; i++) {
    const u = rand() * c.len
    const sg = rand() < 0.5 ? -1 : 1
    const v0 = sg * w * 0.4
    const len = reach * (0.4 + rand() * 0.8)
    const du = (rand() - 0.5) * len * 1.4
    add(l, mapped(c.at, [u - w * 0.07, v0, u + w * 0.07, v0, u + du, v0 + sg * len]))
  }
}

// ───────────────────────────────────────────── repeats

/**
 * `count` stitches of length `l` with gaps `g` fitted to the run: a loop holds a whole
 * number, a line starts and ends on a stitch. Each is [from, to], jittered by `jit`.
 */
function stitchesAlong(
  run: Run,
  l: number,
  g: number,
  jit: number,
  rand: () => number,
): [number, number][] {
  const L = run.len
  const period = l + g
  let count: number
  let scale: number
  if (run.closed) {
    count = Math.max(3, Math.round(L / period))
    scale = L / (count * period)
  } else {
    count = Math.max(1, Math.round((L + g) / period))
    scale = (L + g) / (count * period)
  }
  const ls = l * scale
  const gs = g * scale
  const out: [number, number][] = []
  for (let k = 0; k < count; k++) {
    let a = k * (ls + gs)
    let b = a + ls
    if (jit > 0) {
      a += (rand() - 0.5) * gs * jit * 1.2
      b += (rand() - 0.5) * gs * jit * 1.2
      b += (rand() - 0.5) * ls * jit
    }
    if (!run.closed) {
      a = Math.max(0, a)
      b = Math.min(L, b)
    }
    // keep at least a third of the gap to the neighbours
    const prev = out.at(-1)
    if (prev) a = Math.max(a, prev[1] + gs * 0.35)
    if (b - a > ls * 0.3) out.push([a, b])
  }
  if (run.closed && out.length > 1) {
    const first = out[0]!
    const last = out.at(-1)!
    if (last[1] > first[0] + L - gs * 0.35) last[1] = first[0] + L - gs * 0.35
  }
  return out
}

/** `count + 1` points along an open run from 0 to its length, or `count` round a loop */
function marks(run: Run, pitch: number, min: number): number[] {
  const L = run.len
  const count = Math.max(min, Math.round(L / pitch))
  const step = L / count
  const out: number[] = []
  for (let k = 0; k < count + (run.closed ? 0 : 1); k++) out.push(k * step)
  return out
}

// ───────────────────────────────────────────── the guard

/** drop any group that overlaps one kept before it (translucent layers) */
export function disjoint(groups: Group[], apart: Set<Group> = new Set()): Group[] {
  const boxes = groups.map((g) => {
    const r = g[0]!
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
    for (let i = 0; i < r.length; i += 2) {
      x0 = Math.min(x0, r[i]!)
      x1 = Math.max(x1, r[i]!)
      y0 = Math.min(y0, r[i + 1]!)
      y1 = Math.max(y1, r[i + 1]!)
    }
    return [x0, y0, x1, y1] as const
  })
  const order = groups.map((_, i) => i).sort((a, b) => boxes[a]![0] - boxes[b]![0])
  const keep = new Uint8Array(groups.length).fill(1)
  // compare in the original order: the earlier group wins
  for (let oi = 0; oi < order.length; oi++) {
    const i = order[oi]!
    const bi = boxes[i]!
    for (let oj = oi + 1; oj < order.length; oj++) {
      const j = order[oj]!
      const bj = boxes[j]!
      if (bj[0] > bi[2]) break
      if (bj[1] > bi[3] || bj[3] < bi[1]) continue
      const [first, later] = i < j ? [i, j] : [j, i]
      if (!keep[first] || !keep[later]) continue
      if (apart.has(groups[first]!) && apart.has(groups[later]!)) continue
      if (groupsOverlap(groups[first]!, groups[later]!)) keep[later] = 0
    }
  }
  const kept = groups.filter((_, i) => keep[i])
  dropped.count += groups.length - kept.length
  return kept
}

/** how many groups the guard has dropped (for tests: construction should leave it nothing) */
export const dropped = { count: 0 }

/** whether two groups (an outline and its holes) overlap: their edges cross or one lies in the other */
function groupsOverlap(a: Group, b: Group): boolean {
  for (const ra of a) for (const rb of b) if (edgesCross(ra, rb)) return true
  const within = (x: number, y: number, g: Group) =>
    inside(x, y, g[0]!) && !g.slice(1).some((hole) => inside(x, y, hole))
  return within(a[0]![0]!, a[0]![1]!, b) || within(b[0]![0]!, b[0]![1]!, a)
}

/** whether an edge of `a` crosses one of `b` (long rings: through a grid of b's edges) */
function edgesCross(a: Ring, b: Ring): boolean {
  const n = a.length
  const m = b.length
  const cross = (i: number, j: number) => {
    const ax = a[i]!
    const ay = a[i + 1]!
    const bx = a[(i + 2) % n]!
    const by = a[(i + 3) % n]!
    const cx = b[j]!
    const cy = b[j + 1]!
    const dx = b[(j + 2) % m]!
    const dy = b[(j + 3) % m]!
    const d1 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx)
    const d2 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx)
    if (d1 > 0 === d2 > 0) return false
    const d3 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    const d4 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax)
    return d3 > 0 !== d4 > 0
  }
  if (n * m < 20000) {
    for (let i = 0; i < n; i += 2) for (let j = 0; j < m; j += 2) if (cross(i, j)) return true
    return false
  }
  // b's edges in cells of about four edges' length
  let len = 0
  for (let j = 0; j < m; j += 2)
    len += Math.abs(b[(j + 2) % m]! - b[j]!) + Math.abs(b[(j + 3) % m]! - b[j + 1]!)
  const size = Math.max(0.5, (len / (m / 2)) * 4)
  const cells = new Map<number, number[]>()
  const key = (cx: number, cy: number) => cx * 100003 + cy
  for (let j = 0; j < m; j += 2) {
    const [x0, x1] = [Math.min(b[j]!, b[(j + 2) % m]!), Math.max(b[j]!, b[(j + 2) % m]!)]
    const [y0, y1] = [Math.min(b[j + 1]!, b[(j + 3) % m]!), Math.max(b[j + 1]!, b[(j + 3) % m]!)]
    for (let cx = Math.floor(x0 / size); cx <= Math.floor(x1 / size); cx++)
      for (let cy = Math.floor(y0 / size); cy <= Math.floor(y1 / size); cy++) {
        const k = key(cx, cy)
        const list = cells.get(k)
        if (list) list.push(j)
        else cells.set(k, [j])
      }
  }
  for (let i = 0; i < n; i += 2) {
    const [x0, x1] = [Math.min(a[i]!, a[(i + 2) % n]!), Math.max(a[i]!, a[(i + 2) % n]!)]
    const [y0, y1] = [Math.min(a[i + 1]!, a[(i + 3) % n]!), Math.max(a[i + 1]!, a[(i + 3) % n]!)]
    for (let cx = Math.floor(x0 / size); cx <= Math.floor(x1 / size); cx++)
      for (let cy = Math.floor(y0 / size); cy <= Math.floor(y1 / size); cy++)
        for (const j of cells.get(key(cx, cy)) ?? []) if (cross(i, j)) return true
  }
  return false
}

function inside(x: number, y: number, ring: Ring): boolean {
  let hit = false
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const yi = ring[i + 1]!
    const yj = ring[j + 1]!
    if (yi > y !== yj > y && x < ((ring[j]! - ring[i]!) * (y - yi)) / (yj - yi) + ring[i]!)
      hit = !hit
  }
  return hit
}

// ───────────────────────────────────────────── the kinds

/** how far each kind wanders (× wobble): [px per width, px, wave px, wave per width] */
const WANDER: Partial<Record<StrokeKind, [number, number, number, number]>> = {
  'machine-stitch': [0.2, 0.5, 80, 10],
  sashiko: [0.25, 1, 70, 8],
  'back-stitch': [0.25, 1, 70, 8],
  darning: [0.2, 0.5, 90, 12],
  topstitch: [0.2, 0.5, 80, 10],
  'saddle-stitch': [0.2, 0.5, 80, 10],
  'stem-stitch': [0.25, 1, 70, 8],
  'cross-stitch': [0.2, 0.5, 80, 10],
  'blanket-stitch': [0.2, 0.5, 80, 10],
  jute: [0.3, 1, 60, 10],
  'cotton-cord': [0.3, 1, 60, 10],
  braid: [0.2, 0.5, 70, 10],
  beads: [0.2, 0.5, 80, 10],
}

/** how far each kind rounds the path's corners, × width (half its footprint for bands) */
const ROUND: Partial<Record<StrokeKind, number>> = {
  darning: 3.6,
  topstitch: 3.1,
  'cross-stitch': 2.3,
  'blanket-stitch': 2.6,
  jute: 1.2,
  'cotton-cord': 1.2,
  braid: 1.2,
  wire: 0.75,
  beads: 0.7,
  chain: 2.3,
  zipper: 3.4,
}

type Draw = (run: Run, ctx: Ctx, L: Layer[]) => void

interface Kind {
  /** the layers in paint order: [tone, alpha (a number, or 'shadow' / 'twist'), options] */
  layers: (ctx: Ctx) => Layer[]
  draw: Draw
}

const twistAlpha = (p: StrokeParams) => Math.min(0.7, 0.1 + 0.75 * p.grain)

/** the layers of a stitched thread: holes, shadow, body, darker side, twist, highlight */
function stitchLayers(ctx: Ctx, holeAlpha: number, hl: number): Layer[] {
  return [
    layer(ctx, 'hole', holeAlpha),
    layer(ctx, 'shadow', ctx.sa),
    layer(ctx, 'body', 1),
    layer(ctx, 'shade', 0.5),
    layer(ctx, 'shade', ctx.p.grain >= 0.05 ? twistAlpha(ctx.p) : 0.3),
    layer(ctx, 'highlight', hl),
    layer(ctx, 'tint', 1, { detail: true }),
  ]
}

/** a row of separate stitches (machine stitch, sashiko, topstitch) */
function runningStitch(
  run: Run,
  ctx: Ctx,
  L: Layer[],
  o: {
    l: number
    g: number
    jit: number
    lift: number
    twist: number
    slant: number
    holeScale: number
    fuzz: number
  },
): void {
  const { w, p, rand } = ctx
  const [holes, shadow, body, lens, twist, hl, fuzz] = L as [
    Layer,
    Layer,
    Layer,
    Layer,
    Layer,
    Layer,
    Layer,
  ]
  const F = runFrame(run)
  const list = stitchesAlong(run, o.l, o.g, o.jit, rand)
  list.forEach(([a, b], k) => {
    const c = chordOn(ctx, F, a, (rand() - 0.5) * o.lift, b, (rand() - 0.5) * o.lift)
    threadShadow(ctx, shadow, c, w * 1.08, p.taper)
    thread(c, w, { taper: p.taper, twist: o.twist, slant: o.slant }, { body, lens, twist, hl })
    // holes at both ends, never reaching the neighbour's
    const next = list[(k + 1) % list.length]!
    const prev = list[(k - 1 + list.length) % list.length]!
    const gapAfter =
      k + 1 < list.length ? next[0] - b : run.closed ? next[0] + run.len - b : Infinity
    const gapBefore = k > 0 ? a - prev[1] : run.closed ? a + run.len - prev[1] : Infinity
    const rx = (gap: number) => Math.min(0.4 * w * o.holeScale, gap * 0.42)
    hole(holes, c, 0, rx(gapBefore), rx(gapBefore) * 0.85)
    hole(holes, c, c.len, rx(gapAfter), rx(gapAfter) * 0.85)
    if (o.fuzz > 0) hairs(ctx, fuzz, c, Math.floor((o.fuzz * c.len) / w + rand()), w * 0.9)
  })
}

const KINDS: Partial<Record<StrokeKind, Kind>> = {
  'machine-stitch': {
    layers: (ctx) => stitchLayers(ctx, 0.45, 0.5),
    draw: (run, ctx, L) => {
      const { w, p } = ctx
      const l = w * (2 + 8 * p.segment)
      runningStitch(run, ctx, L, {
        l,
        g: Math.max(0.8 * w, 0.24 * l),
        jit: p.wobble * 0.6,
        lift: p.wobble * w,
        twist: 0.8,
        slant: 40,
        holeScale: 0.8,
        fuzz: 0,
      })
    },
  },
  sashiko: {
    layers: (ctx) => stitchLayers(ctx, 0.45, 0.3),
    draw: (run, ctx, L) => {
      const { w, p } = ctx
      const l = w * (2 + 8 * p.segment)
      runningStitch(run, ctx, L, {
        l,
        g: 0.62 * l,
        jit: p.wobble * 0.4,
        lift: p.wobble * 1.5 * w,
        twist: 1.1,
        slant: 30,
        holeScale: 0.9,
        fuzz: p.grain * 0.8,
      })
    },
  },
  topstitch: {
    layers: (ctx) => stitchLayers(ctx, 0.45, 0.45),
    draw: (run, ctx, L) => {
      const { w, p } = ctx
      const l = w * (2 + 8 * p.segment)
      for (const v of [-2.6 * w, 2.6 * w])
        runningStitch(offsetRun(run, v), ctx, L, {
          l,
          g: Math.max(0.6 * w, 0.21 * l),
          jit: p.wobble * 0.6,
          lift: p.wobble * w,
          twist: 0.7,
          slant: 42,
          holeScale: 0.85,
          fuzz: p.grain * 0.15,
        })
    },
  },
  'back-stitch': {
    layers: (ctx) => stitchLayers(ctx, 0.45, 0.4),
    draw: (run, ctx, L) => {
      const { w, p, rand } = ctx
      const [holes, shadow, body, lens, twist, hl] = L as [Layer, Layer, Layer, Layer, Layer, Layer]
      const F = runFrame(run)
      const at = marks(run, w * (2 + 8 * p.segment), run.closed ? 3 : 1)
      const pitch = run.len / Math.max(1, run.closed ? at.length : at.length - 1)
      const pts = at.map((u, k) => {
        const end = !run.closed && (k === 0 || k === at.length - 1)
        const du = end ? 0 : (rand() - 0.5) * pitch * 0.16 * (p.wobble / 0.15)
        return F(
          u + Math.max(-pitch * 0.3, Math.min(pitch * 0.3, du)),
          (rand() - 0.5) * 2.7 * p.wobble * w,
        )
      })
      silhouette(ctx, shadow, pts, run.closed, w * 0.54)
      const n = run.closed ? pts.length : pts.length - 1
      for (let k = 0; k < n; k++) {
        const [a, b] = [pts[k]!, pts[(k + 1) % pts.length]!]
        thread(
          chord(ctx, a[0], a[1], b[0], b[1]),
          w,
          { taper: p.taper, twist: 0.9, slant: 35 },
          { body, lens, twist, hl },
        )
      }
      for (const [x, y] of pts) add(holes, ellipse(x, y, 0.32 * w, 0.32 * w, 8))
    },
  },
  'saddle-stitch': {
    layers: (ctx) => stitchLayers(ctx, 0.55, 0.6),
    draw: (run, ctx, L) => {
      const { w, p } = ctx
      const [holes, shadow, body, lens, twist, hl] = L as [Layer, Layer, Layer, Layer, Layer, Layer]
      const F = runFrame(run)
      const at = marks(run, w * (2 + 8 * p.segment), run.closed ? 3 : 1)
      for (const u of at) {
        const [x, y, nx, ny] = pointAt(run, u)
        // a slanted diamond punch, its long axis 45° off the line
        const turn = Math.atan2(nx, -ny) + Math.PI / 4
        add(holes, ellipse(x, y, 0.65 * w, 0.22 * w, 4, turn))
      }
      const n = run.closed ? at.length : at.length - 1
      for (let k = 0; k < n; k++) {
        const u0 = at[k]!
        const u1 = k + 1 < at.length ? at[k + 1]! : run.len
        const c = chordOn(ctx, F, u0 + 0.15 * w, 0.3 * w, u1 - 0.15 * w, -0.3 * w)
        threadShadow(ctx, shadow, c, w * 0.9, p.taper, 0.12 * w)
        thread(c, w, { taper: p.taper, twist: 1.3, slant: 25 }, { body, lens, twist, hl })
      }
    },
  },
  'stem-stitch': {
    layers: (ctx) => [
      layer(ctx, 'shadow', ctx.sa),
      layer(ctx, 'body', 1),
      layer(ctx, 'shade', 0.5),
      layer(ctx, 'highlight', 0.35),
      layer(ctx, 'shadow', ctx.sa * 0.8),
      layer(ctx, 'body', 1),
      layer(ctx, 'shade', 0.5),
      layer(ctx, 'highlight', 0.35),
    ],
    draw: (run, ctx, L) => {
      const { w, p } = ctx
      const F = runFrame(run)
      silhouette(ctx, L[0]!, sampled(run), run.closed, w * 0.75)
      const l = w * (2 + 8 * p.segment)
      // stitches every half stitch, each over the second half of the one before
      let steps = Math.max(run.closed ? 4 : 1, Math.round((2 * run.len) / l) - (run.closed ? 0 : 1))
      if (run.closed && steps % 2) steps++
      const half = run.closed ? run.len / steps : run.len / (steps + 1)
      for (let k = 0; k < steps; k++) {
        const fam = k % 2 ? 5 : 1
        const u = k * half
        const c = chordOn(ctx, F, u, 0.3 * w, u + 2 * half, -0.3 * w)
        if (fam === 5) threadShadow(ctx, L[4]!, c, w, p.taper, 0.35 * w)
        thread(
          c,
          w,
          { taper: p.taper, strands: 3 },
          { body: L[fam]!, lens: L[fam + 1], hl: L[fam + 2] },
        )
      }
    },
  },
  'cross-stitch': {
    layers: (ctx) => [
      layer(ctx, 'hole', 0.3),
      layer(ctx, 'shadow', ctx.sa),
      layer(ctx, 'body', 1),
      layer(ctx, 'shade', 0.5),
      layer(ctx, 'highlight', 0.4),
      layer(ctx, 'shadow', ctx.sa),
      layer(ctx, 'body', 1),
      layer(ctx, 'shade', 0.5),
      layer(ctx, 'highlight', 0.4),
    ],
    draw: (run, ctx, L) => {
      const { w, p, rand } = ctx
      const cs0 = w * (2 + 8 * p.segment)
      const period = cs0 * 1.4
      const count = run.closed
        ? Math.max(3, Math.round(run.len / period))
        : Math.max(1, Math.round((run.len + cs0 * 0.4) / period))
      const pitch = run.closed ? run.len / count : (run.len + cs0 * 0.4) / count
      const cs = (cs0 * pitch) / period
      const h = cs * 0.46
      const j = () => (rand() - 0.5) * p.wobble * w
      for (let k = 0; k < count; k++) {
        // each cross square to the line at its centre, so corners only turn it
        const [x, y, nx, ny] = pointAt(run, k * pitch + cs / 2)
        const X = chord(
          ctx,
          x - ny * cs * 0.5,
          y + nx * cs * 0.5,
          x + ny * cs * 0.5,
          y - nx * cs * 0.5,
        ).at
        const bottom = chordOn(ctx, X, j(), h + j(), cs + j(), -h + j())
        const top = chordOn(ctx, X, j(), -h + j(), cs + j(), h + j())
        add(L[1]!, shifted(ctx, crossOutline(bottom, top, w * 0.55)))
        thread(bottom, w, { taper: p.taper, strands: 2 }, { body: L[2]!, lens: L[3], hl: L[4] })
        threadShadow(ctx, L[5]!, top, w, p.taper, 0)
        // the top arm's shadow falls on the bottom arm only half as far
        thread(top, w, { taper: p.taper, strands: 2 }, { body: L[6]!, lens: L[7], hl: L[8] })
        for (const c of [bottom, top]) {
          hole(L[0]!, c, 0, 0.28 * w, 0.28 * w)
          hole(L[0]!, c, c.len, 0.28 * w, 0.28 * w)
        }
      }
    },
  },
  'blanket-stitch': {
    layers: (ctx) => [
      layer(ctx, 'hole', 0.45),
      layer(ctx, 'shadow', ctx.sa),
      layer(ctx, 'body', 1),
      layer(ctx, 'shade', 0.5),
      layer(ctx, 'shade', twistAlpha(ctx.p)),
      layer(ctx, 'highlight', 0.4),
      layer(ctx, 'body', 1),
      layer(ctx, 'shade', 0.5),
      layer(ctx, 'shade', twistAlpha(ctx.p)),
      layer(ctx, 'highlight', 0.4),
    ],
    draw: (run, ctx, L) => blanket(run, ctx, L),
  },
  darning: {
    layers: (ctx) => [
      layer(ctx, 'hole', 0.4),
      layer(ctx, 'shadow', ctx.sa),
      layer(ctx, 'body', 1),
      layer(ctx, 'tint', 1),
      layer(ctx, 'shade', 0.5),
      layer(ctx, 'shade', twistAlpha(ctx.p)),
      layer(ctx, 'highlight', 0.4),
      layer(ctx, 'body', 1),
      layer(ctx, 'highlight', 0.4),
    ],
    draw: (run, ctx, L) => darning(run, ctx, L),
  },
  jute: {
    layers: (ctx) => ropeLayers(ctx, false),
    draw: (run, ctx, L) => rope(run, ctx, L, { lean: 38, inner: 0.72 }),
  },
  'cotton-cord': {
    layers: (ctx) => ropeLayers(ctx, false),
    draw: (run, ctx, L) => rope(run, ctx, L, { lean: 42, inner: 0.8 }),
  },
  braid: {
    layers: (ctx) => ropeLayers(ctx, true),
    draw: (run, ctx, L) => rope(run, ctx, L, { lean: 50, inner: 0.74, braid: true }),
  },
  wire: {
    layers: (ctx) => [
      layer(ctx, 'shadow', ctx.sa * 0.5),
      layer(ctx, 'shadow', ctx.sa),
      layer(ctx, 'body', 1),
      layer(ctx, 'shade', 0.85),
      layer(ctx, 'highlight', 0.85),
      layer(ctx, 'highlight', 0.25),
    ],
    draw: (run, ctx, L) => wire(run, ctx, L),
  },
  beads: {
    layers: (ctx) => [
      layer(ctx, 'shadow', ctx.sa),
      layer(ctx, 'shade', 1),
      layer(ctx, 'body', 1),
      layer(ctx, 'tint', 1),
      layer(ctx, 'shadow', 0.3),
      layer(ctx, 'highlight', 0.85),
      layer(ctx, 'highlight', 0.25),
    ],
    draw: (run, ctx, L) => beads(run, ctx, L),
  },
  chain: {
    layers: (ctx) => [
      layer(ctx, 'shadow', ctx.sa),
      layer(ctx, 'shadow', ctx.sa),
      layer(ctx, 'body', 1),
      layer(ctx, 'shade', 0.8),
      layer(ctx, 'highlight', 0.85),
      layer(ctx, 'body', 1),
      layer(ctx, 'shade', 0.8),
      layer(ctx, 'highlight', 0.85),
      layer(ctx, 'highlight', 0.3),
    ],
    draw: (run, ctx, L) => chain(run, ctx, L),
  },
  zipper: {
    layers: (ctx) => [
      layer(ctx, 'shadow', ctx.sa),
      layer(ctx, 'shade', 1),
      layer(ctx, 'highlight', 0.12),
      layer(ctx, 'shadow', 0.2),
      layer(ctx, 'shadow', Math.min(0.45, ctx.sa * 1.4)),
      layer(ctx, 'body', 1),
      layer(ctx, 'shade', 0.5),
      layer(ctx, 'highlight', 0.7),
    ],
    draw: (run, ctx, L) => zipper(run, ctx, L),
  },
}

// ───────────────────────────────────────────── kinds drawn at length

/** a run's samples as points */
function sampled(run: Run): [number, number][] {
  return run.x.map((x, i) => [x, run.y[i]!])
}

/** the run moved `v` across (to the left of its direction) */
function offsetRun(run: Run, v: number): Run {
  return makeRun(
    run.x.map((x, i) => x + run.nx[i]! * v),
    run.y.map((y, i) => y + run.ny[i]! * v),
    run.closed,
  )
}

/** one shadow band round a polyline of points: a continuous line's silhouette */
function silhouette(
  ctx: Ctx,
  l: Layer,
  pts: [number, number][],
  closed: boolean,
  half: number,
): void {
  if (!l.on || pts.length < 2) return
  const poly = {
    x: pts.map((p) => p[0]),
    y: pts.map((p) => p[1]),
    closed: closed && pts.length > 2,
  }
  const r = resample(poly, Math.max(1, half))
  if (poly.closed) smooth(r.x, r.y, true, 1)
  const run = makeRun(r.x, r.y, poly.closed)
  const hw = run.x.map(() => half)
  add(l, ...ribbon(run, hw, hw, 'round', 'round').map((ring) => shifted(ctx, ring)))
}

/** a cross's outline: two crossing arms, their outline sorted round the crossing */
function crossOutline(a: Chord, b: Chord, r: number): Ring {
  const pts: [number, number][] = []
  const ends = (c: Chord) => {
    for (const u of [0, c.len]) {
      const back = u === 0 ? r * 0.3 : -r * 0.3
      for (const v of [r * 0.75, 0, -r * 0.75]) pts.push(c.at(u + (v === 0 ? 0 : back), v))
    }
  }
  ends(a)
  ends(b)
  // the inner corners: each edge of one arm with each edge of the other
  const [ax, ay] = a.at(0, 0)
  const [bx, by] = b.at(0, 0)
  const meet = (
    o1x: number,
    o1y: number,
    d1x: number,
    d1y: number,
    o2x: number,
    o2y: number,
    d2x: number,
    d2y: number,
  ) => {
    const den = d1x * d2y - d1y * d2x
    if (Math.abs(den) < 1e-9) return null
    const t = ((o2x - o1x) * d2y - (o2y - o1y) * d2x) / den
    return [o1x + d1x * t, o1y + d1y * t] as [number, number]
  }
  const centre = meet(ax, ay, a.tx, a.ty, bx, by, b.tx, b.ty)
  if (!centre) return []
  for (const sa of [r, -r])
    for (const sb of [r, -r]) {
      const p = meet(
        ax + a.nx * sa,
        ay + a.ny * sa,
        a.tx,
        a.ty,
        bx + b.nx * sb,
        by + b.ny * sb,
        b.tx,
        b.ty,
      )
      if (p) pts.push(p)
    }
  pts.sort(
    (p, q) =>
      Math.atan2(p[1] - centre[1], p[0] - centre[0]) -
      Math.atan2(q[1] - centre[1], q[0] - centre[0]),
  )
  return pts.flat()
}

function blanket(run: Run, ctx: Ctx, L: Layer[]): void {
  const { w, p, rand } = ctx
  const F = runFrame(run)
  const at = marks(run, w * (2 + 8 * p.segment), run.closed ? 3 : 1)
  // legs go inside a closed outline; on a line to the left of its direction
  const side = run.closed && signedArea(run.x.flatMap((x, i) => [x, run.y[i]!])) < 0 ? -1 : 1
  const reach = 4.2 * w
  const pitch = run.len / Math.max(1, run.closed ? at.length : at.length - 1)
  const legs = at.map((u) => {
    // shorter where the outline turns tightly towards the legs, so they never cross
    const [x, y, nx, ny] = pointAt(run, u)
    const d = Math.min(pitch, run.len / 4)
    const [x0, y0] = pointAt(run, u - d)
    const [x1, y1] = pointAt(run, u + d)
    const sag = ((x0 + x1) / 2 - x) * nx * side + ((y0 + y1) / 2 - y) * ny * side
    const radius = sag > 1e-6 ? (d * d) / (2 * sag) : Infinity
    return { u, h: Math.max(w * 1.2, Math.min(reach, radius * 0.7)) }
  })
  // the shadow: one comb round the edge thread and the legs
  if (L[1]!.on) {
    const e = w * 0.55
    const out: number[] = []
    const n = run.x.length
    const near = (u: number) =>
      legs.some(
        (g) =>
          Math.abs(u - g.u) < e ||
          Math.abs(u - g.u + run.len) < e ||
          Math.abs(u - g.u - run.len) < e,
      )
    const u0 = run.closed ? 0 : -0.3 * w
    const u1 = run.closed ? run.len : run.len + 0.3 * w
    const edge = (list: number[], u: number, v: number) => list.push(...F(u, v))
    // the outer edge forward, the leg side back with a detour up each leg
    edge(out, Math.max(0, u0), -side * e)
    for (let i = 0; i < n; i++)
      if (run.s[i]! > 0 && run.s[i]! < run.len) edge(out, run.s[i]!, -side * e)
    edge(out, Math.min(run.len, u1), -side * e)
    const back: number[] = []
    const samples = run.s.filter((s) => s > 0 && s < run.len)
    const stops = [
      ...samples.map((s) => ({ u: s, leg: null as null | { u: number; h: number } })),
      ...legs.map((g) => ({ u: g.u, leg: g })),
    ]
    stops.sort((a, b) => b.u - a.u)
    edge(back, Math.min(run.len, u1), side * e)
    for (const s of stops) {
      if (!s.leg) {
        if (!near(s.u)) edge(back, s.u, side * e)
        continue
      }
      const [x, y, nx, ny] = pointAt(run, s.leg.u)
      const [tx, ty] = [ny, -nx]
      const hh = s.leg.h + w * 0.05
      back.push(x + nx * side * e + tx * e, y + ny * side * e + ty * e)
      back.push(x + nx * side * hh + tx * e, y + ny * side * hh + ty * e)
      back.push(x + nx * side * (hh + e * 0.6), y + ny * side * (hh + e * 0.6))
      back.push(x + nx * side * hh - tx * e, y + ny * side * hh - ty * e)
      back.push(x + nx * side * e - tx * e, y + ny * side * e - ty * e)
    }
    edge(back, Math.max(0, u0), side * e)
    if (run.closed) {
      add(L[1]!, shifted(ctx, out), shifted(ctx, back))
    } else add(L[1]!, shifted(ctx, [...out, ...back]))
  }
  const [holes, , legBody, legLens, legTwist, legHl, body, lens, twist, hl] = L as Layer[]
  for (const g of legs) {
    // a chord along the normal: from the edge into the cloth
    const [x0, y0] = F(g.u, 0)
    const [x1, y1] = F(g.u, side * g.h)
    const leg = chord(ctx, x0, y0, x1, y1)
    thread(
      leg,
      w,
      { taper: p.taper, twist: 0.9, slant: 35 },
      { body: legBody!, lens: legLens, twist: legTwist, hl: legHl },
    )
    hole(holes!, leg, leg.len, 0.32 * w, 0.28 * w)
  }
  const n = run.closed ? legs.length : legs.length - 1
  for (let k = 0; k < n; k++) {
    const u0 = legs[k]!.u - 0.3 * w
    const u1 = (k + 1 < legs.length ? legs[k + 1]!.u : run.len) + 0.3 * w
    const c = chordOn(
      ctx,
      F,
      run.closed ? u0 : Math.max(0, u0),
      (rand() - 0.5) * p.wobble * w,
      run.closed ? u1 : Math.min(run.len, u1),
      0,
    )
    thread(c, w, { taper: p.taper * 0.4, twist: 0.9, slant: 35 }, { body: body!, lens, twist, hl })
  }
}

function darning(run: Run, ctx: Ctx, L: Layer[]): void {
  const { w, p, rand } = ctx
  const [holes, shadow, warpBody, weft, weftLens, weftTwist, weftHl, overBody, overHl] =
    L as Layer[]
  const F = runFrame(run)
  const gv = 1.35 * w
  const H = 2 * gv
  const reachV = H + 0.7 * w
  const pitch0 = w * (1 + p.segment)
  // the shadow: the band's silhouette
  if (shadow!.on)
    add(
      shadow!,
      ...band(
        run,
        () => 0,
        () => reachV + 0.05 * w,
      ).map((r) => shifted(ctx, r)),
    )
  const count = run.closed
    ? Math.max(4, Math.round(run.len / pitch0))
    : Math.max(1, Math.floor(run.len / pitch0))
  const pitch = run.len / count
  const warps: { u: number; c: Chord }[] = []
  for (let k = 0; k < count; k++) {
    const u =
      (run.closed ? 0 : pitch / 2) + k * pitch + (rand() - 0.5) * pitch * 0.15 * (p.wobble / 0.15)
    const c = chordOn(ctx, F, u, -reachV, u, reachV)
    warps.push({ u, c })
    add(warpBody!, mapped(c.at, capsule(0, c.len, 0, w, p.taper * 0.4)))
    hole(holes!, c, 0, 0.28 * w, 0.24 * w)
    hole(holes!, c, c.len, 0.28 * w, 0.24 * w)
  }
  // five weft rows in the tint, each a band along the run with its shading
  for (let j = 0; j < 5; j++) {
    const v = -H + j * gv
    add(
      weft!,
      ...band(
        run,
        () => v,
        () => w / 2,
      ),
    )
    if (weftLens!.on)
      addBand(
        weftLens!,
        band(
          run,
          (i) => v - 0.22 * w * clampLit(litAt(ctx, run, i)),
          () => 0.18 * w,
          w * 0.3,
          run.len - w * 0.3,
        ),
      )
    if (weftHl!.on)
      addBand(
        weftHl!,
        band(
          run,
          (i) => v + 0.2 * w * clampLit(litAt(ctx, run, i)),
          () => 0.07 * w,
          w * 0.4,
          run.len - w * 0.4,
        ),
      )
    if (weftTwist!.on && p.grain >= 0.05) {
      const k2 = Math.tan((35 * Math.PI) / 180) * w * 0.4
      for (let u = w; u < run.len - w; u += 1.1 * w)
        add(
          weftTwist!,
          mapped(F, [
            u - k2 - 0.1 * w,
            v + 0.4 * w,
            u - k2 + 0.1 * w,
            v + 0.4 * w,
            u + k2 + 0.1 * w,
            v - 0.4 * w,
            u + k2 - 0.1 * w,
            v - 0.4 * w,
          ]),
        )
    }
  }
  // the warps over the weft, every other crossing
  warps.forEach(({ c }, i) => {
    for (let j = 0; j < 5; j++) {
      if ((i + j) % 2) continue
      const v = -H + j * gv + reachV
      const lo = v - 0.72 * gv
      const hi = v + 0.72 * gv
      const sub = chord(ctx, ...c.at(lo, 0), ...c.at(hi, 0))
      thread(sub, w, { taper: 0.5 }, { body: overBody!, hl: overHl })
    }
  })
}

const clampLit = (v: number) => Math.max(-1, Math.min(1, v * 1.5))

/** rope and braid layers: shadow, dark core, plies (dark edge, face), mottling, fibres, highlight, hairs */
function ropeLayers(ctx: Ctx, braid: boolean): Layer[] {
  return [
    layer(ctx, 'shadow', ctx.sa),
    layer(ctx, 'shade', 1),
    layer(ctx, 'shade', 1),
    layer(ctx, 'body', 1),
    layer(ctx, braid ? 'tint' : 'body', 1),
    layer(ctx, 'shade', 0.3),
    layer(ctx, 'highlight', 0.18),
    layer(ctx, 'shade', 0.35),
    layer(ctx, 'highlight', 0.3),
    layer(ctx, 'tint', 1, { detail: true }),
    layer(ctx, 'shade', 1, { detail: true }),
  ]
}

function rope(
  run: Run,
  ctx: Ctx,
  L: Layer[],
  o: { lean: number; inner: number; braid?: boolean },
): void {
  const { w, p, rand } = ctx
  const [
    shadow,
    core,
    outer,
    face,
    fleck,
    mottleDark,
    mottleLight,
    fibres,
    hl,
    hairLight,
    hairDark,
  ] = L as Layer[]
  const R = w
  const F = runFrame(run)
  const k = Math.tan((o.lean * Math.PI) / 180)
  const pitch0 = w * (0.6 + 1.2 * p.segment)
  const count = run.closed ? Math.max(6, Math.round(run.len / pitch0)) : 0
  const pitch = run.closed ? run.len / count : pitch0
  const reach = o.braid ? k * R : 2 * k * R
  const th = pitch * Math.cos(Math.atan(o.braid ? k : k))
  const ends: [number, number] = [run.closed ? -Infinity : 0, run.closed ? Infinity : run.len]
  if (shadow!.on)
    add(
      shadow!,
      ...band(
        run,
        () => 0,
        () => R * 1.02,
      ).map((r) => shifted(ctx, r)),
    )
  add(
    core!,
    ...band(
      run,
      () => 0,
      () => R * 0.95,
    ),
  )
  const mottle = 0.3 * p.grain
  const nFibres = o.braid ? 0 : Math.round(p.grain * 4)
  /** one ply: a lens from A to B in (u, v), `th` thick */
  const ply = (A: [number, number], B: [number, number], tone: 'body' | 'tint') => {
    if (Math.max(A[0], B[0]) < ends[0] || Math.min(A[0], B[0]) > ends[1]) return
    const ax = B[0] - A[0]
    const av = B[1] - A[1]
    const al = Math.hypot(ax, av)
    const qu = -av / al
    const qv = ax / al
    const mid: [number, number] = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]
    const [p0x, p0y] = F(mid[0], mid[1])
    const [p1x, p1y] = F(mid[0] + qu, mid[1] + qv)
    const lit = (p1x - p0x) * ctx.light.lx + (p1y - p0y) * ctx.light.ly >= 0 ? 1 : -1
    const lens = (scale: number, off: number, t0 = 0, t1 = 1, n = th > 5 ? 6 : 4): Ring => {
      const left: number[] = []
      const right: number[] = []
      for (let i = 0; i <= n; i++) {
        const t = t0 + ((t1 - t0) * i) / n
        const s = Math.sin(Math.PI * t) ** 0.6
        const cu = A[0] + ax * t + qu * off * s
        const cv = A[1] + av * t + qv * off * s
        const h = (th / 2) * scale * s
        const clampU = (u: number) => Math.min(ends[1], Math.max(ends[0], u))
        const clampV = (v: number) => Math.max(-R, Math.min(R, v))
        left.push(...F(clampU(cu + qu * h), clampV(cv + qv * h)))
        right.push(...F(clampU(cu - qu * h), clampV(cv - qv * h)))
      }
      return [...left, ...reversed(right)]
    }
    const ring = lens(1, 0)
    if (Math.abs(signedArea(ring)) < th * 0.05) return
    add(outer!, ring)
    const inner = lens(o.inner, lit * th * 0.1)
    add(tone === 'tint' ? fleck! : face!, inner)
    const r = rand()
    if (r < mottle) add(mottleDark!, inner)
    else if (r > 1 - mottle) add(mottleLight!, inner)
    for (let f = 0; f < nFibres; f++) {
      const off = nFibres > 1 ? (f / (nFibres - 1) - 0.5) * th * 0.5 : -lit * th * 0.15
      add(fibres!, lens(0.07, off, 0.15, 0.85, 3))
    }
    add(hl!, lens(0.2, lit * th * 0.28, 0.22, 0.78, 3))
  }
  const first = run.closed ? 0 : -reach - pitch * rand()
  const n = run.closed ? count : Math.ceil((run.len + 2 * reach) / pitch) + 1
  for (let i = 0; i < n; i++) {
    const u = first + i * pitch
    if (o.braid) {
      const tb = [0, 0, 1, 0][i % 4] ? 'tint' : 'body'
      const tt = [0, 1, 0, 0][i % 4] ? 'tint' : 'body'
      ply([u - k * R, -R], [u, 0], tb)
      ply([u - k * R, R], [u, 0], tt)
    } else ply([u - k * R, -R], [u + k * R, R], 'body')
  }
  // hairs standing off the cord
  const count2 = Math.round((p.grain * run.len * 0.4) / w)
  for (let i = 0; i < count2 && hairLight!.on; i++) {
    const u = rand() * run.len
    const v0 = (rand() * 2 - 1) * R * 0.95
    const sg = Math.abs(v0) > R * 0.45 ? Math.sign(v0) : rand() < 0.5 ? -1 : 1
    const len = R * (0.3 + rand() * 0.9)
    const du = (rand() - 0.5) * len * 1.6
    const [x0, y0] = F(u, v0)
    const [x1, y1] = F(u + du, v0 + sg * len)
    const c = chord(ctx, x0, y0, x1, y1)
    add(rand() < 0.7 ? hairLight! : hairDark!, mapped(c.at, [0, R * 0.05, c.len, 0, 0, -R * 0.05]))
  }
}

function wire(run: Run, ctx: Ctx, L: Layer[]): void {
  const { w } = ctx
  const [far, near, body, shade, hl, rim] = L as Layer[]
  const ends = run.closed ? 'flat' : 'round'
  const r = (h: number, v: (i: number) => number = () => 0, inset = 0): Ring[] => {
    if (run.closed || inset === 0) {
      if (!run.closed) {
        const hw = run.x.map((_, i) => h + v(i))
        const lw = run.x.map((_, i) => h - v(i))
        return ribbon(run, hw, lw, ends, ends)
      }
      return band(run, v, () => h)
    }
    return band(run, v, () => h, inset, run.len - inset)
  }
  if (far!.on) add(far!, ...r(w * 0.75).map((ring) => shifted(ctx, ring, 2.2)))
  if (near!.on) add(near!, ...r(w * 0.52).map((ring) => shifted(ctx, ring)))
  add(body!, ...r(w * 0.5))
  const lit = (i: number) => clampLit(litAt(ctx, run, i))
  if (shade!.on) add(shade!, ...r(w * 0.22, (i) => -0.25 * w * lit(i), w * 0.3))
  if (hl!.on) add(hl!, ...r(w * 0.07, (i) => 0.2 * w * lit(i), w * 0.5))
  if (rim!.on) add(rim!, ...r(w * 0.05, (i) => -0.4 * w * lit(i), w * 0.6))
}

function beads(run: Run, ctx: Ctx, L: Layer[]): void {
  const { w, p, light } = ctx
  const [shadow, shade, body, tint, rim, hl, glint] = L as Layer[]
  const r = w / 2
  const gap = w * (0.02 + 0.75 * p.segment)
  const pitch0 = w + gap
  let centres: number[]
  if (run.closed) {
    const count = Math.max(3, Math.round(run.len / pitch0))
    centres = Array.from({ length: count }, (_, k) => (k * run.len) / count)
  } else if (run.len <= w) centres = [run.len / 2]
  else {
    const count = Math.max(1, Math.round((run.len - w) / pitch0) + 1)
    const step = count > 1 ? (run.len - w) / (count - 1) : 0
    centres = Array.from({ length: count }, (_, k) => r + k * step)
  }
  // the string, under the beads
  add(
    shade!,
    ...band(
      run,
      () => 0,
      () => Math.max(0.3, w * 0.06),
    ),
  )
  const tones = [body!, tint!, shade!]
  centres.forEach((u, i) => {
    const [x, y] = pointAt(run, u)
    add(shadow!, shifted(ctx, circle(x, y, r * 0.97), 0.9))
    add(tones[i % 3]!, circle(x, y, r))
    add(
      rim!,
      circle(x, y, r),
      reversed(circle(x + light.lx * r * 0.12, y + light.ly * r * 0.12, r * 0.8)),
    )
    add(hl!, circle(x + light.lx * r * 0.45, y + light.ly * r * 0.45, r * 0.2))
    add(glint!, circle(x - light.lx * r * 0.55, y - light.ly * r * 0.55, r * 0.12))
  })
}

/** a band along an ellipse's arc (u, v), `width` thick in the middle, pointed at its ends */
function arcBand(
  cu: number,
  a: number,
  b: number,
  width: number,
  t0: number,
  t1: number,
): number[] {
  const n = 12
  const left: number[] = []
  const right: number[] = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const th = t0 + (t1 - t0) * t
    const h = (width / 2) * Math.sin(Math.PI * t) ** 0.7
    left.push(cu + (a + h) * Math.cos(th), (b + h) * Math.sin(th))
    right.push(cu + (a - h) * Math.cos(th), (b - h) * Math.sin(th))
  }
  return [...left, ...reversed(right)]
}

function chain(run: Run, ctx: Ctx, L: Layer[]): void {
  const { w, p, light } = ctx
  const [
    edgeShadow,
    faceShadow,
    edgeBody,
    edgeShade,
    edgeHl,
    faceBody,
    faceShade,
    faceHl,
    faceRim,
  ] = L as Layer[]
  const s = w
  const Lo0 = w * (4 + 4 * p.segment)
  const step0 = Lo0 - 1.9 * s
  const F = runFrame(run)
  let starts: number[]
  let Lo = Lo0
  if (run.closed) {
    const count = Math.max(4, 2 * Math.round(run.len / (2 * step0)))
    const step = run.len / count
    Lo = step + 1.9 * s
    starts = Array.from({ length: count }, (_, k) => k * step)
  } else if (run.len <= Lo0) {
    Lo = run.len
    starts = [0]
  } else {
    const count = Math.max(1, Math.round((run.len - Lo0) / step0) + 1)
    const step = count > 1 ? (run.len - Lo0) / (count - 1) : 0
    starts = Array.from({ length: count }, (_, k) => k * step)
  }
  const Wd = Lo * 0.75
  starts.forEach((u, i) => {
    const c = chordOn(ctx, F, u, 0, u + Lo, 0)
    const lit = clampLit(c.lit)
    if (i % 2) {
      // a link seen edge on: a bar
      add(edgeShadow!, shifted(ctx, mapped(c.at, capsule(0, c.len, 0, s, 0)), 0.9))
      add(edgeBody!, mapped(c.at, capsule(0, c.len, 0, s, 0)))
      add(
        edgeShade!,
        mapped(c.at, capsule(s * 0.5, c.len - s * 0.5, -lit * s * 0.25, s * 0.45, 0.5)),
      )
      add(edgeHl!, mapped(c.at, capsule(s * 0.8, c.len - s * 0.8, lit * s * 0.2, s * 0.16, 0.6)))
      return
    }
    // a link seen face on: an oval ring
    const cu = c.len / 2
    const a = c.len / 2
    const b = Wd / 2
    const outer = ellipse(cu, 0, a, b, 28)
    const inner = reversed(ellipse(cu, 0, Math.max(0.1, a - s), Math.max(0.1, b - s), 28))
    add(faceShadow!, shifted(ctx, mapped(c.at, outer), 0.9), shifted(ctx, mapped(c.at, inner), 0.9))
    add(faceBody!, mapped(c.at, outer), mapped(c.at, inner))
    const phi = Math.atan2(light.lx * c.nx + light.ly * c.ny, light.lx * c.tx + light.ly * c.ty)
    add(
      faceShade!,
      mapped(
        c.at,
        arcBand(cu, a - s * 0.3, b - s * 0.3, s * 0.5, phi + Math.PI * 0.55, phi + Math.PI * 1.45),
      ),
    )
    add(
      faceHl!,
      mapped(
        c.at,
        arcBand(
          cu,
          a - s * 0.42,
          b - s * 0.42,
          s * 0.22,
          phi - Math.PI * 0.35,
          phi + Math.PI * 0.35,
        ),
      ),
    )
    add(
      faceRim!,
      mapped(
        c.at,
        arcBand(cu, a - s * 0.85, b - s * 0.85, s * 0.16, phi + Math.PI * 0.7, phi + Math.PI * 1.3),
      ),
    )
  })
}

function zipper(run: Run, ctx: Ctx, L: Layer[]): void {
  const { w, p } = ctx
  const [tapeShadow, tape, weaveLight, weaveDark, teethShadow, teeth, teethShade, teethHl] =
    L as Layer[]
  const T = 3.4 * w
  if (tapeShadow!.on)
    add(
      tapeShadow!,
      ...band(
        run,
        () => 0,
        () => T,
      ).map((r) => shifted(ctx, r)),
    )
  add(
    tape!,
    ...band(
      run,
      () => 0,
      () => T,
    ),
  )
  // the tape's weave: fine lines along it, outside the teeth
  for (const k of [-3, -2, 2, 3]) {
    const l = k % 2 ? weaveLight! : weaveDark!
    if (l.on && p.grain > 0)
      addBand(
        l,
        band(
          run,
          () => k * w,
          () => 0.06 * w,
          0.2 * w,
          run.len - 0.2 * w,
        ),
      )
  }
  const pitch0 = w * (1 + 2 * p.segment)
  const F = runFrame(run)
  let centres: number[]
  if (run.closed) {
    const count = Math.max(4, 2 * Math.round(run.len / (2 * pitch0)))
    centres = Array.from({ length: count }, (_, k) => (k * run.len) / count)
  } else {
    const count = Math.max(1, Math.floor(run.len / pitch0))
    const step = run.len / count
    centres = Array.from({ length: count }, (_, k) => (k + 0.5) * step)
  }
  const pitch = run.closed ? run.len / centres.length : run.len / Math.max(1, centres.length)
  const tw = Math.min(pitch, pitch0) * 0.78
  centres.forEach((u, i) => {
    const sg = i % 2 ? 1 : -1
    const c = chordOn(ctx, F, u, sg * 1.7 * w, u, -sg * 0.45 * w)
    add(teethShadow!, shifted(ctx, mapped(c.at, capsule(0, c.len, 0, tw, 0.1)), 0.6))
    const lit = clampLit(c.lit)
    add(teeth!, mapped(c.at, capsule(0, c.len, 0, tw, 0.1)))
    add(
      teethShade!,
      mapped(c.at, capsule(c.len * 0.1, c.len * 0.95, -lit * tw * 0.22, tw * 0.4, 0.5)),
    )
    add(teethHl!, mapped(c.at, capsule(c.len * 0.45, c.len * 0.9, lit * tw * 0.18, tw * 0.16, 0.5)))
  })
}

// ───────────────────────────────────────────── entry

/** The layers of a realistic drawn kind along path `d` (element px). */
export function layeredGeometry(
  id: string,
  kind: StrokeKind,
  p: StrokeParams,
  w: number,
  d: string,
  light: DrawnLight,
): RawLayer[] {
  const def = KINDS[kind]
  if (!def || !(w > 0)) return []
  const seed = hashId(id)
  const lift = 0.5 + p.pressure
  const ctx: Ctx = {
    w,
    p,
    seed,
    rand: prng(seed),
    light,
    ox: light.sx * w * lift,
    oy: light.sy * w * lift,
    sa: 0.12 + 0.24 * p.pressure,
    level: w < 1.6 ? 0 : w < 2.6 ? 1 : 2,
    layers: [],
  }
  const L = def.layers(ctx)
  const step = Math.min(4, Math.max(1.2, w * 0.5))
  const [aw, a0, wave0, wave1] = WANDER[kind] ?? [0, 0, 1, 0]
  const amp = p.wobble * (aw * w + a0)
  const wave = wave0 + wave1 * w
  flatten(d).forEach((poly, pi) => {
    const r = resample(poly, step)
    const radius = (ROUND[kind] ?? 0) * w || Math.min(w * 0.7, 8)
    smooth(r.x, r.y, poly.closed, Math.round((1.3 * radius) / step))
    let run = makeRun(r.x, r.y, poly.closed)
    if (run.len < 1e-3) return
    // wire kinks: short bends; the others wander in long waves
    const kinkAmp = kind === 'wire' ? p.wobble * 1.2 * w : amp
    const kinkWave = kind === 'wire' ? 25 + 5 * w : wave
    if (kinkAmp > 0) {
      const x = run.x.slice()
      const y = run.y.slice()
      for (let i = 0; i < x.length; i++) {
        const off = kinkAmp * along(seed + 7 + pi * 13, run.s[i]!, kinkWave, run)
        x[i] = x[i]! + run.nx[i]! * off
        y[i] = y[i]! + run.ny[i]! * off
      }
      run = makeRun(x, y, run.closed)
    }
    def.draw(run, ctx, L)
  })
  return ctx.layers
    .filter((l) => l.on)
    .map((l) => {
      const translucent =
        l.alpha < 1 || l.tone === 'shadow' || l.tone === 'hole' || l.tone === 'highlight'
      const groups = translucent ? disjoint(l.groups, l.apart) : l.groups
      const pieces = translucent || l.merge ? (groups.length ? [groups.flat()] : []) : groups
      return { tone: l.tone, alpha: l.alpha, pieces }
    })
}
