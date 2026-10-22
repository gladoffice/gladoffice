// SPDX-License-Identifier: Apache-2.0
// Deep fry (docs/spec/motion.md, 2.4 H): a deep-fried meme's saturation and contrast pulse
// (`pulse` Hz, at most 3, flash-safe) while the picture jitters in whole pixels on threes,
// like JPEG blocks. A loop.
import type { MotionEffect } from '../registry'
import { clamp, r2, rng, STOP } from './humour'
import { num } from './kit'

export const deepFry: MotionEffect = {
  id: 'deep-fry',
  kind: 'loop',
  duration: 1000,
  easing: 'linear',
  fps: 8,
  params: { pulse: 2, jitter: 2, stop: STOP },
  sample: (p, { duration, params, seed }) => {
    const hz = clamp(num(params.pulse, 2), 0.1, 3)
    // whole pulses a period, never more than three a second (a period under 1/3 s: none)
    const beats = Math.min(
      Math.max(1, Math.floor((hz * duration) / 1000)),
      Math.floor((3 * duration) / 1000),
    )
    const w = 0.5 - 0.5 * Math.cos(p * beats * 2 * Math.PI)
    const frame = Math.floor((p * duration) / 125 + 1e-6)
    // frame 0 and the end at rest, so the loop joins up
    const next = rng(seed, frame)
    const j = frame > 0 && p < 1 ? num(params.jitter, 2) : 0
    return {
      saturate: r2(1 + 0.8 * w),
      contrast: r2(1 + 0.3 * w),
      x: Math.round((next() * 2 - 1) * j),
      y: Math.round((next() * 2 - 1) * j),
    }
  },
  reduced: 'none',
  pptx: null,
  video: 'exact',
}
