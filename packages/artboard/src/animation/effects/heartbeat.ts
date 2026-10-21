// SPDX-License-Identifier: Apache-2.0
// Heartbeat (docs/spec/motion.md, 2.9): a double pulse, then rest, each period.
import type { MotionEffect } from '../registry'

export const heartbeat: MotionEffect = {
  id: 'heartbeat',
  kind: 'loop',
  duration: 1200,
  easing: 'ease-in-out',
  keyframes: () => [
    { o: 0.1, scale: 1.12 },
    { o: 0.2, scale: 1 },
    { o: 0.3, scale: 1.08 },
    { o: 0.45, scale: 1 },
  ],
  reduced: 'none',
  pptx: { effect: 'pulse', lossy: true },
  video: 'exact',
}
