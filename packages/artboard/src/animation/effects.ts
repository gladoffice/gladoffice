// SPDX-License-Identifier: Apache-2.0
// Animation effects by kind (docs/spec/editors.md, Emphasis and exit animations).
import type { AnimationEffect, CanvasElement, ElementAnimation } from '../types'

export type AnimationKind = 'entrance' | 'emphasis' | 'exit' | 'media' | 'path'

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
  if (effect === 'path') return 'path'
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

const withSlide = (a: ElementAnimation) => a.effect === 'play' && a.trigger === 'auto'

/** Does a clip start with the slide (a Play effect that runs with the page, any of its effects)? */
export function playsWithSlide(el: Pick<CanvasElement, 'animation' | 'animations'>): boolean {
  return effectsOf(el).some(withSlide)
}

/** Start a clip with the slide (a Play effect first, at `order`) or stop doing so. */
export function setPlaysWithSlide(el: CanvasElement, on: boolean, order: number): void {
  const rest = effectsOf(el).filter((a) => !withSlide(a))
  const play: ElementAnimation = { effect: 'play', trigger: 'auto', duration: 0, delay: 0, order }
  setEffects(el, on ? [play, ...rest] : rest)
}

/** the next free play order on a page of elements */
export function nextOrder(els: readonly CanvasElement[]): number {
  const orders = els.flatMap((el) => effectsOf(el).map((a) => a.order))
  return Math.max(-1, ...orders) + 1
}

/** PowerPoint's Motion Paths gallery, sized to the page (a quarter of its width) */
export function motionPaths(width: number): { id: string; label: string; path: string }[] {
  const d = Math.round(width / 4)
  const r = Math.round(d / 2)
  // a circle as four cubic arcs (k = 0.5523), starting and ending where the element is
  const k = Math.round(r * 0.5523)
  return [
    { id: 'right', label: 'Line right', path: `M0 0 L${d} 0` },
    { id: 'down', label: 'Line down', path: `M0 0 L0 ${d}` },
    { id: 'diagonal', label: 'Diagonal down right', path: `M0 0 L${d} ${d}` },
    {
      id: 'circle',
      label: 'Circle',
      path: `M0 0 C${k} 0 ${r} ${r - k} ${r} ${r} C${r} ${r + k} ${k} ${2 * r} 0 ${2 * r} C${-k} ${2 * r} ${-r} ${r + k} ${-r} ${r} C${-r} ${r - k} ${-k} 0 0 0 Z`,
    },
    {
      id: 'zigzag',
      label: 'Zigzag',
      path: `M0 0 L${r / 2} ${r / 2} L${r} 0 L${(3 * r) / 2} ${r / 2} L${2 * r} 0`,
    },
  ]
}
