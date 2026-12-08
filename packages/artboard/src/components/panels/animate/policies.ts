// SPDX-License-Identifier: Apache-2.0
import type { MotionPolicy } from '../../../types'

/**
 * The motion policy's choices (docs/spec/motion.md, 9.27), drawn by MotionPolicy.svelte and
 * listed by command search while the Animate panel is closed (panels/commands.ts).
 */
export const POLICIES: { value: MotionPolicy; label: string; hint: string }[] = [
  {
    value: 'never',
    label: 'No animation',
    hint: 'Pages show in their final state: no transitions, scroll effects or loops.',
  },
  {
    value: 'hover-only',
    label: 'No animation, keep hover effects',
    hint: 'Pages show in their final state; hover effects still play as designed.',
  },
  {
    value: 'system',
    label: "When the viewer's system allows it",
    hint: 'Viewers who ask their system for less motion see short fades only.',
  },
  {
    value: 'always',
    label: 'Always animate',
    hint: 'Ignores that setting. Flashes stay under three a second.',
  },
]
