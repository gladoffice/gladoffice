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
  /** entrances move in this many held steps instead of the effect's own easing (stop motion) */
  easing?: `steps(${number})`
  transition: { effect: (typeof TRANSITIONS)[number]; duration: number } | null
  /** prefers-reduced-motion: fades only */
  reduced: {
    entrance: Record<Part, 'fade' | null>
    transition: { effect: 'fade'; duration: number } | null
  }
  /** a web export's hover and press, over the family's (5.8.8, Interaction states) */
  states?: { hover?: Partial<StateLook>; press?: Partial<StateLook> }
}

/**
 * One interaction state, as artboard's `StateLook` (spelled out so the data needs no artboard
 * import; tests/data-closure.test.ts keeps the two equal).
 */
export interface StateLook {
  /** the share of white or black a button's fill takes, 0–0.4 */
  tint: number
  /** px a card or picture rises; negative sinks */
  lift: number
  /** px blur of the soft shadow a lifted card or picture casts; 0 none */
  shadow: number
  /** ms */
  duration: number
  /** a CSS timing function */
  easing: string
}
