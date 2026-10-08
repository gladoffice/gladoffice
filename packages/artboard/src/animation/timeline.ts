// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { AnimationEffect, CanvasElement, Page } from '../types'

export interface Step {
  id: string
  effect: AnimationEffect
  duration: number
  /** ms after the previous step of the same group starts (the first: after the group starts) */
  delay: number
}

/** what plays when a page appears (`auto`) and on each click / next key (`clicks`) */
export interface Timeline {
  auto: Step[]
  clicks: Step[][]
}

/** Collects the page's animations (groups and their children included) in play order:
 * ascending `order`, ties kept in document order. Click elements that share an `order` are
 * revealed by the same click (a number and its label, a multi-selection). */
export function buildTimeline(page: Page): Timeline {
  const found: { el: CanvasElement; index: number }[] = []
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.hidden) continue
      if (el.animation) found.push({ el, index: found.length })
      if (el.type === 'group') walk(el.children)
    }
  }
  walk(page.elements)
  found.sort(
    (a, b) => (a.el.animation?.order ?? 0) - (b.el.animation?.order ?? 0) || a.index - b.index,
  )

  const timeline: Timeline = { auto: [], clicks: [] }
  let lastClickOrder: number | null = null
  for (const { el } of found) {
    const a = el.animation
    if (!a) continue
    const step: Step = { id: el.id, effect: a.effect, duration: a.duration, delay: a.delay }
    if (a.trigger !== 'click') timeline.auto.push(step)
    else if (a.order === lastClickOrder) timeline.clicks[timeline.clicks.length - 1].push(step)
    else {
      timeline.clicks.push([step])
      lastClickOrder = a.order
    }
  }
  return timeline
}

export function hasAnimations(t: Timeline): boolean {
  return t.auto.length > 0 || t.clicks.length > 0
}
