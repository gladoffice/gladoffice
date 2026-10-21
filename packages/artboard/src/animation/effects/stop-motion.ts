// SPDX-License-Identifier: Apache-2.0
// Stop motion (docs/spec/motion.md, 2.7): an entrance (`of`, rise by default) played at
// `fps` with a seeded jitter per held frame, as stop-motion animation is shot; the last
// frame is the element at rest.
import { easing } from '../easing'
import { frameAt, withEnds, type MotionFrame } from '../frame'
import { fnv1a, mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { EFFECTS } from './index'
import { rise } from './rise'
import { r3 } from './units'

export const stopMotion: MotionEffect = {
  id: 'stop-motion',
  kind: 'entrance',
  duration: 700,
  // each frame holds (timeline.ts samples it at its rate); time runs linearly into it
  easing: ({ params }) => (Number(params.fps) === 8 ? 'on-threes' : 'on-twos'),
  // `fps`: 12 (on twos) or 8 (on threes)
  params: { of: 'rise', fps: 12, jitter: 1.5 },
  sample: (p, ctx) => {
    const named = EFFECTS[String(ctx.params.of)]
    const base = named && named.kind === 'entrance' && named.id !== 'stop-motion' ? named : rise
    const fps = Number(ctx.params.fps) === 8 ? 8 : 12
    // `p` is already held at the frame (timeline.ts)
    const q = p
    const own = { ...ctx, params: { ...base.params } }
    const ease = easing(typeof base.easing === 'function' ? base.easing(own) : base.easing)
    const frame: MotionFrame = base.sample
      ? base.sample(ease(q), own)
      : frameAt(withEnds(base.keyframes?.(own) ?? []), q, ease)
    const out = { ...frame, x: frame.x ?? 0, y: frame.y ?? 0, rotate: frame.rotate ?? 0 }
    if (p >= 1) return out
    // one jitter per held frame, from the element's seed
    const held = Math.floor((p * ctx.duration * fps) / 1000 + 1e-6)
    const r = mulberry32(fnv1a(`${ctx.seed}:${held}`))
    const jitter = Number(ctx.params.jitter)
    return {
      ...out,
      rotate: r3(out.rotate + (r() * 2 - 1) * jitter),
      x: r3(out.x + (r() * 2 - 1)),
      y: r3(out.y + (r() * 2 - 1)),
    }
  },
  reduced: 'fade',
  pptx: { effect: 'fade', lossy: true },
  video: 'exact',
}
