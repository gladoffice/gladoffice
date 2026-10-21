// SPDX-License-Identifier: Apache-2.0
// One video frame as data (docs/spec/editors.md, Video and animated GIF export): which
// layers of which pages are drawn, with what opacity, transform and clips, computed from
// the sampler's numbers alone. `draw.ts` paints it; the tests compare it.
import type { MotionFrame } from '../../animation/frame'
import { sampleTimeline, type ElementState } from '../../animation/sample'
import { transitionFrame } from '../../animation/transition-frame'
import type { Step, Timeline } from '../../animation/timeline'
import { videoAt, type VideoPlan } from './plan'

/** a 2D affine matrix as canvas `setTransform(a, b, c, d, e, f)` takes it */
export type Mat = [number, number, number, number, number, number]

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0]

/** `m` then `n`: the matrix that applies `n` first, then `m` (as `m · n`) */
export function mul(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ]
}

export function invert(m: Mat): Mat {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-12
  return [
    m[3] / det,
    -m[1] / det,
    -m[2] / det,
    m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det,
    (m[1] * m[4] - m[0] * m[5]) / det,
  ]
}

export const translate = (x: number, y: number): Mat => [1, 0, 0, 1, x, y]
export const scaling = (s: number): Mat => [s, 0, 0, s, 0, 0]
export function rotation(deg: number): Mat {
  const r = (deg * Math.PI) / 180
  const c = Math.cos(r)
  const s = Math.sin(r)
  return [c, s, -s, c, 0, 0]
}

/** where a target sits at rest: what it moves in and its own box (page px) */
export interface TargetGeom {
  /** its parent's coordinates → page px (the page itself: identity) */
  parent: Mat
  /** the centre of its box in its parent's coordinates (CSS transform-origin) */
  cx: number
  cy: number
  /** its box's size (the base of % moves and clips) */
  w: number
  h: number
  /** its own box (0,0 – w,h) → page px, its own rotation included */
  box: Mat
}

/** a layer: what it draws (page px) and which targets move it, outermost first */
export interface LayerMeta {
  chain: string[]
  /** where its picture goes, page px */
  rect: { x: number; y: number; w: number; h: number }
  /** a count up's layer: its pictures by the text it shows */
  texts?: string[]
  /** a video clip played from its Play command (element id) */
  media?: string
}

export interface PageMeta {
  /** page px */
  width: number
  height: number
  targets: Record<string, TargetGeom>
  layers: LayerMeta[]
}

/** a clip in its target's own box, px: a rectangle (x, y, w, h) or a circle (cx, cy, r) */
export type ClipShape =
  { rect: [number, number, number, number] } | { circle: [number, number, number] }

/** one layer as drawn */
export interface DrawOp {
  layer: number
  alpha: number
  /** page px → page px: the layer's picture as its targets move it */
  matrix: Mat
  /** clip paths in their target's own box (`matrix`: that box → page px) */
  clips: { matrix: Mat; shape: ClipShape }[]
  /** a count up: the picture for this text */
  text?: string
  /** a playing clip: seconds into it (its picture replaces the poster), and its box */
  clip?: number
  clipBox?: { matrix: Mat; w: number; h: number }
}

const pct = (n: number, of: number) => (n / 100) * of

/** the move a frame makes, in page px, about the target's centre */
export function motionMatrix(f: MotionFrame, g: TargetGeom): Mat {
  const tx = (f.x ?? 0) + pct(f.xp ?? 0, g.w)
  const ty = (f.y ?? 0) + pct(f.yp ?? 0, g.h)
  const s = f.scale ?? 1
  const r = f.rotate ?? 0
  if (!tx && !ty && s === 1 && !r) return IDENTITY
  // CSS: translate, then rotate, then scale, about the transform origin
  let local = mul(translate(g.cx + tx, g.cy + ty), rotation(r))
  local = mul(mul(local, scaling(s)), translate(-g.cx, -g.cy))
  return mul(mul(g.parent, local), invert(g.parent))
}

/** a frame's clip in its target's box (CSS: a circle's % radius is of the box's diagonal / √2) */
export function clipOf(f: MotionFrame, w: number, h: number): ClipShape | null {
  if (f.circle) {
    const [r, cx, cy] = f.circle
    return { circle: [pct(cx, w), pct(cy, h), pct(r, Math.hypot(w, h) / Math.SQRT2)] }
  }
  if (f.inset && f.inset.some((n) => n !== 0)) {
    const [top, right, bottom, left] = f.inset
    const x = pct(left, w)
    const y = pct(top, h)
    return { rect: [x, y, Math.max(0, w - x - pct(right, w)), Math.max(0, h - y - pct(bottom, h))] }
  }
  return null
}

/** the draw list of one page at one moment (states from the sampler) */
export function pageOps(
  meta: PageMeta,
  states: Map<string, ElementState>,
  clips: Map<string, number | null> = new Map(),
): DrawOp[] {
  const ops: DrawOp[] = []
  meta.layers.forEach((layer, i) => {
    let alpha = 1
    let matrix = IDENTITY
    const shapes: DrawOp['clips'] = []
    let text: string | undefined
    for (const key of layer.chain) {
      const st = states.get(key)
      if (!st) continue
      if (!st.visible) return
      alpha *= st.opacity ?? 1
      const g = meta.targets[key]
      if (g) {
        matrix = mul(matrix, motionMatrix(st, g))
        const shape = clipOf(st, g.w, g.h)
        if (shape) shapes.push({ matrix: mul(matrix, g.box), shape })
      }
      if (st.text !== undefined) text = st.text
    }
    if (alpha <= 0) return
    const op: DrawOp = { layer: i, alpha, matrix, clips: shapes }
    if (text !== undefined && layer.texts) op.text = text
    const clip = layer.media ? clips.get(layer.media) : undefined
    const g = layer.media ? meta.targets[layer.media] : undefined
    if (clip != null && g) {
      op.clip = clip
      op.clipBox = { matrix: mul(matrix, g.box), w: g.w, h: g.h }
    }
    ops.push(op)
  })
  return ops
}

/**
 * When a clip shows which of its seconds at `t` ms on its page's clock: from its Play
 * command on (PowerPoint's play from the start), held at a Pause, back to its poster
 * (null) at a Stop; null before it plays.
 */
export function clipTime(
  timeline: Pick<Timeline, 'auto' | 'clicks'>,
  clicks: number[],
  id: string,
  t: number,
): number | null {
  const commands: { at: number; effect: string }[] = []
  const group = (steps: Step[], at: number) => {
    let start = 0
    for (const s of steps) {
      start += s.delay
      if (s.id === id && s.kind === 'media') commands.push({ at: at + start, effect: s.effect })
    }
  }
  group(timeline.auto, 0)
  timeline.clicks.forEach((steps, k) => {
    const at = clicks[k]
    if (at !== undefined) group(steps, at)
  })
  commands.sort((a, b) => a.at - b.at)
  let shown: number | null = null
  let playingFrom: number | null = null
  for (const c of commands) {
    if (c.at > t) break
    if (playingFrom !== null) shown = (c.at - playingFrom) / 1000
    if (c.effect === 'play') {
      playingFrom = c.at
      shown = 0
    } else {
      playingFrom = null
      if (c.effect === 'stop') shown = null
    }
  }
  return playingFrom !== null ? (t - playingFrom) / 1000 : shown
}

/** a page drawn in a frame */
export interface PageDraw {
  /** the plan's page */
  page: number
  ops: DrawOp[]
  /** the incoming page in a transition: its frame, on the whole page */
  transition?: MotionFrame
}

/** whatever the frame needs of each planned page */
export interface PageInput {
  meta: PageMeta
  texts: Map<string, string>
}

/** the draw list of planned page `i` at `local` ms on its clock */
export function sampleAt(plan: VideoPlan, i: number, input: PageInput, local: number): DrawOp[] {
  const p = plan.pages[i]!
  const states = sampleTimeline(p.timeline, local, { clicks: p.clicks, texts: input.texts })
  const clips = new Map<string, number | null>()
  for (const layer of input.meta.layers)
    if (layer.media) clips.set(layer.media, clipTime(p.timeline, p.clicks, layer.media, local))
  return pageOps(input.meta, states, clips)
}

/** The frame at `t` ms on the video's clock: the pages drawn, bottom first. */
export function frameScene(
  plan: VideoPlan,
  t: number,
  input: (planIndex: number) => PageInput,
): PageDraw[] {
  const at = videoAt(plan, t)
  const out: PageDraw[] = []
  if (at.previous)
    out.push({
      page: at.previous.index,
      ops: sampleAt(plan, at.previous.index, input(at.previous.index), at.previous.local),
    })
  const current: PageDraw = {
    page: at.current,
    ops: sampleAt(plan, at.current, input(at.current), at.local),
  }
  if (at.transition)
    current.transition = transitionFrame(
      at.transition.effect,
      at.transition.duration,
      at.transition.local,
    )
  out.push(current)
  return out
}
