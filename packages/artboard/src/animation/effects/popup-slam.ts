// SPDX-License-Identifier: Apache-2.0
// Popup slam (docs/spec/motion.md, 2.7 H): a dialog appears in three frames on threes
// (30 % → 108 % → 100 %), then shakes left and right twice.
import type { MotionEffect } from '../registry'
import { num } from './kit'

const SCALES = [0.3, 1.08]

export const popupSlam: MotionEffect = {
  id: 'popup-slam',
  kind: 'entrance',
  duration: 1000,
  easing: 'linear',
  fps: 8,
  params: { shake: 6 },
  sample: (p, { duration, params }) => {
    const frame = Math.floor((p * duration) / 125 + 1e-6)
    const s = num(params.shake, 6)
    // frames 3 to 6 shake: right, left, right, left
    const x = p < 1 && frame >= 3 && frame <= 6 ? (frame % 2 ? s : -s) : 0
    return { opacity: 1, scale: p < 1 ? (SCALES[frame] ?? 1) : 1, x }
  },
  reduced: 'fade',
  pptx: { effect: 'zoom', lossy: true },
  video: 'exact',
}
