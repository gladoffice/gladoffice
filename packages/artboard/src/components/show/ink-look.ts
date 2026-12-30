// SPDX-License-Identifier: Apache-2.0
// The show's pen and laser as drawn over a slide, also in the video of a recorded talk.

export const INK = '#e81123'
export const LASER = '#ff2020'
export const LASER_OPACITY = 0.9
/** the pen's width and the laser dot's radius on a page `width` px wide */
export const inkWidth = (width: number) => Math.max(3, width / 320)
export const laserRadius = (width: number) => inkWidth(width) * 2.2
