// SPDX-License-Identifier: Apache-2.0
// Turntable (docs/spec/motion.md, 2.14 and 9.14): a loop; the element swings about its
// vertical axis in perspective like a card on a turntable, tilting at the swing's ends, a
// little brighter turned towards the light, with a glint crossing it against the turn. It
// starts and ends each period at rest; the first swing's side comes from the seed.
import type { MotionKeyframe } from '../frame'
import type { EffectContext, MotionEffect } from '../registry'
import { mulberry32 } from '../random'
import { num } from './kit'

const STEPS = 48
const r2 = (n: number) => Math.round(n * 100) / 100

/** the swing at each keyframe: `s` the sine of the turn, `u` the share of the period */
function swing(
  ctx: EffectContext,
  at: (s: number, u: number, dir: number) => Omit<MotionKeyframe, 'o'>,
) {
  const dir = mulberry32(ctx.seed)() < 0.5 ? -1 : 1
  return Array.from({ length: STEPS + 1 }, (_, i): MotionKeyframe => {
    const u = i / STEPS
    const s = Math.sin(2 * Math.PI * u)
    return { o: Math.round(u * 1e4) / 1e4, ...at(Math.abs(s) < 1e-9 ? 0 : s, u, dir) }
  })
}

export const turntable3d: MotionEffect = {
  id: 'turntable-3d',
  kind: 'loop',
  duration: 6000,
  easing: 'linear',
  params: { angle: 18, tilt: 4, glint: true },
  keyframes: (ctx) => {
    const angle = num(ctx.params.angle, 18)
    const tilt = num(ctx.params.tilt, 4)
    // a perspective four times the element's larger side: a gentle depth
    const pz = Math.round(4 * Math.max(ctx.box.width, ctx.box.height, 1))
    return swing(ctx, (s, u, dir) => ({
      ry: r2(dir * angle * s),
      rx: r2((tilt * (1 - Math.cos(4 * Math.PI * u))) / 2),
      pz,
      bright: Math.round((1 + 0.06 * dir * s) * 1e4) / 1e4,
    }))
  },
  parts: (ctx): Record<string, MotionKeyframe[]> =>
    ctx.params.glint === false || ctx.params.glint === 'false'
      ? {}
      : {
          // the glint travels against the turn, brightest at the swing's ends, gone at rest
          glint: swing(ctx, (s, _u, dir) => ({
            xp: r2(-dir * 70 * s),
            opacity: r2(0.9 * Math.abs(s)),
          })),
        },
  reduced: 'none',
  pptx: null,
  video: 'exact',
}
