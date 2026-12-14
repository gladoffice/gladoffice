// SPDX-License-Identifier: Apache-2.0
// Brush, eraser and smudge (docs/spec/image-editor.md, Tools; Brush tip and taper; Brush
// engine): dabs of the tip laid by distance along a smoothed path, a quarter of the size
// apart (a bitmap tip's own spacing); a pen's pressure scales the size and the flow through
// their curves, the taper the size, and a seed jitters each dab. Each dab's coverage of a
// pixel (the tip, the ink left and the paper's grain) is a ceiling the pixel's coverage moves
// up to by the dab's flow, never past, so opacity holds along overlapping dabs. The selection
// mask limits every dab. The brush-like paint tools (blur, sharpen, dodge, burn) use the same
// dabs with a filter of their own.
import { Bristles, BRISTLE_TIPS } from './brush/bristles'
import { pressureCurve, pressureFromSpeed, type PressureShape } from './brush/curve'
import { grainCoverage, sampleGrain, sampleTip, tipFor, type GrayMap } from './brush/grain'
import { TIP_SPACING, isTipId, type TipId } from './brush/ids'
import { dabFlow, depositToward, inkAt, inkDeposit } from './brush/ink'
import { jitter, pickVariant } from './brush/random'
import type { TileEdit } from './history'
import type { Pixels } from './pixels'

/** the string's length in screen pixels per unit of smoothing (90 %: 54 px) */
export const STRING_PX = 60

/**
 * Smoothing (docs/spec/image-editor.md, Tools › Smoothing): the pen hangs on a string behind
 * the pointer. Inside the string's radius the pointer moves alone; past it the pen is pulled
 * along at the radius. `amount` 0–0.9 sets the radius, `amount` × STRING_PX screen pixels,
 * which is `zoom` times fewer picture pixels. The string starts slack: its radius is at most
 * half the way the pointer has travelled, so the pen moves from the first move; `end` gives
 * the pointer's last point for the pen to catch up with on release.
 */
export class Smoother {
  private x = NaN
  private y = NaN
  /** the pointer's last point and pressure */
  private last: [number, number, number] = [NaN, NaN, 1]
  /** the way the pointer has travelled since the press */
  private travelled = 0
  private readonly radius: number
  constructor(amount: number, zoom = 1) {
    this.radius = (Math.min(0.9, Math.max(0, amount)) * STRING_PX) / Math.max(1e-6, zoom)
  }
  push(x: number, y: number, pressure = 1): [number, number] {
    const [lx, ly] = this.last
    this.last = [x, y, pressure]
    if (Number.isNaN(this.x)) {
      this.x = x
      this.y = y
      return [x, y]
    }
    this.travelled += Math.hypot(x - lx, y - ly)
    const radius = Math.min(this.radius, this.travelled / 2)
    const d = Math.hypot(x - this.x, y - this.y)
    if (d > radius) {
      const k = (d - radius) / d
      this.x += (x - this.x) * k
      this.y += (y - this.y) * k
    }
    return [this.x, this.y]
  }
  /** the pointer's last point and pressure when the pen trails it (the stroke's catch-up on release), else null */
  end(): [number, number, number] | null {
    const [x, y] = this.last
    // NaN before the first point: no catch-up
    return this.x - x || this.y - y ? this.last : null
  }
}

type PaintMode = 'brush' | 'eraser' | 'smudge' | 'filter'

/** the smudge's Finger painting option (its checkbox loads with the warp pack): each stroke starts with the foreground colour */
export const smudgeFeel = { finger: false }

/** what a brush-like tool does to the pixels under each dab (mode 'filter') */
export interface DabFilter {
  /** before a dab changes the box [x0, y0, x1, y1) */
  start?(x0: number, y0: number, x1: number, y1: number): void
  /** changes pixel `p` (y · width + x) by `cov`: the dab's falloff × the selection × opacity, 0–1 */
  pixel(p: number, x: number, y: number, cov: number): void
}

interface PaintOptions {
  mode: PaintMode
  /** diameter in picture pixels */
  size: number
  /** 0–1 */
  opacity: number
  /** 0–1: the share of the radius at full strength */
  hardness: number
  color: [number, number, number]
  /** smudge: how much colour the stroke carries along, 0–1 */
  strength?: number
  /** smudge: start with `color` (Finger painting); `smudgeFeel.finger` by default */
  finger?: boolean
  /** 0–255 a pixel, or null */
  mask?: Uint8Array | null
  /** mode 'filter': the tool's change of the pixels */
  filter?: DabFilter
  /** the tip; missing fields take TIP's */
  tip?: Partial<Tip>
  /** what changes along the stroke; missing fields take DYNAMICS's */
  dynamics?: Partial<Dynamics>
  /** brush and eraser: how much each dab lays, 0–1 (1: the most any dab gave) */
  flow?: number
  /** a bitmap tip's maps (its variants); without them a bitmap tip paints as round */
  tipMaps?: readonly GrayMap[] | null
  /** brush and eraser: the picture's paper and how much its grain shows, 0–1 */
  paper?: GrayMap | null
  grain?: number
  /** brush: the ink a stroke starts with and how fast it runs out, 0–1 each */
  ink?: { load: number; depletion: number }
  /** the variation's seed; missing: one from the stroke's first point */
  seed?: number
  /** points with times and no pen: the pressure comes from the speed (Pressure from speed) */
  speedPressure?: boolean
}

export type TipShape = 'round' | 'flat' | 'bristle'
export const TIP_SHAPES: readonly TipShape[] = ['round', 'flat', 'bristle']

/** the brush tip (docs/spec/image-editor.md, Tools › Brush tip and taper; Brush engine › Tip masks) */
export interface Tip {
  shape: TipShape | TipId
  /** the short axis over the long one, 0.01–1 */
  roundness: number
  /** degrees clockwise from the picture's x axis to the long axis */
  angle: number
  /** `angle` is measured from the stroke's direction */
  angleFollowsStroke: boolean
}
export const TIP: Readonly<Tip> = {
  shape: 'round',
  roundness: 1,
  angle: 0,
  angleFollowsStroke: false,
}

/** what changes along a stroke (Tools › Brush tip and taper; Brush engine › Dynamics, Variation); px of way, shares and degrees */
export interface Dynamics {
  taperStart: number
  taperEnd: number
  sizeCurve: PressureShape
  sizeMin: number
  flowCurve: PressureShape
  flowMin: number
  scatter: number
  sizeJitter: number
  angleJitter: number
}
export const DYNAMICS: Readonly<Dynamics> = {
  taperStart: 0,
  taperEnd: 0,
  sizeCurve: 'linear',
  sizeMin: 0.2,
  flowCurve: 'off',
  flowMin: 0,
  scatter: 0,
  sizeJitter: 0,
  angleJitter: 0,
}

/** fields of the stroke's way buffer (Stroke.way): x, y, pressure, distance, direction x, y */
const F = 6
/** a coverage of 1 in the stroke's coverage buffer */
const FULL = 65535
/** the speed reads as pressure smoothed over about this many ms, so one quick event does not pinch the line */
const SPEED_MS = 60

/** a whole number from 0 to 2³² − 1 for `k` under `seed` (a bristle's strength, a stroke's seed) */
function hash(seed: number, k: number): number {
  let h = Math.imul(seed ^ Math.imul(k + 1, 0x9e3779b1), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}

/** dab radius for a size and a pen pressure (0–1; 1 for a mouse): the default Pressure › Size, linear from 20 % */
export function dabRadius(size: number, pressure = 1): number {
  return Math.max(0.5, (size / 2) * pressureCurve('linear', DYNAMICS.sizeMin, pressure))
}

/**
 * The dabs from `last` (x, y, radius; null: a new run, one dab at the point) to (x, y) with
 * radius `r`, `share` of the smaller radius apart; returns the last dab, the next run's start.
 */
export function dabsTo(
  last: [number, number, number] | null,
  x: number,
  y: number,
  r: number,
  share: number,
  dab: (x: number, y: number, r: number) => void,
): [number, number, number] {
  if (!last) {
    dab(x, y, r)
    return [x, y, r]
  }
  const [lx, ly, lr] = last
  const dist = Math.hypot(x - lx, y - ly)
  const spacing = Math.max(1, Math.min(lr, r) * share)
  const steps = Math.floor(dist / spacing)
  for (let s = 1; s <= steps; s++) {
    const t = (s * spacing) / dist
    dab(lx + (x - lx) * t, ly + (y - ly) * t, lr + (r - lr) * t)
  }
  if (!steps) return last
  const t = (steps * spacing) / dist
  return [lx + (x - lx) * t, ly + (y - ly) * t, lr + (r - lr) * t]
}

/** what one dab lays besides its place, radius and tip angle */
interface DabLook {
  /** its distance along the way and the way's direction there (NaN: none yet) */
  s: number
  dx: number
  dy: number
  /** its share of the flow (dabFlow) */
  flow: number
  /** the ink left at its distance */
  ink: number
  /** the bitmap tip's map for it (a variant, the size's copy), or null */
  map: GrayMap | null
  /** the stroke's end is known: the pixel's way left to it counts (Bristles) */
  final: boolean
}

/**
 * A stroke of the brush, eraser, smudge or a brush-like tool. The pen's points join a way
 * (`way`, from the segment the next dab lies on); `march` lays dabs along it by distance,
 * each `spacing` of the tip's reach along the way after the last. Taper end holds the last
 * `taperEnd` px of way back until `finish`, when the stroke's length is known.
 */
export class Stroke {
  /**
   * the most coverage the stroke has given each pixel, 0–FULL, in 64-px cells made when first
   * painted: a whole-picture buffer per stroke made thousands of short agent strokes slow
   */
  private cells: (Uint16Array | undefined)[]
  private readonly cellsX: number
  private carry: Float32Array | null = null
  private px = [0, 0, 0, 0]
  /** the box the stroke has painted, [x0, y0, x1, y1) */
  box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
  private readonly tip: Tip
  private readonly dyn: Dynamics
  /** a round tip: the circle of the tools before tips (and its speed) */
  private readonly plain: boolean
  /** the bitmap tip that paints (its maps given), else null */
  private readonly bitmap: TipId | null
  private readonly cos: number
  private readonly sin: number
  /** the bristles' strengths across the tip's long axis, from the first point */
  private bristles: Float32Array | null = null
  /** a bristle bitmap tip's hairs along the way, from the first point */
  private hairs: Bristles | null = null
  /** dabs a quarter of the size apart, the smudge's an eighth (as a share of the radius) */
  private readonly share: number
  private readonly jitters: boolean
  private seed: number
  private index = 0
  private way: number[] = []
  /** the way so far, px */
  private travelled = 0
  /** the distance of the next dab */
  private next = 0
  private lifted = false
  private dirX = NaN
  private dirY = NaN
  /** the last point's time and the smoothed speed, for pressure from speed */
  private time = NaN
  private speed = 0

  constructor(
    private target: Pixels,
    private edit: Pick<TileEdit, 'touch' | 'original'>,
    private o: PaintOptions,
  ) {
    this.cellsX = (target.width + 63) >> 6
    this.cells = Array.from({ length: this.cellsX * ((target.height + 63) >> 6) })
    const tip = { ...TIP, ...o.tip }
    tip.roundness = Math.min(1, Math.max(0.01, tip.roundness))
    this.bitmap = isTipId(tip.shape) && o.tipMaps?.length ? tip.shape : null
    if (isTipId(tip.shape) && !this.bitmap) tip.shape = 'round'
    this.tip = tip
    this.dyn = { ...DYNAMICS, ...o.dynamics }
    this.plain = tip.shape === 'round' && tip.roundness === 1
    this.cos = Math.cos((tip.angle * Math.PI) / 180)
    this.sin = Math.sin((tip.angle * Math.PI) / 180)
    this.share = o.mode === 'smudge' ? 0.25 : 0.5
    this.jitters = !!(this.dyn.scatter || this.dyn.sizeJitter || this.dyn.angleJitter)
    this.seed = o.seed ?? NaN
    // the carried colour's cells cover the largest dab, whatever the first one's size, and a
    // turned flat tip's corners (√2 of the radius)
    if (o.mode === 'smudge') {
      const reach = Math.max(0.5, o.size / 2) * (this.plain ? 1 : Math.SQRT2)
      this.carrySide = Math.ceil(2 * reach + 2)
      this.under = new Float32Array(this.carrySide * this.carrySide * 4)
    }
  }

  /** lifts the pen: the next point starts a new run of dabs (no line from the last one), the coverage kept */
  lift(): void {
    this.lifted = true
  }

  /** the dab radius at a pressure, before the taper and the jitter */
  private radiusAt(pressure: number): number {
    const { sizeCurve, sizeMin } = this.dyn
    return Math.max(0.5, (this.o.size / 2) * pressureCurve(sizeCurve, sizeMin, pressure))
  }

  /** continues the stroke to (x, y) with a pressure, and the time in ms (pressure from speed) */
  to(x: number, y: number, pressure = 1, time?: number): void {
    const way = this.way
    const n = way.length - F
    const len = way.length ? Math.hypot(x - way[n]!, y - way[n + 1]!) : 0
    if (this.o.speedPressure && time !== undefined) {
      const dt = time - this.time
      if (dt > 0 && !this.lifted) this.speed += (len / dt - this.speed) * Math.min(1, dt / SPEED_MS)
      this.time = time
      pressure = pressureFromSpeed(this.speed)
    }
    pressure = Math.min(1, Math.max(0, Number.isFinite(pressure) ? pressure : 1))
    if (!way.length) {
      if (Number.isNaN(this.seed)) this.seed = hash(Math.round(x) * 7919, Math.round(y))
      if (!this.bristles && this.tip.shape === 'bristle') this.lay()
      if (!this.hairs && this.bitmap && BRISTLE_TIPS.has(this.bitmap))
        this.hairs = new Bristles(this.seed, this.o.size, this.dyn.taperStart, this.dyn.taperEnd)
      way.push(x, y, pressure, this.travelled, NaN, NaN)
    } else if (this.lifted) {
      // a jump: no way between, no distance; the new run starts with a dab and its own direction
      this.dirX = this.dirY = NaN
      way.push(x, y, pressure, this.travelled, NaN, NaN)
      this.next = Math.min(this.next, this.travelled)
    } else {
      // a pen held still: its pressure moves on, so the next move starts from it
      if (!len) {
        way[n + 2] = pressure
        return
      }
      const dx = x - way[n]!
      const dy = y - way[n + 1]!
      this.travelled += len
      // the direction follows the way over about a radius, so a hand's jitter does not shake the tip
      const r = this.radiusAt(pressure)
      const w = Number.isNaN(this.dirX) ? 1 : Math.min(1, len / Math.max(1, r))
      const mx = (Number.isNaN(this.dirX) ? 0 : this.dirX * (1 - w)) + (dx / len) * w
      const my = (Number.isNaN(this.dirY) ? 0 : this.dirY * (1 - w)) + (dy / len) * w
      const m = Math.hypot(mx, my)
      // a turn back cancels the old direction: the segment's own
      this.dirX = m > 1e-6 ? mx / m : dx / len
      this.dirY = m > 1e-6 ? my / m : dy / len
      // past a sharp turn a thin tip's spacing along the old direction would leave a gap:
      // a dab at the corner, spaced from there along the new direction
      if (!this.plain && this.next > this.travelled - len && this.turns(n, this.dirX, this.dirY))
        this.next = this.travelled - len
      way.push(x, y, pressure, this.travelled, this.dirX, this.dirY)
    }
    this.lifted = false
    this.march(false)
  }

  /** ends the stroke: the held-back tail of a taper end, or a following tip's dab that never moved */
  finish(): void {
    this.march(true)
  }

  /** lays the dabs up to the way's end, short of the taper end unless `final` */
  private march(final: boolean): void {
    const way = this.way
    const n = way.length / F
    if (!n) return
    const { taperStart, taperEnd } = this.dyn
    const held = Math.max(taperEnd, this.hairs ? Bristles.tail(taperEnd, this.o.size) : 0)
    const limit = final ? this.travelled : this.travelled - held
    const follows = this.tip.angleFollowsStroke
    let i = 0
    while (this.next <= limit + 1e-9) {
      const s = this.next
      let x: number, y: number, p: number, dx: number, dy: number
      if (n === 1) {
        // a following tip has no direction before the first move
        if (follows && !final) break
        ;[x, y, p] = way as [number, number, number]
        dx = dy = NaN
      } else {
        // at a segment's end the next segment's start: a corner dab takes the new direction
        while (i < n - 2 && way[(i + 1) * F + 3]! <= s) i++
        const a = i * F
        const b = a + F
        const run = way[b + 3]! - way[a + 3]!
        const t = run > 0 ? Math.min(1, (s - way[a + 3]!) / run) : 1
        x = way[a]! + (way[b]! - way[a]!) * t
        y = way[a + 1]! + (way[b + 1]! - way[a + 1]!) * t
        p = way[a + 2]! + (way[b + 2]! - way[a + 2]!) * t
        dx = way[b + 4]!
        dy = way[b + 5]!
      }
      let f = 1
      if (taperStart > 0) f = Math.min(f, s / taperStart)
      if (taperEnd > 0) f = Math.min(f, (this.travelled - s) / taperEnd)
      const r = Math.max(0.5, this.radiusAt(p) * Math.max(0, f))
      let c = this.cos
      let sn = this.sin
      if (follows && !Number.isNaN(dx)) {
        c = dx * this.cos - dy * this.sin
        sn = dy * this.cos + dx * this.sin
      }
      const step = this.spacing(r, c, sn, dx, dy)
      this.lay1(x, y, r, c, sn, p, s, dx, dy, step, final)
      this.next = s + step
      if (n === 1) break
      // the next segment turns sharply (Stroke.to): a dab at the corner
      const end = (i + 1) * F
      if (
        !this.plain &&
        i < n - 2 &&
        this.next > way[end + 3]! &&
        this.turns(end, way[end + F + 4]!, way[end + F + 5]!)
      )
        this.next = Math.max(s + 1e-6, way[end + 3]!)
    }
    if (i) way.splice(0, i * F)
  }

  /** one dab of the way at (x, y): its jitter, flow, ink and tip map, then the dab */
  private lay1(
    x: number,
    y: number,
    r: number,
    c: number,
    sn: number,
    p: number,
    s: number,
    dx: number,
    dy: number,
    step: number,
    final: boolean,
  ): void {
    const index = this.index++
    if (this.jitters) {
      const j = jitter(this.seed, index, this.dyn)
      x += j.dx * 2 * r
      y += j.dy * 2 * r
      r = Math.max(0.5, r * j.size)
      if (j.angle) {
        const jc = Math.cos(j.angle)
        const js = Math.sin(j.angle)
        ;[c, sn] = [c * jc - sn * js, sn * jc + c * js]
      }
    }
    const { flowCurve, flowMin } = this.dyn
    const flow = (this.o.flow ?? 1) * pressureCurve(flowCurve, flowMin, p)
    const maps = this.o.tipMaps
    const map = this.bitmap ? maps![pickVariant(this.seed, index, maps!.length)]! : null
    const ink = this.o.mode === 'brush' && this.o.ink ? this.o.ink : null
    this.dab(x, y, r, c, sn, {
      s,
      dx,
      dy,
      // the flow is quoted for dabs a quarter of the size apart (Brush engine › Flow and ink)
      flow: dabFlow(flow, step / (2 * r)),
      ink: ink ? inkAt(s, this.o.size, ink.load, ink.depletion) : 1,
      map: map && tipFor(map, 2 * r),
      final,
    })
  }

  /** whether (dx, dy) turns more than about 18° from the direction stored at way offset `at` */
  private turns(at: number, dx: number, dy: number): boolean {
    const px = this.way[at + 4]!
    const py = this.way[at + 5]!
    return !Number.isNaN(px) && px * dx + py * dy < 0.95
  }

  /** the dab distance: the tip's reach from its centre along the way's direction (dx, dy), times the share */
  private spacing(r: number, c: number, s: number, dx: number, dy: number): number {
    // a bitmap tip's spacing is its own share of the reach's diameter, at least half a pixel
    const share = this.bitmap ? 2 * TIP_SPACING[this.bitmap] : this.share
    const least = this.bitmap ? 0.5 : 1
    if (this.plain) return Math.max(least, r * share)
    // no direction yet: the tip's shortest reach
    const b = this.minor(r)
    if (Number.isNaN(dx)) return Math.max(least, b * share)
    const u = (dx * c + dy * s) / r
    const v = (dy * c - dx * s) / b
    return Math.max(least, share / Math.sqrt(u * u + v * v))
  }

  /** the tip's short half-axis: never under 0.75 px, so a thin tip still covers a pixel's centre */
  private minor(r: number): number {
    return Math.max(0.75, r * this.tip.roundness)
  }

  /** the bristles' strengths for a stroke from its seed: some dry, the rest of uneven strength */
  private lay(): void {
    const count = Math.min(48, Math.max(4, Math.round(this.o.size / 3)))
    this.bristles = new Float32Array(count)
    for (let k = 0; k < count; k++) {
      const h = hash(this.seed, k) / 0x100000000
      this.bristles[k] = h < 0.2 ? 0.06 : 0.4 + 0.6 * ((h - 0.2) / 0.8)
    }
  }

  /**
   * the tip's strength at (dx, dy) from its centre, radius r, long axis at (c, s), hardness
   * `hard`: 0 outside, 1 inside the hard core, falling off to the edge; a bitmap tip's mask
   * value where `map` is given
   */
  private cover(
    dx: number,
    dy: number,
    r: number,
    c: number,
    s: number,
    hard: number,
    map: GrayMap | null = null,
  ): number {
    let d: number
    let streak = 1
    if (this.plain) d = Math.hypot(dx, dy) / r
    else {
      const u = (dx * c + dy * s) / r
      const v = (dy * c - dx * s) / this.minor(r)
      if (map) return sampleTip(map, u, v)
      if (this.tip.shape === 'round') d = Math.sqrt(u * u + v * v)
      else {
        // a rectangle with rounded corners: the 4-norm
        const u2 = u * u
        const v2 = v * v
        d = Math.sqrt(Math.sqrt(u2 * u2 + v2 * v2))
        if (this.bristles && d < 1) streak = this.streak(u)
      }
    }
    if (d >= 1) return 0
    return (d <= hard ? 1 : (1 - d) / (1 - hard)) * streak
  }

  /** the bristles' strength at u (−1 to 1 along the long axis), smooth between bristles */
  private streak(u: number): number {
    const b = this.bristles!
    const t = Math.min(b.length - 1, Math.max(0, ((u + 1) / 2) * b.length - 0.5))
    const k = Math.floor(t)
    const f = t - k
    const e = f * f * (3 - 2 * f)
    return b[k]! + (b[Math.min(b.length - 1, k + 1)]! - b[k]!) * e
  }

  /** a dab at (cx, cy) of radius r, the tip's long axis along (ca, sa) */
  private dab(cx: number, cy: number, r: number, ca: number, sa: number, look: DabLook): void {
    const { width, height, data } = this.target
    const { plain } = this
    // the tip's box: a rectangle of its axes turned by its angle holds every tip
    const b = plain ? r : this.minor(r)
    const ex = plain ? r : r * Math.abs(ca) + b * Math.abs(sa)
    const ey = plain ? r : r * Math.abs(sa) + b * Math.abs(ca)
    const x0 = Math.max(0, Math.floor(cx - ex))
    const y0 = Math.max(0, Math.floor(cy - ey))
    const x1 = Math.min(width, Math.ceil(cx + ex) + 1)
    const y1 = Math.min(height, Math.ceil(cy + ey) + 1)
    if (x0 >= x1 || y0 >= y1) return
    this.edit.touch(x0, y0, x1, y1)
    this.box = [
      Math.min(this.box[0], x0),
      Math.min(this.box[1], y0),
      Math.max(this.box[2], x1),
      Math.max(this.box[3], y1),
    ]
    const { mode, opacity, color, mask } = this.o
    const hard = Math.min(0.99, Math.max(0, this.o.hardness))
    const filter = mode === 'filter' ? this.o.filter! : null
    filter?.start?.(x0, y0, x1, y1)
    let under: Float32Array | null = null
    if (mode === 'smudge') {
      // the picture under the carried colour's cells, sampled at their sub-pixel places
      const side = this.carrySide
      const h = side / 2 - 0.5
      under = this.under!
      for (let j = 0; j < side; j++)
        for (let i = 0; i < side; i++)
          bilinear(
            data,
            width,
            height,
            cx - h + i - 0.5,
            cy - h + j - 0.5,
            under,
            (j * side + i) * 4,
          )
      if (!this.carry) {
        // the first dab picks up the colour under it (or, finger painting, the foreground colour)
        this.carry = under.slice()
        if (!(this.o.finger ?? smudgeFeel.finger)) return
        this.carry = new Float32Array(under.length)
        for (let k = 0; k < under.length; k += 4) this.carry.set([...color, 255], k)
      }
    }
    const paints = mode === 'brush' || mode === 'eraser'
    const paper = paints && this.o.grain ? (this.o.paper ?? null) : null
    const grain = this.o.grain ?? 0
    const { map, ink, flow } = look
    const hairs = map && this.hairs
    const inks = mode === 'brush' && !!this.o.ink
    const dirX = Number.isNaN(look.dx) ? 0 : look.dx
    const dirY = Number.isNaN(look.dy) ? 0 : look.dy
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const ox = x + 0.5 - cx
        const oy = y + 0.5 - cy
        let cov: number
        let tooth = grain
        if (plain) {
          const d = Math.hypot(ox, oy) / r
          if (d >= 1) continue
          cov = d <= hard ? 1 : (1 - d) / (1 - hard)
          if (inks) cov = inkDeposit(cov, ink)
        } else if (hairs) {
          // the pixel's own place along the way, so overlapping dabs read the hairs alike
          const along = look.s + ox * dirX + oy * dirY
          const left = !look.final ? Infinity : this.travelled ? this.travelled - along : NaN
          const o = this.o.ink
          const inkHere =
            mode === 'brush' && o ? inkAt(Math.max(0, along), this.o.size, o.load, o.depletion) : 1
          cov = hairs.deposit(
            map,
            (ox * ca + oy * sa) / r,
            (oy * ca - ox * sa) / this.minor(r),
            along,
            left,
            inkHere,
          )
          tooth = grain * Bristles.grain(inkHere)
        } else {
          cov = this.cover(ox, oy, r, ca, sa, hard, map)
          if (inks) cov = inkDeposit(cov, ink)
        }
        if (cov <= 0) continue
        if (paper) cov = grainCoverage(cov, sampleGrain(paper, x + 0.5, y + 0.5, 1), tooth)
        const p = y * width + x
        if (mask) cov *= mask[p]! / 255
        if (cov <= 0) continue
        if (filter) {
          filter.pixel(p, x, y, cov * opacity)
          continue
        }
        const i = p * 4
        if (under) {
          // the carried colour at this pixel's sub-pixel place
          const side = this.carrySide
          const h = side / 2 - 0.5
          bilinear(this.carry!, side, side, x + 0.5 - cx + h, y + 0.5 - cy + h, this.mix, 0)
          const s = Math.min(1, Math.max(0, this.o.strength ?? 0.6)) * cov
          for (let c = 0; c < 4; c++) data[i + c] = data[i + c]! + (this.mix[c]! - data[i + c]!) * s
          continue
        }
        // whole 255ths, as the brush before flow laid them, so flow 100 % paints as it did
        const at = (y >> 6) * this.cellsX + (x >> 6)
        const cell = (this.cells[at] ??= new Uint16Array(4096))
        const q = ((y & 63) << 6) | (x & 63)
        const was = cell[q]!
        const now = Math.round(depositToward(was, Math.round(cov * 255) * 257, flow))
        if (now <= was) continue
        cell[q] = now
        const a = (now / FULL) * opacity
        const px = this.px
        this.edit.original(x, y, px)
        if (mode === 'eraser') {
          data[i] = px[0]!
          data[i + 1] = px[1]!
          data[i + 2] = px[2]!
          data[i + 3] = px[3]! * (1 - a)
        } else {
          const da = px[3]! / 255
          const oa = a + da * (1 - a)
          for (let c = 0; c < 3; c++) data[i + c] = (color[c]! * a + px[c]! * da * (1 - a)) / oa
          data[i + 3] = oa * 255
        }
      }
    if (!under) return
    // the carried colour takes up what was under it, as much as the dab did not leave behind
    const carry = this.carry!
    const side = this.carrySide
    const h = side / 2 - 0.5
    const s = Math.min(1, Math.max(0, this.o.strength ?? 0.6))
    for (let j = 0; j < side; j++)
      for (let i = 0; i < side; i++) {
        const cov = this.cover(i - h, j - h, r, ca, sa, hard, map)
        if (!cov) continue
        const k = s * cov
        for (let c = (j * side + i) * 4, e = c + 4; c < e; c++)
          carry[c] = carry[c]! + (under[c]! - carry[c]!) * (1 - k)
      }
  }

  private carrySide = 0
  /** the smudge's sample of the picture under a dab, reused from dab to dab */
  private under: Float32Array | null = null
  private mix = new Float32Array(4)
}

/** the colour at (x, y) of a `width` × `height` RGBA buffer, bilinear and clamped to its edges, into `out` at `at` */
export function bilinear(
  src: ArrayLike<number>,
  width: number,
  height: number,
  x: number,
  y: number,
  out: Float32Array,
  at: number,
): void {
  x = Math.min(width - 1, Math.max(0, x))
  y = Math.min(height - 1, Math.max(0, y))
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  const a = (y0 * width + x0) * 4
  const b = (y0 * width + Math.min(width - 1, x0 + 1)) * 4
  const c = (Math.min(height - 1, y0 + 1) * width + x0) * 4
  const d = (Math.min(height - 1, y0 + 1) * width + Math.min(width - 1, x0 + 1)) * 4
  for (let k = 0; k < 4; k++) {
    const top = src[a + k]! + (src[b + k]! - src[a + k]!) * fx
    out[at + k] = top + (src[c + k]! + (src[d + k]! - src[c + k]!) * fx - top) * fy
  }
}
