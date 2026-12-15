// SPDX-License-Identifier: Apache-2.0
// The stroke engine of the brush, eraser, smudge and the brush-like paint tools (docs/spec/
// image-editor.md, Tools; Brush tip and taper; Brush engine): dabs of the tip laid by distance
// along a smoothed path, a quarter of the size apart (a bitmap tip's own spacing, a wet
// brush's an eighth); a pen's pressure scales the size and the flow through their curves, the
// taper the size, and a seed jitters each dab. Each dab's coverage of a pixel (the tip, the
// ink left and the paper's grain) is a ceiling the pixel's coverage moves up to by the dab's
// flow, never past, so opacity holds along overlapping dabs; a wet brush hands each dab to
// the wet media (./brush/wet.ts) instead. The selection mask limits every dab. Apart from
// ./paint.ts, which the editor's first open carries, so this loads with the long actions and
// a stroke pressed before it has arrived waits for it (Brush engine › Loading).
import { Bristles, BRISTLE_TIPS } from './brush/bristles'
import { pressureCurve, pressureFromSpeed } from './brush/curve'
import { grainCoverage, sampleGrain, sampleTip, tipFor, type GrayMap } from './brush/grain'
import { TIP_SPACING, isTipId, type TipId } from './brush/ids'
import { dabFlow, depositToward, inkAt, inkDeposit } from './brush/ink'
import { jitter, pickVariant } from './brush/random'
import { Wash, WetMix, bilinear, wetKind } from './brush/wet'
import type { TileEdit } from './history'
import { smudgeFeel, type Dynamics, type PaintOptions, type Tip, type TipShape } from './paint'
import type { Pixels } from './pixels'

export const TIP_SHAPES: readonly TipShape[] = ['round', 'flat', 'bristle']

const TIP: Readonly<Tip> = {
  shape: 'round',
  roundness: 1,
  angle: 0,
  angleFollowsStroke: false,
}

const DYNAMICS: Readonly<Dynamics> = {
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

/** what one dab lays besides its place, radius and tip angle */
interface DabLook {
  /** its distance along the way and the way's direction there (NaN: none yet) */
  s: number
  dx: number
  dy: number
  /** its share of the flow (dabFlow), and the flow itself (a wet brush's) */
  flow: number
  rawFlow: number
  /** the ink left at its distance */
  ink: number
  /** the bitmap tip's map for it (a variant, the size's copy), or null */
  map: GrayMap | null
  /** the stroke's end is known: the pixel's way left to it counts (Bristles) */
  final: boolean
}

/** the dab a wet brush's cover reads (Stroke.wetCover) */
interface WetDab {
  cx: number
  cy: number
  r: number
  c: number
  s: number
  look: DabLook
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
  /** dabs a quarter of the size apart, the smudge's and a wet brush's an eighth (as a share of the radius) */
  private readonly share: number
  private readonly jitters: boolean
  /** a wet brush's medium (Brush engine › Wet media), else null */
  private readonly wet: WetMix | Wash | null = null
  private wetDab: WetDab | null = null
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
  private finished = false

  constructor(
    private target: Pixels,
    private edit: Pick<TileEdit, 'touch' | 'original'> & Partial<Pick<TileEdit, 'originalRow'>>,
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
    const kind = o.mode === 'brush' && o.wet ? wetKind(o.wet) : null
    this.share = o.mode === 'smudge' || kind ? 0.25 : 0.5
    this.jitters = !!(this.dyn.scatter || this.dyn.sizeJitter || this.dyn.angleJitter)
    this.seed = o.seed ?? NaN
    // the carried colour's cells cover the largest dab, whatever the first one's size, and a
    // turned flat tip's corners (√2 of the radius)
    if (o.mode === 'smudge') {
      const reach = Math.max(0.5, o.size / 2) * (this.plain ? 1 : Math.SQRT2)
      this.carrySide = Math.ceil(2 * reach + 2)
      this.under = new Float32Array(this.carrySide * this.carrySide * 4)
    }
    if (kind) {
      const wet = o.wet!
      const common = {
        color: o.color,
        size: o.size,
        opacity: o.opacity,
        hardness: o.hardness,
        cover: this.wetCover,
        mask: o.mask ?? null,
        touch: (x0: number, y0: number, x1: number, y1: number) => edit.touch(x0, y0, x1, y1),
      }
      const original = edit.originalRow
        ? (x0: number, x1: number, y: number, out: Uint8ClampedArray) =>
            edit.originalRow!(x0, x1, y, out)
        : undefined
      this.wet =
        kind === 'wash'
          ? new Wash(
              target,
              {
                ...common,
                edgeDarkening: wet.edgeDarkening,
                granulation: wet.granulation,
                grain: wet.grain ?? null,
              },
              original,
            )
          : new WetMix(
              target,
              {
                ...common,
                // the reservoir holds a turned tip's corners, as the smudge's cells
                size: o.size * (this.plain ? 1 : Math.SQRT2),
                pickup: wet.pickup,
                wetness: wet.wetness,
              },
              original,
            )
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
      if (!this.hairs && !this.wet && this.bitmap && BRISTLE_TIPS.has(this.bitmap))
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

  /** ends the stroke: the held-back tail of a taper end, or a following tip's dab that never moved; a wash dries */
  finish(): void {
    this.march(true)
    if (this.finished) return
    this.finished = true
    if (this.wet instanceof Wash) this.wet.finish()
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
      // the way's own direction here: the step follows it, the tip the smoothed one
      let wx = NaN
      let wy = NaN
      if (n === 1) {
        // a following tip has no direction before the first move; hairs do not know yet
        // whether the press is a click (printed whole) or a stroke's start (ramped in)
        if ((follows || this.hairs) && !final) break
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
        if (run > 0) {
          wx = (way[b]! - way[a]!) / run
          wy = (way[b + 1]! - way[a + 1]!) / run
        }
        p = way[a + 2]! + (way[b + 2]! - way[a + 2]!) * t
        dx = way[b + 4]!
        dy = way[b + 5]!
        // the direction turns along the segment, not at its start: a following bitmap tip
        // turned a step at every pen point leaves its hairs' ends as a tick a point apart
        const ax = way[a + 4]!
        const ay = way[a + 5]!
        if (!Number.isNaN(ax) && t < 1 && ax * dx + ay * dy > 0) {
          const mx = ax + (dx - ax) * t
          const my = ay + (dy - ay) * t
          const m = Math.hypot(mx, my)
          dx = mx / m
          dy = my / m
        }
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
      // a thin tip turned to the smoothed direction past a sharp corner would be spaced
      // along its long axis while it travels across it: gaps
      const step = this.spacing(r, c, sn, Number.isNaN(wx) ? dx : wx, Number.isNaN(wx) ? dy : wy)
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
      rawFlow: flow,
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
    // a bitmap tip's spacing is its own share of the reach's diameter, at least half a pixel;
    // a wet brush's an eighth of the size, or its bitmap tip's if closer: further apart, a
    // hair mask's streaks show each dab (Brush engine › Wet media)
    const bitmap = this.bitmap
    const own = bitmap ? 2 * TIP_SPACING[bitmap] : this.share
    const share = this.wet ? Math.min(own, this.share) : own
    const least = bitmap ? 0.5 : 1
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

  /**
   * a wet brush's coverage at (dx, dy) from the dab's centre (WetMix and Wash call it with
   * the dab `wetDab` names): the tip, the ink left, the paper's grain and the flow, as the
   * plain brush's dab reads them
   */
  private readonly wetCover = (dx: number, dy: number, _r = 0, px = 0, py = 0): number => {
    const d = this.wetDab!
    const { look } = d
    let cov = this.cover(dx, dy, d.r, d.c, d.s, this.hard(), look.map)
    if (cov <= 0) return 0
    if (this.wet instanceof Wash) {
      // a wash floods its tip's shape: flat inside the half-strength outline, the tip's
      // mottle and the paper's tooth gone (its paper shows by granulation), so the drying
      // edge darkens the rim and not every fleck of the mask (Brush engine › Wet media)
      cov = Math.min(1, 2 * cov)
      if (this.o.ink) cov = inkDeposit(cov, look.ink)
      return cov * look.rawFlow
    }
    if (this.o.ink) cov = inkDeposit(cov, look.ink)
    const paper = this.o.grain ? (this.o.paper ?? null) : null
    if (paper)
      cov = grainCoverage(cov, sampleGrain(paper, d.cx + px + dx, d.cy + py + dy, 1), this.o.grain!)
    return cov * look.rawFlow
  }

  private hard(): number {
    return Math.min(0.99, Math.max(0, this.o.hardness))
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
    if (this.wet) {
      this.wetDab = { cx, cy, r, c: ca, s: sa, look }
      // the wet media's box is a square of this radius: it holds the turned tip's box
      const reach = Math.max(ex, ey)
      if (this.wet instanceof WetMix) this.wet.dab(cx, cy, reach, r)
      else this.wet.dab(cx, cy, reach)
      return
    }
    const { mode, opacity, color, mask } = this.o
    const hard = this.hard()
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
