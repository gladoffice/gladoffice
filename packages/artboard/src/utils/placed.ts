// SPDX-License-Identifier: Apache-2.0
import type { CanvasElement } from '../types'

/** an element where it is drawn on the page (groups' children offset by the group) */
export interface Placed {
  el: CanvasElement
  x: number
  y: number
}

/** every element in paint order, groups before their children */
export function placedElements(els: CanvasElement[], dx = 0, dy = 0, out: Placed[] = []) {
  for (const el of els) {
    out.push({ el, x: dx + el.x, y: dy + el.y })
    if (el.type === 'group') placedElements(el.children, dx + el.x, dy + el.y, out)
  }
  return out
}
