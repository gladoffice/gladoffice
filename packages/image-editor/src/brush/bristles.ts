// SPDX-License-Identifier: Apache-2.0
// The hairs of a bristle bitmap tip along a stroke (docs/spec/image-editor.md, Brush engine ›
// Bristles): the mask alone, stamped dab after dab, leaves each hair a straight rail of one
// tone. Here every hair (a track across the tip) carries its own ink, its ink thins and
// thickens along the way (smooth noise), and the dry brush's gate (inkDeposit) opens gaps
// where that noise is lowest first, so the gaps start at random places and lengthen as the
// ink runs out; the tracks wander a little across the stroke, a loaded brush bridges its
// hairs with ink (rich black), and at the stroke's ends the hairs start and stop at different
// places. Everything is a hash of the stroke's seed and the pixel's distance along the way,
// so a stroke repeats exactly and overlapping dabs agree.
import { sampleTip, type GrayMap } from './grain'
import { hash01 } from './random'

export const BRISTLE_TIPS: ReadonlySet<string> = new Set([
  'bristle-round',
  'bristle-split',
  'bristle-flat',
])

/** bundles of hairs across the tip, each with its own ink: few, so a dry gap is a white streak, not a missing hair */
const TRACKS = 16
/** inkDeposit's dryness, the gate's soft step and how much a dry hair's tone pales (less than inkDeposit's: dry ink is still black) */
const DRY_BELOW = 0.75
const GATE_SOFT = 0.08
const DRY_PALE = 0.3
/** bands across the tip that wander together, and how far, as a share of the half-width */
const BANDS = 3
const WOBBLE = 0.08
/** a loaded brush's ink, above which its hairs bridge into one dark body */
const BRIDGE_FROM = 0.55

const smooth = (t: number) => t * t * (3 - 2 * t)
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

export class Bristles {
  /** each noise line's lattice values by index + 1 (the way starts at −1 lattice step at most): every pixel of every dab reads them */
  private readonly lattice = new Map<number, number[]>()

  /** smooth value noise 0–1 along `t` (a lattice step a unit) for line `line` */
  private wave(line: number, t: number): number {
    const i = Math.floor(t)
    let values = this.lattice.get(line)
    if (!values) this.lattice.set(line, (values = []))
    const a = (values[i + 1] ??= hash01(this.seed, i, line))
    const b = (values[i + 2] ??= hash01(this.seed, i + 1, line))
    return a + (b - a) * smooth(t - i)
  }

  private readonly load = new Float32Array(TRACKS + 1)
  private readonly period = new Float32Array(TRACKS + 1)
  private readonly start = new Float32Array(TRACKS + 1)
  private readonly end = new Float32Array(TRACKS + 1)

  /** the hairs of a stroke `size` px wide; its tapers give the length of its ragged ends */
  constructor(
    private readonly seed: number,
    private readonly size: number,
    taperStart: number,
    taperEnd: number,
  ) {
    for (let k = 0; k <= TRACKS; k++) {
      this.load[k] = 0.8 + 0.45 * hash01(seed, k, 20)
      // a hair's ink thins over one to a few widths of the brush, so its gaps are streaks
      this.period[k] = size * (0.8 + 2.4 * hash01(seed, k, 21))
      const h = hash01(seed, k, 22)
      this.start[k] = taperStart > 0 ? taperStart * (0.3 + 1.2 * h) : 0.15 * size * h
      this.end[k] = taperEnd * (0.3 + 1.2 * hash01(seed, k, 23))
    }
  }

  /** how much of the way before the stroke's end its hairs may stop early, px */
  static tail(taperEnd: number, size: number): number {
    return taperEnd > 0 ? 1.5 * taperEnd + size / 2 : 0
  }

  /**
   * The share of a brush's grain that shows with `ink` left: a loaded brush floods the
   * paper's tooth, a drying one skips over it (dry brush).
   */
  static grain(ink: number): number {
    return 0.3 + 0.7 * (1 - clamp01((ink - BRIDGE_FROM) / (1 - BRIDGE_FROM)))
  }

  /**
   * The deposit (0–1) of `map` at the tip's place (u, v) for a pixel `along` px down the
   * stroke and `left` px before its end (Infinity while the end is not known, NaN for a
   * click), with `ink` left
   * there (inkAt).
   */
  deposit(map: GrayMap, u: number, v: number, along: number, left: number, ink: number): number {
    // the mask is 0 past the tip's short axis, whatever the wobble along the long one
    if (v < -1 || v > 1) return 0
    const b = ((u + 1) / 2) * BANDS
    const b0 = Math.floor(b)
    const t = along / (2.5 * this.size)
    const w0 = this.wave(100 + b0, t)
    const w = w0 + (this.wave(101 + b0, t) - w0) * smooth(b - b0)
    const u2 = u + WOBBLE * (2 * w - 1)
    const m = sampleTip(map, u2, v)
    if (m <= 0) return 0
    const at = Math.min(TRACKS - 1e-6, Math.max(0, ((u2 + 1) / 2) * TRACKS - 0.5))
    const k = Math.floor(at)
    const a = this.track(k, m, along, left, ink)
    return a + (this.track(k + 1, m, along, left, ink) - a) * smooth(at - k)
  }

  private track(k: number, m: number, along: number, left: number, ink: number): number {
    const own = ink * this.load[k]!
    const wet = clamp01((own - BRIDGE_FROM) / (1 - BRIDGE_FROM))
    // a loaded hair's ink fills the gaps beside it; a drying one shows the hair itself
    const body = wet > 0 ? 1 - Math.pow(1 - m, 1 + 12 * wet * wet) : m
    const n = this.wave(32 + k, along / this.period[k]!)
    // dry (inkDeposit's dryness): the paper shows where the hair's ink and its strength are
    // lowest first, a gap that lengthens as the dryness grows; what still touches stays dark
    const dryness = Math.max(0, 1 - own / DRY_BELOW)
    const gate = dryness > 0 ? smooth(clamp01((0.8 * n + 0.2 * m - dryness) / GATE_SOFT)) : 1
    let d = body * gate * (1 - DRY_PALE * dryness) * (1 - 0.15 * (1 - n))
    // a click (a stroke that never moved, `left` NaN) has no way to ramp in: it prints whole
    if (Number.isNaN(left)) return d
    const start = this.start[k]!
    if (along < start) d *= smooth(clamp01((2 * along) / start - 1))
    const end = this.end[k]!
    if (left < end) d *= smooth(clamp01(left / end))
    return d
  }
}
