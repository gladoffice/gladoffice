// SPDX-License-Identifier: Apache-2.0
// Fly in from a side (docs/spec/motion.md, 2.1): 120 px up or down, 160 px sideways, kept
// for PowerPoint parity.
import type { MotionEffect } from '../registry'

const fly = (
  id: string,
  x: number,
  y: number,
  direction: 'left' | 'right' | 'top' | 'bottom',
): MotionEffect => ({
  id,
  kind: 'entrance',
  duration: 600,
  easing: 'classic',
  keyframes: () => [{ o: 0, opacity: 0, x, y }],
  reduced: 'fade',
  pptx: { effect: 'flyIn', direction },
  video: 'exact',
})

export const flyUp = fly('fly-up', 0, 120, 'bottom')
export const flyDown = fly('fly-down', 0, -120, 'top')
export const flyLeft = fly('fly-left', -160, 0, 'left')
export const flyRight = fly('fly-right', 160, 0, 'right')
