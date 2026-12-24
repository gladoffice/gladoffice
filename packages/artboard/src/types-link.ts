// SPDX-License-Identifier: Apache-2.0
// Where clicking an element goes (re-exported by types.ts).
import type { TransitionEffect } from './types'

/**
 * where clicking an element goes: another page of this document (or an element of it, such
 * as a section: docs/spec/motion.md, 9.11, In-page links), or a URL. An app's page link may
 * carry the transition the screen arrives with when reached through it (9.18).
 */
export type ElementLink =
  | { page: string; element?: string; transition?: LinkTransition }
  | { url: string }
  /** a deck's slide step (docs/spec/editors/design-editing.md, Slide links) */
  | { show: SlideStep }

/** the slide steps the Link popover offers: PowerPoint's first, last, next and previous slide */
export const SLIDE_STEPS = ['first', 'last', 'next', 'previous'] as const
/** every slide step: also PowerPoint's Last Slide Viewed and End Show, which its files bring */
export const SHOW_STEPS = [...SLIDE_STEPS, 'last-viewed', 'end'] as const
export type SlideStep = (typeof SHOW_STEPS)[number]

/**
 * The arrival a page link plays in an exported app (docs/spec/motion.md, 9.20): a page
 * transition, its duration (ms; else the transition's own) and options
 */
export interface LinkTransition {
  effect: TransitionEffect
  duration?: number
  params?: Record<string, number | string | boolean>
}
