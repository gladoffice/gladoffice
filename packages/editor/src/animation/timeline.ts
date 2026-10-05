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
 * ascending `order`, ties kept in document order. Each click element is its own click. */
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
  for (const { el } of found) {
    const a = el.animation
    if (!a) continue
    const step: Step = { id: el.id, effect: a.effect, duration: a.duration, delay: a.delay }
    if (a.trigger === 'click') timeline.clicks.push([step])
    else timeline.auto.push(step)
  }
  return timeline
}

export function hasAnimations(t: Timeline): boolean {
  return t.auto.length > 0 || t.clicks.length > 0
}
