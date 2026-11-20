// SPDX-License-Identifier: Apache-2.0
// Draw on (docs/spec/motion.md, 2.5): a line's or a shape's stroke draws along its length,
// then its fill fades in over the last `fill` ms. Drawn line kinds (filled outlines) and
// other elements wipe from their start. `direction` and `from`, `to` draw a stretch of the
// stroke, from its start, its end or its middle (motion/build-foundation.md, Draw range).
import type { MotionKeyframe } from '../frame'
import type { EffectContext, MotionEffect } from '../registry'
import { r3, stroked } from './units'

/** the stretch drawn (fractions of the length) and the way it grows */
function rangeOf(ctx: Pick<EffectContext, 'params'>) {
  const clamp = (v: unknown, d: number) =>
    Number.isFinite(Number(v)) ? Math.min(1, Math.max(0, Number(v))) : d
  const a = clamp(ctx.params.from, 0)
  const b = clamp(ctx.params.to, 1)
  const direction = String(ctx.params.direction)
  return {
    from: Math.min(a, b),
    to: Math.max(a, b),
    way: direction === 'reverse' || direction === 'center' ? direction : 'forward',
  }
}

/** a range other than forward over the whole stroke (which keeps the plain `draw`) */
const ranged = (ctx: Pick<EffectContext, 'params'>) => {
  const { from, to, way } = rangeOf(ctx)
  return way !== 'forward' || from > 0 || to < 1
}

/** the stroke's drawn stretch at the start and at the end of its run */
function strokeFrames(ctx: Pick<EffectContext, 'params'>, at: number): MotionKeyframe[] {
  if (!ranged(ctx))
    return [
      { o: 0, draw: 0 },
      { o: at, draw: 1 },
    ]
  const { from, to, way } = rangeOf(ctx)
  const mid = r3((from + to) / 2)
  const start = way === 'reverse' ? to : way === 'center' ? mid : from
  const end = { drawFrom: from, draw: to }
  return [
    { o: 0, drawFrom: start, draw: start },
    { o: at, ...end },
    ...(at < 1 ? [{ o: 1, ...end }] : []),
  ]
}

export const drawOn: MotionEffect = {
  id: 'draw-on',
  kind: 'entrance',
  duration: 1000,
  easing: 'glide',
  // ms the fill takes to fade in once the stroke is drawn (`direction`, `from`, `to`: rangeOf)
  params: { fill: 200, direction: 'forward', from: 0, to: 1 },
  keyframes: (ctx) =>
    stroked(ctx)
      ? []
      : [
          { o: 0, inset: [0, 100, 0, 0] },
          { o: 1, inset: [0, 0, 0, 0] },
        ],
  parts: (ctx): Record<string, MotionKeyframe[]> => {
    if (!stroked(ctx)) return {}
    const at = r3(Math.max(0.5, 1 - Number(ctx.params.fill) / Math.max(1, ctx.duration)))
    return {
      stroke: strokeFrames(ctx, at),
      fill: [
        { o: 0, fill: 0 },
        { o: at, fill: 0 },
        { o: 1, fill: 1 },
      ],
    }
  },
  // a stretch short of the whole stroke stays as drawn
  holds: (ctx) => stroked(ctx) && rangeOf(ctx).to - rangeOf(ctx).from < 1,
  // the finished line (1.5)
  reduced: 'final',
  pptx: { effect: 'wipe', direction: 'left', lossy: true },
  video: 'exact',
}
