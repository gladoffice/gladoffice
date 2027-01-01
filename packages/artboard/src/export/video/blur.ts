// SPDX-License-Identifier: Apache-2.0
// Motion blur for the video export (docs/spec/motion/film-post.md, 11.2): the frame's scene
// sampled again at the shutter's open and close; a run of layers that move together (a
// camera group and what is in it, or one layer) and travel 2 output px or more is drawn
// once and averaged over copies moved along the shutter (`DrawOp.trail`), about one every
// 2 px, capped. Still and slow layers, opted-out ones, blended ones and layers the player
// draws (`sampled`) are drawn once, as without blur. Pure: draw.ts paints the trails.
import {
  IDENTITY,
  applyMat as apply,
  invert,
  mul,
  type DrawOp,
  type Mat,
  type PageDraw,
} from './scene'
import { shared } from './nest'

/** under this many output px of travel a layer is not blurred */
const MIN_TRAVEL = 2
/** about one sample per this many output px of travel */
const SAMPLE_STEP = 2
/** samples further apart than this (output px) are merged by a soft blur of half the gap */
const SMEAR_GAP = 4
/**
 * the most output px the copies of a frame's runs may cover together where a move turns or
 * scales (each copy is resampled): two 1080p frames, for one big mover or many small ones
 * alike (`share`); a move that only slides is copied at whole pixels, which costs next to
 * nothing, and keeps every sample
 */
const COPY_BUDGET = 2 * 1920 * 1080

export interface BlurOptions {
  /** ms the shutter is open, centred on the frame's time */
  open: number
  /** the most samples a layer takes */
  samples: number
}

/** what the blur needs to know of a page's layers */
export interface BlurLayers {
  /** the layer's picture, page px (none: not blurred) */
  rect(page: number, layer: number): { x: number; y: number; w: number; h: number } | undefined
  /** an opted-out element's layer (ElementBase.motionBlur false) */
  still(page: number, layer: number): boolean
  /** page px → output px */
  scale(page: number): number
  /** the page's size, page px */
  size(page: number): [number, number]
}

/** how many samples a layer travelling `px` output px takes (0: drawn once) */
export function sampleCount(px: number, cap: number): number {
  if (!(px >= MIN_TRAVEL)) return 0
  return Math.max(2, Math.min(cap, Math.ceil(px / SAMPLE_STEP) + 1))
}

/** where a layer's picture's corners sit under `m`, page px */
function corners(rect: { x: number; y: number; w: number; h: number }, m: Mat) {
  return (
    [
      [rect.x, rect.y],
      [rect.x + rect.w, rect.y],
      [rect.x, rect.y + rect.h],
      [rect.x + rect.w, rect.y + rect.h],
    ] as const
  ).map(([x, y]) => apply(m, x, y))
}

/** how far `a` and `b` move the points `pts` apart, at most (page px) */
function apart(a: Mat, b: Mat, pts: [number, number][]): number {
  let most = 0
  for (const [x, y] of pts) {
    const [ax, ay] = apply(a, x, y)
    const [bx, by] = apply(b, x, y)
    most = Math.max(most, Math.hypot(bx - ax, by - ay))
  }
  return most
}

/** whether a move only slides (no turn, no scale) */
export const slides = (m: Mat) =>
  Math.abs(m[0] - 1) < 1e-6 &&
  Math.abs(m[1]) < 1e-6 &&
  Math.abs(m[2]) < 1e-6 &&
  Math.abs(m[3] - 1) < 1e-6

const lerp = (a: Mat, b: Mat, k: number): Mat => a.map((v, i) => v + (b[i]! - v) * k) as Mat

/** one op's move across the shutter: page px → page px at its open and its close */
interface Move {
  open: Mat
  close: Mat
  /** its picture's corners at the frame's moment, page px */
  pts: [number, number][]
}

/** a run to blur: how many copies it would take, and the output px each covers (0: it slides) */
interface Run {
  op: DrawOp
  /** its ops */
  count: number
  move: Move
  /** output px it travels */
  travel: number
  copies: number
  area: number
}

/**
 * Shares COPY_BUDGET among a frame's turning and scaling runs: two copies each, whatever they
 * cost (a part left sharp beside one blurred by the same camera shows), and what is left in
 * equal parts, so that the small ones keep all their copies and the big ones pay
 */
function share(runs: Run[]): void {
  const extra = (r: Run) => (r.copies - 2) * r.area
  const turning = runs.filter((r) => r.area > 0).sort((a, b) => extra(a) - extra(b))
  let left = COPY_BUDGET - turning.reduce((sum, r) => sum + 2 * r.area, 0)
  turning.forEach((r, i) => {
    const part = Math.max(0, left) / (turning.length - i)
    r.copies = Math.min(r.copies, 2 + Math.floor(part / r.area))
    left -= extra(r)
  })
}

/**
 * Sets `trail` on the first op of each run of consecutive ops of `scene` (the frame at `t`
 * ms) that move together while the shutter is open, fast enough to show it: a camera group
 * and everything in it are one run, drawn once and copied along the move (draw.ts). `at` is
 * the scene at another moment (null: not ready, the frame's own ops stand in). The motion
 * between the shutter's open, the frame and its close is taken as straight lines, so the
 * timeline is sampled twice a frame however many copies are drawn. Returns how many runs are
 * blurred.
 */
export function blurScene(
  scene: PageDraw[],
  t: number,
  opts: BlurOptions,
  at: (t: number) => PageDraw[] | null,
  layers: BlurLayers,
): number {
  if (opts.open <= 0) return 0
  const before = at(t - opts.open / 2)
  const after = at(t + opts.open / 2)
  const runs: Run[] = []
  const parts = scene.flatMap((draw) => (draw.over ? [draw, { ...draw, ops: draw.over }] : [draw]))
  for (const draw of parts) {
    const scale = layers.scale(draw.page)
    const pageOf = (s: PageDraw[] | null) => s?.find((d) => d.page === draw.page)
    const open = pageOf(before)
    const close = pageOf(after)
    /** the op's move across the shutter, or null: not blurred (drawn as it is) */
    const moveOf = (op: DrawOp): Move | null => {
      if (op.sample !== undefined || op.deep !== undefined) return null
      if (op.blend || op.groups?.some((g) => g.blend)) return null
      if (layers.still(draw.page, op.layer)) return null
      const rect = layers.rect(draw.page, op.layer)
      const m = op.matrix
      if (!rect || Math.abs(m[0] * m[3] - m[1] * m[2]) < 1e-6) return null
      const back = invert(m)
      // an op not drawn at an end (an entrance starting), or drawn there by the player, whose
      // op has no matrix, stays where the frame has it
      const end = (p: PageDraw | undefined) => {
        const same = (x: DrawOp) => x.layer === op.layer
        const o = p?.ops.find(same) ?? p?.over?.find(same)
        return o && o.sample === undefined ? mul(o.matrix, back) : IDENTITY
      }
      return { open: end(open), close: end(close), pts: corners(rect, m) }
    }
    const ops = draw.ops
    for (let i = 0; i < ops.length;) {
      const first = moveOf(ops[i]!)
      // in output px: the relative moves scale as the page does
      const px = first ? apart(first.open, first.close, first.pts) * scale : 0
      const n = sampleCount(px, opts.samples)
      if (!first || !n) {
        i++
        continue
      }
      // the ops after it that move the same way (within 1 output px at both ends) join it
      let j = i + 1
      let most = px
      // (a run that starts inside a group drawn as one ends with it: draw.ts)
      const within = shared(ops[i - 1], ops[i])
      for (; j < ops.length; j++) {
        const m = moveOf(ops[j]!)
        if (!m || shared(ops[i], ops[j]) < within) break
        const off = Math.max(apart(m.open, first.open, m.pts), apart(m.close, first.close, m.pts))
        if (off * scale >= 1) break
        most = Math.max(most, apart(m.open, m.close, m.pts) * scale)
      }
      // and one that started before a group takes all of it or none
      while (shared(ops[j - 1], ops[j]) > shared(ops[i], ops[j - 1])) j--
      let area = 0
      if (!slides(first.open) || !slides(first.close)) {
        // the copies are resampled: the run's box counts
        const [pw, ph] = layers.size(draw.page)
        let x0 = pw
        let y0 = ph
        let x1 = 0
        let y1 = 0
        for (let k = i; k < j; k++)
          for (const [x, y] of moveOf(ops[k]!)!.pts) {
            x0 = Math.min(x0, x)
            y0 = Math.min(y0, y)
            x1 = Math.max(x1, x)
            y1 = Math.max(y1, y)
          }
        area =
          Math.max(0, Math.min(pw, x1) - Math.max(0, x0)) *
          Math.max(0, Math.min(ph, y1) - Math.max(0, y0)) *
          scale *
          scale
      }
      const copies = sampleCount(most, opts.samples)
      runs.push({ op: ops[i]!, count: j - i, move: first, travel: most, copies, area })
      i = j
    }
  }
  share(runs)
  for (const { op, count, move, travel, copies } of runs) {
    // straight from the open to the frame's moment, then on to the close
    const moves = Array.from({ length: copies }, (_, k) => {
      const s = (k + 0.5) / copies
      return s < 0.5 ? lerp(move.open, IDENTITY, s * 2) : lerp(IDENTITY, move.close, s * 2 - 1)
    })
    const gap = travel / copies
    op.trail = { count, moves, ...(gap > SMEAR_GAP ? { smear: gap / 2 } : {}) }
  }
  return runs.length
}
