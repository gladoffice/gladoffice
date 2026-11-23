// SPDX-License-Identifier: Apache-2.0
// Drawing a thumbnail a few elements at a time, in idle periods (docs/spec/editors.md,
// Canvas performance): a page's render takes 60–130 ms in one go, too long for one task.
import type { CanvasElement } from '../../types'

/** How many elements a list draws, each group's children counted. */
export function countElements(els: readonly CanvasElement[]): number {
  let n = 0
  for (const el of els) n += 1 + (el.type === 'group' ? countElements(el.children) : 0)
  return n
}

/**
 * The first `n` elements of a list in drawing order, a group before its children: the
 * same objects (the same list) where all of them are in, so what is drawn stays drawn.
 */
export function firstElements(els: CanvasElement[], n: number): CanvasElement[] {
  let left = n
  const take = (list: CanvasElement[]): CanvasElement[] => {
    const out: CanvasElement[] = []
    for (const el of list) {
      if (left <= 0) break
      left--
      if (el.type !== 'group') out.push(el)
      else {
        const children = take(el.children)
        out.push(children === el.children ? el : { ...el, children })
      }
    }
    return out.length === list.length && out.every((el, i) => el === list[i]) ? list : out
  }
  return take(els)
}

/**
 * milliseconds of drawing in a slice that has no idle period to fill: called after the idle
 * callback's timeout, or where the browser has no idle callbacks
 */
const SLICE = 8

/**
 * One idle step for `whenIdleSlices`: draws one element more at a time (`drawTo(n)` draws
 * the first `n`) while the idle period lasts (`SLICE` ms without one), stopping when the
 * last element's time would not fit again (elements differ: a group's own box costs little,
 * a drawn stitch outline much), and at least one. The whole period, not a few ms of it:
 * every slice costs the editor a frame (style, layout, layerizing the whole page: 20-60 ms
 * in the video editor), so small slices drew a thumbnail in tens of frames. True while some
 * are left; the last go draws the whole page (`drawTo(Infinity)`), which may have changed
 * meanwhile.
 */
export function sliceDrawer(
  total: () => number,
  drawTo: (n: number) => void,
  clock: () => number = () => performance.now(),
): (deadline?: IdleDeadline) => boolean {
  let drawn = 0
  return (deadline) => {
    const start = clock()
    const room = deadline && !deadline.didTimeout ? deadline.timeRemaining() : SLICE
    while (drawn < total()) {
      const at = clock()
      drawTo(++drawn)
      const now = clock()
      if (now - start + (now - at) >= room) break
    }
    if (drawn < total()) return true
    drawTo(Infinity)
    return false
  }
}
