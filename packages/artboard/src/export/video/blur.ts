// SPDX-License-Identifier: Apache-2.0
// Motion blur for the video export (docs/spec/motion/film-post.md, 11.2): the frame's scene
// sampled again at the shutter's open and close; a layer whose picture travels 2 output px
// or more between them is drawn as the average of sub-frame samples (`DrawOp.trail`), about
// one every 2 px, capped. Still and slow layers, opted-out ones and layers the player draws
// (`sampled`) are drawn once, as without blur. Pure: draw.ts paints the trails.
import type { DrawOp, Mat, PageDraw } from './scene'

/** under this many output px of travel a layer is not blurred */
export const MIN_TRAVEL = 2
/** about one sample per this many output px of travel */
const SAMPLE_STEP = 2
/** samples further apart than this (output px) are merged by a soft blur of half the gap */
const SMEAR_GAP = 4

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
}

const apply = (m: Mat, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
]

/** the farthest a corner of `rect` moves from matrix `a` to `b`, in output px */
export function travel(
  a: Mat,
  b: Mat,
  rect: { x: number; y: number; w: number; h: number },
  scale: number,
): number {
  let most = 0
  for (const [x, y] of [
    [rect.x, rect.y],
    [rect.x + rect.w, rect.y],
    [rect.x, rect.y + rect.h],
    [rect.x + rect.w, rect.y + rect.h],
  ] as const) {
    const [ax, ay] = apply(a, x, y)
    const [bx, by] = apply(b, x, y)
    most = Math.max(most, Math.hypot(bx - ax, by - ay))
  }
  return most * scale
}

/** how many samples a layer travelling `px` output px takes (0: drawn once) */
export function sampleCount(px: number, cap: number): number {
  if (!(px >= MIN_TRAVEL)) return 0
  return Math.max(2, Math.min(cap, Math.ceil(px / SAMPLE_STEP) + 1))
}

/**
 * Sets `trail` on each op of `scene` (the frame at `t` ms) whose layer moves while the
 * shutter is open; `at` is the scene at another moment (null: not ready, the frame's own op
 * stands in). Returns how many layers are blurred.
 */
export function blurScene(
  scene: PageDraw[],
  t: number,
  opts: BlurOptions,
  at: (t: number) => PageDraw[] | null,
  layers: BlurLayers,
): number {
  if (opts.open <= 0) return 0
  const scenes = new Map<number, PageDraw[] | null>()
  const sceneAt = (s: number) => {
    if (!scenes.has(s)) scenes.set(s, at(s))
    return scenes.get(s)!
  }
  let blurred = 0
  for (const draw of scene)
    for (const op of draw.ops) {
      if (op.sample !== undefined || layers.still(draw.page, op.layer)) continue
      const rect = layers.rect(draw.page, op.layer)
      if (!rect) continue
      /** the op at `s`: the frame's own where its page is not on screen then; null: not drawn */
      const opAt = (s: number): DrawOp | null => {
        const page = sceneAt(s)?.find((d) => d.page === draw.page)
        return page ? (page.ops.find((o) => o.layer === op.layer) ?? null) : op
      }
      const open = opAt(t - opts.open / 2) ?? op
      const close = opAt(t + opts.open / 2) ?? op
      const px = travel(open.matrix, close.matrix, rect, layers.scale(draw.page))
      const n = sampleCount(px, opts.samples)
      if (!n) continue
      const ops: DrawOp[] = []
      for (let k = 0; k < n; k++) {
        const o = opAt(t + ((k + 0.5) / n - 0.5) * opts.open)
        if (o) ops.push(o)
      }
      const gap = px / n
      op.trail = { ops, n, ...(gap > SMEAR_GAP ? { smear: gap / 2 } : {}) }
      blurred++
    }
  return blurred
}
