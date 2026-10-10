// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { AnimationEffect, CanvasElement, ElementAnimation, Page } from '../types'
import { effectsOf } from './effects'

interface Step {
  id: string
  effect: AnimationEffect
  duration: number
  /** ms after the previous step of the same group starts (the first: after the group starts) */
  delay: number
  /** which of the element's effects (`effectsOf`) this is */
  index?: number
  /** a motion path's path data */
  path?: string
}

/** what plays when a page appears (`auto`) and on each click / next key (`clicks`) */
export interface Timeline {
  auto: Step[]
  clicks: Step[][]
}

/** Collects the page's animations (groups and their children included; every effect of
 * an element) in play order: ascending `order`, ties kept in document order. Click elements that share an `order` are
 * revealed by the same click (a number and its label, a multi-selection). */
export function buildTimeline(page: Page): Timeline {
  const found: { id: string; a: ElementAnimation; n: number; index: number }[] = []
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.hidden) continue
      effectsOf(el).forEach((a, n) => found.push({ id: el.id, a, n, index: found.length }))
      if (el.type === 'group') walk(el.children)
    }
  }
  walk(page.elements)
  found.sort((x, y) => x.a.order - y.a.order || x.index - y.index)

  const timeline: Timeline = { auto: [], clicks: [] }
  let lastClickOrder: number | null = null
  for (const { id, a, n } of found) {
    const step: Step = { id, effect: a.effect, duration: a.duration, delay: a.delay }
    if (n > 0) step.index = n
    if (a.effect === 'path' && a.path) step.path = a.path
    if (a.trigger !== 'click') timeline.auto.push(step)
    else if (a.order === lastClickOrder) timeline.clicks[timeline.clicks.length - 1].push(step)
    else {
      timeline.clicks.push([step])
      lastClickOrder = a.order
    }
  }
  return timeline
}
