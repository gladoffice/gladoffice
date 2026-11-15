// SPDX-License-Identifier: Apache-2.0
/** Motion options: entrance, emphasis and page transition sets (docs/spec/stylepick.md 4.2). */
// Each list holds artboard effects (`AnimationEffect`, `TransitionEffect`); the type check
// lives in tests/data-closure.test.ts so the style data needs no artboard import (8.2).

export const ENTRANCE = [
  'fade',
  'fly-left',
  'fly-right',
  'fly-up',
  'fly-down',
  'zoom',
  'wipe',
  'typewriter',
] as const
export const EMPHASIS = ['pulse', 'spin', 'grow', 'teeter'] as const
export const TRANSITIONS = [
  'fade',
  'push',
  'zoom',
  'wipe',
  'split',
  'circle',
  'cover',
  'uncover',
  'dissolve',
  'morph',
] as const

type Part = 'heading' | 'text' | 'picture' | 'other'
export interface MotionValues {
  entrance: Record<Part, (typeof ENTRANCE)[number] | null>
  /** ms */
  duration: Record<Part, number>
  /** ms between elements */
  stagger: number
  emphasis: (typeof EMPHASIS)[number] | null
  transition: { effect: (typeof TRANSITIONS)[number]; duration: number } | null
  /** prefers-reduced-motion: fades only */
  reduced: {
    entrance: Record<Part, 'fade' | null>
    transition: { effect: 'fade'; duration: number } | null
  }
}
