// SPDX-License-Identifier: Apache-2.0
// The viewer's motion level (docs/spec/motion.md, 1.5), in a module of its own so a card
// (Home's and the gallery's video cards) reads it without the timeline reduction.

/** how much motion plays: everything, reduced (short fades), or none (final states) */
export type MotionLevel = 'full' | 'reduced' | 'off'

/** where the app keeps the viewer's Motion setting (docs/spec/motion.md, 1.5) */
const MOTION_SETTING_KEY = 'gladoffice-motion'

/**
 * The motion level here: the app's Motion setting (`full`, `reduced`, `off`), else the
 * system's `prefers-reduced-motion`.
 */
export function motionLevel(): MotionLevel {
  try {
    const set = globalThis.localStorage?.getItem(MOTION_SETTING_KEY)
    if (set === 'full' || set === 'reduced' || set === 'off') return set
  } catch {
    // storage blocked: follow the system
  }
  if (typeof matchMedia !== 'function') return 'full'
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full'
}
