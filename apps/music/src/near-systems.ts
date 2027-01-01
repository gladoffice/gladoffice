// SPDX-License-Identifier: Apache-2.0
import { nearView } from '@gladoffice/ui/in-view'

/** A score of more systems keeps only those near the view: a symphony's make a million elements. */
export const ALL_KEPT = 60

const watched = new WeakMap<HTMLElement, () => void>()

/**
 * Draws a system and returns what `draw` does (its positions, which stay). In a long score
 * the drawing is taken away while the system is far from the view, and made again near it. It
 * takes the system's `spec`, as a function of the caller's would keep the layout of every one.
 */
export function drawNear<S, T>(
  target: HTMLElement,
  systems: number,
  spec: S,
  draw: (target: HTMLElement, spec: S) => T,
): T {
  watched.get(target)?.()
  watched.delete(target)
  const positions = draw(target, spec)
  if (systems > ALL_KEPT) {
    const stop = nearView(
      (near) => {
        if (!near) target.replaceChildren()
        else if (!target.firstChild) draw(target, spec)
      },
      { root: target.closest('.music-score'), rootMargin: '1500px 0px' },
    )(target)
    if (stop) watched.set(target, stop)
  }
  return positions
}
