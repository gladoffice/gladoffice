// SPDX-License-Identifier: Apache-2.0
// The paint tools' smoothing and the stroke's options (docs/spec/image-editor.md, Tools;
// Brush tip and taper; Brush engine): what the editor's first open needs. The stroke engine
// itself (./stroke.ts) loads with the long actions (Brush engine › Loading).
import { pressureCurve, type PressureShape } from './brush/curve'
import type { GrayMap } from './brush/grain'
import type { TipId } from './brush/ids'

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

export interface PaintOptions {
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
  /**
   * brush: the wet media, 0–1 each (Brush engine › Wet media), and the paper a wash
   * granulates on (null on Smooth paper)
   */
  wet?: {
    wetness: number
    pickup: number
    edgeDarkening: number
    granulation: number
    grain?: GrayMap | null
  }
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
