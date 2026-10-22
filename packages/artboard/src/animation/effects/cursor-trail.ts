// SPDX-License-Identifier: Apache-2.0
// Cursor trail (docs/spec/motion.md, 2.10 H and 9.8): stars follow a fine pointer over
// the element and fade, on exported websites only (hooks.ts plays it). Its piece is the
// star each pointer move copies: its size, colour and fade.
import type { MotionEffect } from '../registry'
import { clamp, r2 } from './humour'
import { num } from './kit'

export const cursorTrail: MotionEffect = {
  id: 'cursor-trail',
  kind: 'hover',
  // a star's life
  duration: 600,
  easing: 'linear',
  params: { size: 16, color: '#ffd84a' },
  keyframes: () => [],
  pieces: ({ params }) => {
    const size = r2(clamp(num(params.size, 16), 6, 48))
    return [
      {
        look: 'spark',
        x: -size / 2,
        y: -size / 2,
        w: size,
        h: size,
        color: String(params.color),
        kf: [
          { o: 0, opacity: 1, scale: 1, rotate: 0, y: 0 },
          { o: 1, opacity: 0, scale: 0.3, rotate: 90, y: r2(size * 0.75) },
        ],
      },
    ]
  },
  reduced: 'none',
  pptx: null,
  video: 'none: it follows the pointer',
}
