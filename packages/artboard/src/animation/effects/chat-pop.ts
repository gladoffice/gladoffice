// SPDX-License-Identifier: Apache-2.0
// Chat pop (docs/spec/motion.md, 2.3 H): three typing dots pulse at the bubble's lower
// corner for a seeded time (`typing` ± 200 ms), then the bubble pops from that corner with
// a snappy spring. The side comes from where the bubble is on the page.
import { springAt, SPRINGS } from '../easing'
import type { MotionFrame, MotionKeyframe } from '../frame'
import type { EffectContext, MotionEffect, Piece } from '../registry'
import { clamp, EPS, r2, rng } from './humour'
import { num } from './kit'

/** how long the dots type, ms */
const typing = (ctx: EffectContext) => {
  // at least 200 ms of typing and 200 ms of pop, or half each of a shorter effect
  const d = Math.max(0, ctx.duration)
  const v = num(ctx.params.typing, 700) + (rng(ctx.seed)() - 0.5) * 400
  return clamp(v, Math.min(200, d / 2), Math.max(d / 2, d - 200))
}

const leftSide = (ctx: EffectContext) =>
  ctx.params.side === 'left' ||
  (ctx.params.side !== 'right' && ctx.box.x + ctx.box.width / 2 < ctx.page.width / 2)

export const chatPop: MotionEffect = {
  id: 'chat-pop',
  kind: 'entrance',
  duration: 1300,
  easing: 'linear',
  params: { typing: 700, side: 'auto', dots: '#8e8e93' },
  keyframes: (ctx) => {
    const t0 = typing(ctx)
    const { width: w, height: h } = ctx.box
    // the corner it pops from: lower left or lower right, as a move from the centre
    const dx = leftSide(ctx) ? -w / 2 : w / 2
    const at = (scale: number, opacity: number): MotionFrame => ({
      opacity: r2(opacity),
      scale: r2(scale),
      x: r2(dx * (1 - scale)),
      y: r2((h / 2) * (1 - scale)),
    })
    const out: MotionKeyframe[] = [
      { o: 0, ...at(0.6, 0) },
      { o: t0 / ctx.duration, ...at(0.6, 0) },
    ]
    // the spring sampled at 30 frames a second until it settles
    for (let t = t0 + 33; t < Math.min(ctx.duration, t0 + 550); t += 33) {
      const s = springAt(SPRINGS['spring-snappy'], (t - t0) / 1000)
      out.push({ o: t / ctx.duration, ...at(0.6 + 0.4 * s, Math.min(1, (t - t0) / 80)) })
    }
    out.push({ o: 1, ...at(1, 1) })
    return out
  },
  pieces: (ctx) => {
    const t0 = typing(ctx)
    const d = clamp(ctx.box.height * 0.18, 6, 14)
    const left = leftSide(ctx)
    const x0 = left ? 10 : ctx.box.width - 10 - 3 * d * 1.6
    return [0, 1, 2].map((k): Piece => {
      const kf: MotionKeyframe[] = []
      // each dot pulses (about 2 Hz), a third of a beat after the one before
      for (let t = 0; t < t0; t += 75) {
        const beat = Math.max(0, t - k * 150) / 450
        const up = 0.5 - 0.5 * Math.cos(beat * 2 * Math.PI)
        kf.push({ o: t / ctx.duration, opacity: r2(0.35 + 0.65 * up), y: r2(-0.3 * d * up) })
      }
      kf.push({ o: t0 / ctx.duration - EPS, opacity: 0.35, y: 0 })
      kf.push({ o: t0 / ctx.duration, opacity: 0, y: 0 })
      kf.push({ o: 1, opacity: 0, y: 0 })
      return {
        look: 'dot',
        x: r2(x0 + k * d * 1.6),
        y: r2(ctx.box.height - d - 8),
        w: d,
        h: d,
        color: String(ctx.params.dots),
        kf,
      }
    })
  },
  reduced: 'fade',
  pptx: { effect: 'zoom', lossy: true },
  video: 'exact; the typing dots are drawn beside the bubble',
}
