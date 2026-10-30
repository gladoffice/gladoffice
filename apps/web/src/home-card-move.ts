// SPDX-License-Identifier: Apache-2.0
// Home's card move motion (docs/spec/shell.md, Home choices › Card move motion): a FLIP
// move for Svelte's `animate:` directive on the keyed create cards. Only the cards a
// Move swaps glide; every other change of the list (hide and restore, which have their
// own View Transition) leaves the cards where the browser puts them.
import { cubicOut } from 'svelte/easing'
import type { AnimationConfig } from 'svelte/animate'

/** the event a moving card's slot fires on each frame, for tooltips placed beside it */
export const CARD_MOVE_EVENT = 'cardmove'
const DURATION = 300
const moving = new Set<string>()

/** Mark the cards the next update swaps, so only they animate. */
export function expectCardMove(...ids: string[]): void {
  moving.clear()
  for (const id of ids) moving.add(id)
}

/** the `animate:` function for a create slot: a translation from its old place, no resize */
export function cardMove(
  node: Element,
  { from, to }: { from: DOMRect; to: DOMRect },
): AnimationConfig {
  const id = node.querySelector<HTMLElement>('.create-card')?.dataset.kind ?? ''
  if (!moving.delete(id) || matchMedia('(prefers-reduced-motion: reduce)').matches)
    return { duration: 0 }
  const dx = from.left - to.left
  const dy = from.top - to.top
  return {
    duration: DURATION,
    easing: cubicOut,
    css: (_t, u) => `transform: translate(${u * dx}px, ${u * dy}px)`,
    tick: () => node.dispatchEvent(new Event(CARD_MOVE_EVENT)),
  }
}
