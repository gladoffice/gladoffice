// SPDX-License-Identifier: Apache-2.0
// Glitter (docs/spec/motion.md, 2.9 H): seeded sparks twinkle over the element, each once
// a period at its own moment. A loop of pieces; the element itself stays still.
import type { MotionEffect, Piece } from '../registry'
import { clamp, r2, rng, STOP } from './humour'

export const glitter: MotionEffect = {
  id: 'glitter',
  kind: 'loop',
  duration: 1600,
  easing: 'linear',
  params: { count: 12, color: '#fff6c8', stop: STOP },
  keyframes: () => [],
  pieces: ({ box, params, seed }) => {
    const n = clamp(Math.round(Number(params.count)), 1, 24)
    const big = clamp(Math.min(box.width, box.height) * 0.12, 10, 28)
    return Array.from({ length: n }, (_, i): Piece => {
      const next = rng(seed, `spark ${i}`)
      const size = r2(big * (0.6 + 0.4 * next()))
      const at = r2(next() * 0.7)
      const off = { opacity: 0, scale: 0.2 }
      return {
        look: 'spark',
        x: r2(next() * (box.width - size)),
        y: r2(next() * (box.height - size)),
        w: size,
        h: size,
        color: String(params.color),
        kf: [
          { o: 0, ...off, rotate: 0 },
          { o: at, ...off, rotate: 0 },
          { o: r2(at + 0.15), opacity: 1, scale: 1, rotate: 45 },
          { o: r2(at + 0.3), ...off, rotate: 90 },
          { o: 1, ...off, rotate: 90 },
        ],
      }
    })
  },
  reduced: 'none',
  pptx: null,
  video: 'exact; the sparks are drawn over the element',
}
