// SPDX-License-Identifier: Apache-2.0
// Brush, eraser and smudge (docs/spec/image-editor.md, Tools; Brush tip and taper): dabs of
// the tip a quarter of the size apart along a smoothed path, laid by distance along the way;
// a pen's pressure and the taper scale the size. A stroke never
// paints a pixel twice over (its coverage is the most any dab gave it), so opacity holds
// along overlapping dabs. The selection mask limits every dab. The brush-like paint tools
// (blur, sharpen, dodge, burn) use the same dabs with a filter of their own.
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
}

export type TipShape = 'round' | 'flat' | 'bristle'
export const TIP_SHAPES: readonly TipShape[] = ['round', 'flat', 'bristle']

/** the brush tip (docs/spec/image-editor.md, Tools › Brush tip and taper) */
export interface Tip {
  shape: TipShape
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

/** what changes along a stroke (Tools › Brush tip and taper); px of way */
export interface Dynamics {
  taperStart: number
  taperEnd: number
}
export const DYNAMICS: Readonly<Dynamics> = { taperStart: 0, taperEnd: 0 }

/** fields of the stroke's way buffer (Stroke.way): x, y, radius, distance, direction x, y */
const F = 6

/** a whole number from 0 to 2³² − 1 for `k` under `seed` (a bristle's strength) */
function hash(seed: number, k: number): number {
  let h = Math.imul(seed ^ Math.imul(k + 1, 0x9e3779b1), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}

/** dab radius for a size and a pen pressure (0–1; 1 for a mouse) */
export function dabRadius(size: number, pressure = 1): number {
  return Math.max(0.5, (size / 2) * (0.2 + 0.8 * Math.min(1, Math.max(0, pressure))))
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

/**
 * A stroke of the brush, eraser, smudge or a brush-like tool. The pen's points join a way
 * (`way`, from the segment the next dab lies on); `march` lays dabs along it by distance,
 * each `spacing` of the tip's reach along the way after the last. Taper end holds the last
 * `taperEnd` px of way back until `finish`, when the stroke's length is known.
 */
export class Stroke {
  private coverage: Uint8Array
  private carry: Float32Array | null = null
  private px = [0, 0, 0, 0]
  /** the box the stroke has painted, [x0, y0, x1, y1) */
  box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
  private readonly tip: Tip
  private readonly dyn: Dynamics
  /** a round tip: the circle of the tools before tips (and its speed) */
  private readonly plain: boolean
  private readonly cos: number
  private readonly sin: number
  /** the bristles' strengths across the tip's long axis, from the first point */
  private bristles: Float32Array | null = null
  /** dabs a quarter of the size apart, the smudge's an eighth */
  private readonly share: number
  private way: number[] = []
  /** the way so far, px */
  private travelled = 0
  /** the distance of the next dab */
  private next = 0
  private lifted = false
  private dirX = NaN
  private dirY = NaN

  constructor(
    private target: Pixels,
    private edit: Pick<TileEdit, 'touch' | 'original'>,
    private o: PaintOptions,
  ) {
    this.coverage = new Uint8Array(
      o.mode === 'brush' || o.mode === 'eraser' ? target.width * target.height : 0,
    )
    const tip = { ...TIP, ...o.tip }
    tip.roundness = Math.min(1, Math.max(0.01, tip.roundness))
    this.tip = tip
    this.dyn = { ...DYNAMICS, ...o.dynamics }
    this.plain = tip.shape === 'round' && tip.roundness === 1
    this.cos = Math.cos((tip.angle * Math.PI) / 180)
    this.sin = Math.sin((tip.angle * Math.PI) / 180)
    this.share = o.mode === 'smudge' ? 0.25 : 0.5
    // the carried colour's cells cover the largest dab, whatever the first one's size, and a
    // turned flat tip's corners (√2 of the radius)
    if (o.mode === 'smudge') {
      const reach = dabRadius(o.size) * (this.plain ? 1 : Math.SQRT2)
      this.carrySide = Math.ceil(2 * reach + 2)
      this.under = new Float32Array(this.carrySide * this.carrySide * 4)
    }
  }

  /** lifts the pen: the next point starts a new run of dabs (no line from the last one), the coverage kept */
  lift(): void {
    this.lifted = true
  }

  /** continues the stroke to (x, y) with a pressure */
  to(x: number, y: number, pressure = 1): void {
    const r = dabRadius(this.o.size, pressure)
    const way = this.way
    if (!way.length) {
      if (!this.bristles && this.tip.shape === 'bristle') this.lay(x, y)
      way.push(x, y, r, this.travelled, NaN, NaN)
    } else {
      const n = way.length - F
      const dx = x - way[n]!
      const dy = y - way[n + 1]!
      const len = Math.hypot(dx, dy)
      if (this.lifted) {
        // a jump: no way between, no distance; the new run starts with a dab and its own direction
        this.dirX = this.dirY = NaN
        way.push(x, y, r, this.travelled, NaN, NaN)
        this.next = Math.min(this.next, this.travelled)
      } else {
        if (!len) return
        this.travelled += len
        // the direction follows the way over about a radius, so a hand's jitter does not shake the tip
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
        way.push(x, y, r, this.travelled, this.dirX, this.dirY)
      }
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
    const limit = final ? this.travelled : this.travelled - taperEnd
    const follows = this.tip.angleFollowsStroke
    let i = 0
    while (this.next <= limit + 1e-9) {
      const s = this.next
      let x: number, y: number, r: number, dx: number, dy: number
      if (n === 1) {
        // a following tip has no direction before the first move
        if (follows && !final) break
        ;[x, y, r] = way as [number, number, number]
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
        r = way[a + 2]! + (way[b + 2]! - way[a + 2]!) * t
        dx = way[b + 4]!
        dy = way[b + 5]!
      }
      let f = 1
      if (taperStart > 0) f = Math.min(f, s / taperStart)
      if (taperEnd > 0) f = Math.min(f, (this.travelled - s) / taperEnd)
      r = Math.max(0.5, r * Math.max(0, f))
      let c = this.cos
      let sn = this.sin
      if (follows && !Number.isNaN(dx)) {
        c = dx * this.cos - dy * this.sin
        sn = dy * this.cos + dx * this.sin
      }
      this.dab(x, y, r, c, sn)
      this.next = s + this.spacing(r, c, sn, dx, dy)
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

  /** whether (dx, dy) turns more than about 18° from the direction stored at way offset `at` */
  private turns(at: number, dx: number, dy: number): boolean {
    const px = this.way[at + 4]!
    const py = this.way[at + 5]!
    return !Number.isNaN(px) && px * dx + py * dy < 0.95
  }

  /** the tip's reach from its centre along the way's direction (dx, dy), times the share */
  private spacing(r: number, c: number, s: number, dx: number, dy: number): number {
    if (this.plain) return Math.max(1, r * this.share)
    // no direction yet: the tip's shortest reach
    const b = this.minor(r)
    if (Number.isNaN(dx)) return Math.max(1, b * this.share)
    const u = (dx * c + dy * s) / r
    const v = (dy * c - dx * s) / b
    return Math.max(1, this.share / Math.sqrt(u * u + v * v))
  }

  /** the tip's short half-axis: never under 0.75 px, so a thin tip still covers a pixel's centre */
  private minor(r: number): number {
    return Math.max(0.75, r * this.tip.roundness)
  }

  /** the bristles' strengths for a stroke from (x, y): some dry, the rest of uneven strength */
  private lay(x: number, y: number): void {
    const count = Math.min(48, Math.max(4, Math.round(this.o.size / 3)))
    const seed = hash(Math.round(x) * 7919, Math.round(y))
    this.bristles = new Float32Array(count)
    for (let k = 0; k < count; k++) {
      const h = hash(seed, k) / 0x100000000
      this.bristles[k] = h < 0.2 ? 0.06 : 0.4 + 0.6 * ((h - 0.2) / 0.8)
    }
  }

  /**
   * the tip's strength at (dx, dy) from its centre, radius r, long axis at (c, s), hardness
   * `hard`: 0 outside, 1 inside the hard core, falling off to the edge
   */
  private cover(dx: number, dy: number, r: number, c: number, s: number, hard: number): number {
    let d: number
    let streak = 1
    if (this.plain) d = Math.hypot(dx, dy) / r
    else {
      const u = (dx * c + dy * s) / r
      const v = (dy * c - dx * s) / this.minor(r)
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
  private dab(cx: number, cy: number, r: number, ca: number, sa: number): void {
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
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        let cov: number
        if (plain) {
          const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r
          if (d >= 1) continue
          cov = d <= hard ? 1 : (1 - d) / (1 - hard)
        } else cov = this.cover(x + 0.5 - cx, y + 0.5 - cy, r, ca, sa, hard)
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
        const c8 = Math.round(cov * 255)
        if (c8 <= this.coverage[p]!) continue
        this.coverage[p] = c8
        const a = (c8 / 255) * opacity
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
        const cov = this.cover(i - h, j - h, r, ca, sa, hard)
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
function bilinear(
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
