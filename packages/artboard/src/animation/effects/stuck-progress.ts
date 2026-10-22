// SPDX-License-Identifier: Apache-2.0
// Stuck progress (docs/spec/motion.md, 2.9 H and 9.8): a progress bar fills in seeded,
// choppy jumps to 99 %, holds there (`hold`), then jumps to 100 %; `stuck` keeps it at
// 99 % until the effect ends.
import type { MotionEffect } from '../registry'
import { clamp, rng } from './humour'

const JUMPS = 5

export const stuckProgress: MotionEffect = {
  id: 'stuck-progress',
  kind: 'entrance',
  duration: 3200,
  easing: 'linear',
  fps: 8,
  params: { hold: 1600, stuck: false },
  sample: (p, { duration, params, seed }) => {
    if (p >= 1) return { opacity: 1, inset: [0, 0, 0, 0] }
    const t = p * duration
    const fill = clamp(duration - Number(params.hold) - 125, 400, duration)
    const next = rng(seed)
    // seeded steps that add up to 99
    const steps = Array.from({ length: JUMPS }, () => 0.5 + next())
    const sum = steps.reduce((a, b) => a + b, 0)
    let level = 0
    let passed = 0
    for (let i = 0; i < JUMPS; i++) {
      passed += steps[i]!
      // the last jump (to 99 %) at `fill`, so it holds `hold` before the end's 100 %
      if (t >= (fill * (i + 1)) / JUMPS) level = Math.round((99 * passed) / sum)
    }
    if (!params.stuck && t >= duration - 125) level = 100
    return { opacity: 1, inset: [0, 100 - level, 0, 0] }
  },
  reduced: 'fade',
  pptx: { effect: 'wipe', direction: 'left', lossy: true },
  video: 'exact',
}
