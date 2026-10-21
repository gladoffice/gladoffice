// SPDX-License-Identifier: Apache-2.0
// Window drag (docs/spec/motion.md, 2.7 H): a window is dragged into place on threes along
// a slightly wobbly, seeded path from the side `from`, leaving up to three fading copies
// where it was a frame, two and three frames before (the 90s redraw trail).
import type { EffectContext, MotionEffect, Piece } from '../registry'
import type { MotionFrame } from '../frame'
import { held, out3, r2, rng } from './humour'

const FRAME = 125

/** where the window starts, as a share of the page, by side */
const START: Record<string, [number, number]> = {
  left: [-0.25, 0.08],
  right: [0.25, 0.08],
  top: [0.05, -0.25],
  bottom: [0.05, 0.25],
}

/** the window's offset `t` ms into the drag */
function at(t: number, ctx: EffectContext): { x: number; y: number } {
  const q = Math.min(1, t / ctx.duration)
  if (q >= 1) return { x: 0, y: 0 }
  const [sx, sy] = START[String(ctx.params.from)] ?? START.left!
  const left = 1 - out3(q)
  const wobble = Math.sin(q * Math.PI * 3 + rng(ctx.seed)() * 6) * 0.02 * ctx.page.height * left
  // the wobble is across the drag
  const across = Math.abs(sx) > Math.abs(sy)
  return {
    x: r2(sx * ctx.page.width * left + (across ? 0 : wobble)),
    y: r2(sy * ctx.page.height * left + (across ? wobble : 0)),
  }
}

const frames = (ctx: EffectContext) => Math.max(1, Math.round(ctx.duration / FRAME))

export const windowDrag: MotionEffect = {
  id: 'window-drag',
  kind: 'entrance',
  duration: 1000,
  easing: 'linear',
  fps: 8,
  params: { from: 'left', trail: true },
  sample: (p, ctx) => ({ opacity: 1, ...at(p * ctx.duration, ctx) }),
  pieces: (ctx) => {
    if (!ctx.params.trail) return []
    const n = frames(ctx)
    return [0.5, 0.35, 0.2].map((alpha, k): Piece => {
      const list: MotionFrame[] = []
      for (let i = 0; i < n; i++) {
        // a copy shows where the window was k + 1 frames ago, until the window has landed
        const shown = i > k && i < n - 1
        list.push({ opacity: shown ? alpha : 0, ...at((i - k - 1) * FRAME, ctx) })
      }
      return { look: 'ghost', x: 0, y: 0, w: ctx.box.width, h: ctx.box.height, kf: held(list) }
    })
  },
  reduced: 'fade',
  pptx: { effect: 'flyIn', direction: 'left', lossy: true },
  video: 'exact; trail copies are drawn under the window',
}
