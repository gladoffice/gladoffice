// SPDX-License-Identifier: Apache-2.0
// The viewer's motion level (docs/spec/motion.md, 1.5), in a module of its own so a card
// (Home's and the gallery's video cards) reads it without the timeline reduction.
import { storedMotion } from '@gladoffice/platform/local-pref'

/** how much motion plays: everything, reduced (short fades), or none (final states) */
export type MotionLevel = 'full' | 'reduced' | 'off'

/**
 * The motion level here: the app's Motion setting (`full`, `reduced`, `off`), else the
 * system's `prefers-reduced-motion`.
 */
export function motionLevel(): MotionLevel {
  const set = storedMotion()
  if (set) return set
  if (typeof matchMedia !== 'function') return 'full'
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full'
}
