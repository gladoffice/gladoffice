// SPDX-License-Identifier: Apache-2.0
// Text stream (docs/spec/motion.md, 9.37): an AI answer arriving. The graphemes
// come in seeded bursts of 1-4 every 40-85 ms, each blurring in over 140 ms (3 px to sharp),
// with a small glowing dot riding just after the last one shown, gone once the text is in;
// a line break waits `pause` ms. The bursts keep their own pace and the text then holds; a
// text too long for the step is paced faster to end with it. Each grapheme has its own
// keyframes (SegmentPlan `per`), the dot is a runtime piece (pieces.ts, `dot`).
import { isPlainColor } from '../../text/runs'
import type { MotionKeyframe } from '../frame'
import { mulberry32 } from '../random'
import type { EffectContext, MotionEffect } from '../registry'
import { segmentText } from '../segment'
import { lossy, num } from './kit'

/** ms a grapheme takes to come into focus, and the blur it starts from (px) */
export const STREAM_IN = 140
const STREAM_BLUR = 3
/** the bursts: 1-4 graphemes, 40-85 ms apart */
export const BURST_MAX = 4
export const GAP = [40, 85] as const
/** ms the dot takes to fade once the text is in */
const DOT_OUT = 300
/** ease-out quad: fast in, gentle into focus */
const EASE = 'cubic-bezier(0.5,1,0.89,1)'

/**
 * The ms each animated grapheme of `text` shows from (bursts on their own pace from 0),
 * as the effect plays them; `pause` ms more before a burst after a line break.
 */
export function streamTimes(text: string, seed: number, pause: number): number[] {
  const rand = mulberry32((seed ^ 0x5f3759df) >>> 0)
  // each animated grapheme, and whether a line break comes before it
  const cells: boolean[] = []
  let broke = false
  for (const s of segmentText(text, 'grapheme')) {
    if (s.w < 0) {
      if (s.s.includes('\n')) broke = true
      continue
    }
    cells.push(broke && cells.length > 0)
    broke = false
  }
  const out: number[] = []
  let t = 0
  let i = 0
  while (i < cells.length) {
    if (i && cells[i]) t += pause
    const size = 1 + Math.floor(rand() * BURST_MAX)
    let k = 0
    // a burst never runs past a line break
    while (k < size && i < cells.length && (k === 0 || !cells[i])) {
      out.push(t)
      i++
      k++
    }
    t += GAP[0] + rand() * (GAP[1] - GAP[0])
  }
  return out
}

/** the effect's plan: each grapheme's keyframes and the dot's times (shares of the run) */
function plan(ctx: EffectContext) {
  const D = Math.max(1, ctx.duration)
  const pause = Math.min(2000, Math.max(0, num(ctx.params.pause, 100)))
  let times = streamTimes(ctx.text ?? '', ctx.seed, pause)
  const last = times.at(-1) ?? 0
  // too long for the step: paced faster, the last grapheme in focus at the end
  if (last + STREAM_IN > D && last > 0) {
    const k = Math.max(0, D - STREAM_IN) / last
    times = times.map((t) => t * k)
  }
  const r = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1e5) / 1e5
  const per = times.map((t) => {
    const a = r(t / D)
    const b = r((t + STREAM_IN) / D)
    const k: MotionKeyframe[] = [
      { o: 0, opacity: 0, blur: STREAM_BLUR },
      ...(a > 0 ? [{ o: a, opacity: 0, blur: STREAM_BLUR }] : []),
      { o: Math.max(b, a), opacity: 1, blur: 0 },
      ...(b < 1 ? [{ o: 1, opacity: 1, blur: 0 }] : []),
    ]
    return { k, e: EASE }
  })
  const size = Math.min(40, Math.max(0, num(ctx.params.size, 8)))
  const color = isPlainColor(ctx.params.color) ? ctx.params.color : 'currentColor'
  const done = Math.min((times.at(-1) ?? 0) + STREAM_IN, Math.max(0, D - DOT_OUT))
  const dot =
    size > 0 && times.length
      ? {
          c: color,
          s: size,
          t: times.map((t) => r(t / D)),
          end: r(done / D),
          out: r((done + DOT_OUT) / D),
        }
      : undefined
  return { per, dot }
}

export const textStream: MotionEffect = {
  id: 'text-stream',
  kind: 'entrance',
  duration: 1600,
  easing: 'linear',
  params: { color: '', size: 8, pause: 100 },
  runtime: (ctx) => {
    const { per, dot } = plan(ctx)
    return { seg: { by: 'grapheme', n: per.length, per, ...(dot ? { dot } : {}) } }
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'blur costs about three times a frame',
}
