// SPDX-License-Identifier: Apache-2.0
// Fly out to a side (docs/spec/editors.md, Emphasis and exit animations): 120 px down or
// up, 160 px sideways, fading.
import type { MotionEffect } from '../registry'

const flyOut = (
  id: string,
  x: number,
  y: number,
  direction: 'left' | 'right' | 'top' | 'bottom',
): MotionEffect => ({
  id,
  kind: 'exit',
  duration: 500,
  easing: 'classic',
  keyframes: () => [{ o: 1, opacity: 0, x, y }],
  reduced: 'fade',
  pptx: { effect: 'flyOut', direction },
  video: 'exact',
})

export const flyOutDown = flyOut('fly-out-down', 0, 120, 'bottom')
export const flyOutUp = flyOut('fly-out-up', 0, -120, 'top')
export const flyOutLeft = flyOut('fly-out-left', -160, 0, 'left')
export const flyOutRight = flyOut('fly-out-right', 160, 0, 'right')
