// SPDX-License-Identifier: Apache-2.0
import type { Pen } from '../../utils/ink'

// The show's pen, highlighter and laser as drawn over a slide, also as kept ink and in the video
// of a recorded talk.

const INK = '#e81123'
export const LASER = '#ff2020'
export const LASER_OPACITY = 0.9
/** the pen's width and the laser dot's radius on a page `width` px wide */
export const inkWidth = (width: number) => Math.max(3, width / 320)
export const showPen = (highlighter: boolean | undefined, width: number): Pen =>
  highlighter
    ? { kind: 'highlighter', color: '#ffff00', width: inkWidth(width) * 4 }
    : { kind: 'pen', color: INK, width: inkWidth(width) }
export const laserRadius = (width: number) => inkWidth(width) * 2.2
