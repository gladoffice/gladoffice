// SPDX-License-Identifier: Apache-2.0
// Teeter (docs/spec/editors.md, Emphasis and exit animations): rocks ±6° twice.
import type { MotionEffect } from '../registry'

export const teeter: MotionEffect = {
  id: 'teeter',
  kind: 'emphasis',
  duration: 1000,
  easing: 'classic',
  keyframes: () => [
    { o: 0.2, rotate: -6 },
    { o: 0.4, rotate: 6 },
    { o: 0.6, rotate: -6 },
    { o: 0.8, rotate: 6 },
  ],
  reduced: 'none',
  pptx: { effect: 'teeter' },
  video: 'exact',
}
