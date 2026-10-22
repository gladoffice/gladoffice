// SPDX-License-Identifier: Apache-2.0
// Fireworks (docs/spec/motion.md, 2.10 H and 9.8): seeded shells rise from the bottom of
// the element's box, burst into gold and red sparks that slow, fall and fade. Shells
// launch at least 350 ms apart, so no more than three bursts fall in a second.
import type { MotionKeyframe } from '../frame'
import type { MotionEffect, Piece } from '../registry'
import { clamp, EPS, r2, rng } from './humour'

const RISE = 350
const LIFE = 750
const SPARKS = 16

export const fireworks: MotionEffect = {
  id: 'fireworks',
  kind: 'emphasis',
  duration: 1800,
  easing: 'linear',
  params: { shells: 3, gold: '#ffcc33', red: '#ff3b30' },
  keyframes: () => [],
  pieces: ({ box, params, seed, duration }) => {
    const room = Math.floor((duration - RISE - LIFE) / 350) + 1
    const n = clamp(Math.round(Number(params.shells)), 1, Math.max(1, Math.min(4, room)))
    // at least 350 ms apart: `room` shells fit in the effect's time
    const gap = n > 1 ? (duration - RISE - LIFE) / (n - 1) : 0
    // every shell with its sparks within the 64 pieces a step may have (9.8)
    const sparks = Math.min(SPARKS, Math.floor(64 / n) - 1)
    const o = (t: number) => r2(clamp(t / duration, 0, 1) * 1000) / 1000
    const out: Piece[] = []
    for (let i = 0; i < n; i++) {
      const next = rng(seed, `shell ${i}`)
      const launch = i * gap
      const bx = box.width * (0.2 + 0.6 * next())
      const by = box.height * (0.15 + 0.35 * next())
      const burst = launch + RISE
      const shell: MotionKeyframe[] = [
        { o: 0, opacity: 0, y: 0 },
        // (offsets stay in 0–1: the first shell launches at 0)
        { o: Math.max(0, o(launch) - EPS), opacity: 0, y: r2(box.height - by) },
        { o: o(launch), opacity: 1, y: r2(box.height - by) },
        { o: o(burst), opacity: 1, y: 0 },
        { o: Math.min(1, o(burst) + EPS), opacity: 0, y: 0 },
        { o: 1, opacity: 0, y: 0 },
      ]
      out.push({
        look: 'dot',
        x: r2(bx - 3),
        y: r2(by - 3),
        w: 6,
        h: 6,
        color: String(params.gold),
        kf: shell,
      })
      const size = r2(clamp(Math.min(box.width, box.height) * 0.035, 6, 16))
      const reach = Math.min(box.width, box.height) * (0.18 + 0.12 * next())
      for (let k = 0; k < sparks; k++) {
        const a = (k / sparks) * 2 * Math.PI + next() * 0.2
        // unseen until it bursts and once it has faded
        const kf: MotionKeyframe[] = [
          { o: 0, opacity: 0 },
          { o: o(burst) - EPS, opacity: 0 },
        ]
        // slowing as it spreads, falling, fading
        for (const tau of [0, 1 / 3, 2 / 3, 1]) {
          const r = reach * (1 - (1 - tau) ** 2)
          kf.push({
            o: o(burst + tau * LIFE),
            opacity: r2(1 - tau ** 1.5),
            x: r2(Math.cos(a) * r),
            y: r2(Math.sin(a) * r + 0.25 * reach * tau * tau),
            scale: r2(1 - 0.6 * tau),
          })
        }
        kf.push({ o: 1, opacity: 0 })
        const color = String(next() < 0.5 ? params.gold : params.red)
        out.push({
          look: 'spark',
          x: r2(bx - size / 2),
          y: r2(by - size / 2),
          w: size,
          h: size,
          color,
          kf,
        })
      }
    }
    return out
  },
  reduced: 'none',
  pptx: null,
  video: 'exact; the shells and sparks are drawn over the element',
}
