// SPDX-License-Identifier: Apache-2.0
// Gate weave (docs/spec/motion.md, 9.38): old film in a projector, held at 24 frames a
// second: the frame weaves by a pixel or so, the lamp wavers, now and then a speck of dust.
import type { MotionKeyframe } from '../frame'
import { mulberry32 } from '../random'
import type { EffectContext, MotionEffect, Piece } from '../registry'
import { num } from './kit'
import { heldFrames } from './kit-sig'
import { pageUnit, r3 } from './units'

const amountOf = ({ params, page }: EffectContext) =>
  Math.min(12, Math.max(0, num(params.amount, 1.2))) * pageUnit(page)

/** the weave; `inside` moves a picture in its frame, enlarged so no edge of it shows */
function frames(ctx: EffectContext, inside: boolean): MotionKeyframe[] {
  const { seed, duration, box } = ctx
  const rand = mulberry32(seed)
  const amount = amountOf(ctx)
  const [a, b, c, d] = [rand(), rand(), rand(), rand()].map((v) => v * 2 * Math.PI)
  const w = Math.max(1, box.width)
  const h = Math.max(1, box.height)
  // whole turns a period, so it loops; at rest where the period starts
  const wave = (q: number, k: number, u: number, v: number) => {
    const at = (t: number) =>
      0.6 * Math.sin(2 * Math.PI * k * t + u) + 0.4 * Math.sin(2 * Math.PI * (2 * k + 1) * t + v)
    return (amount * (at(q) - at(0))) / 2
  }
  return heldFrames(duration, 24, (q) => {
    const x = wave(q, 1, a!, b!)
    const y = wave(q, 2, c!, d!)
    return {
      ...(inside
        ? {
            xp: r3((x / w) * 100),
            yp: r3((y / h) * 100),
            scale: r3(1 + (2.2 * amount) / Math.min(w, h)),
          }
        : { x: r3(x), y: r3(y) }),
      bright: q % 1 ? r3(0.98 + 0.04 * rand()) : 1,
    }
  })
}

export const gateWeave: MotionEffect = {
  id: 'gate-weave',
  kind: 'loop',
  duration: 2000,
  easing: 'steps(1,end)',
  params: { amount: 1.2 },
  keyframes: (ctx) => (ctx.type === 'image' ? [] : frames(ctx, false)),
  parts: (ctx): Record<string, MotionKeyframe[]> =>
    ctx.type === 'image' ? { picture: frames(ctx, true) } : {},
  pieces: ({ seed, box, page, type, duration }): Piece[] => {
    if (type !== 'image') return []
    const rand = mulberry32(seed + 1)
    const seen = Math.min(0.1, 2000 / 24 / Math.max(1, duration))
    // two specks a period, each on the film for two frames
    return [0.2, 0.65].map((from) => {
      const at = from + 0.2 * rand()
      const size = (2 + 3 * rand()) * pageUnit(page)
      return {
        look: 'dot',
        x: r3(box.width * (0.1 + 0.8 * rand())),
        y: r3(box.height * (0.1 + 0.8 * rand())),
        w: r3(size),
        h: r3(size * (1 + 2 * rand())),
        color: '#1c1714',
        kf: [
          { o: 0, opacity: 0 },
          { o: r3(at), opacity: 0 },
          { o: r3(at + 0.001), opacity: 0.7 },
          { o: r3(at + seen), opacity: 0.7 },
          { o: r3(at + seen + 0.001), opacity: 0 },
          { o: 1, opacity: 0 },
        ],
      }
    })
  },
  reduced: 'none',
  pptx: null,
  video: 'exact',
}
