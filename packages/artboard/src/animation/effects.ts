// SPDX-License-Identifier: Apache-2.0
// Animation effects by kind (docs/spec/editors.md, Emphasis and exit animations).
import type { AnimationEffect, CanvasElement, ElementAnimation } from '../types'

export type AnimationKind = 'entrance' | 'emphasis' | 'exit' | 'media'

export const ENTRANCE_EFFECTS: AnimationEffect[] = [
  'fade',
  'fly-up',
  'fly-down',
  'fly-left',
  'fly-right',
  'zoom',
  'wipe',
  'typewriter',
]
export const EMPHASIS_EFFECTS: AnimationEffect[] = ['pulse', 'spin', 'grow', 'teeter']
export const EXIT_EFFECTS: AnimationEffect[] = [
  'disappear',
  'fade-out',
  'fly-out-down',
  'fly-out-up',
  'fly-out-left',
  'fly-out-right',
  'wipe-out',
  'zoom-out',
  'shrink-turn',
]
const MEDIA_EFFECTS: AnimationEffect[] = ['play', 'pause', 'stop']

/** what an effect does to its element: brings it in, stresses it, takes it out */
export function animationKind(effect: AnimationEffect): AnimationKind {
  if (EMPHASIS_EFFECTS.includes(effect)) return 'emphasis'
  if (EXIT_EFFECTS.includes(effect)) return 'exit'
  if (MEDIA_EFFECTS.includes(effect)) return 'media'
  return 'entrance'
}

/** every effect of an element: its first one, then the ones added after it */
export function effectsOf(el: Pick<CanvasElement, 'animation' | 'animations'>): ElementAnimation[] {
  return [...(el.animation ? [el.animation] : []), ...(el.animations ?? [])]
}

/** store a list of effects back on an element: the first one, then the rest */
export function setEffects(el: CanvasElement, effects: ElementAnimation[]): void {
  const [first, ...rest] = effects
  if (first) el.animation = first
  else delete el.animation
  if (rest.length) el.animations = rest
  else delete el.animations
}

/** the next free play order on a page of elements */
export function nextOrder(els: readonly CanvasElement[]): number {
  const orders = els.flatMap((el) => effectsOf(el).map((a) => a.order))
  return Math.max(-1, ...orders) + 1
}
