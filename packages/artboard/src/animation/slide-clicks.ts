// SPDX-License-Identifier: Apache-2.0
// A slide's clicks turned into a timeline with pause points, and back
// (docs/spec/editors/design-animation.md, Animated presentations).
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { SCENE_DEFAULT } from '../video/model'
import { animationKind, effectsOf, setEffects } from './effects'
import { fitTimeline, joined, pausesOf } from './slide-timeline'
import { buildTimeline, groupEnd } from './timeline'

/** room for a click whose build before it takes no time, ms */
const BEAT = 500

/** an effect of an element that plays by itself or on the slide's clicks, and when */
interface Placed {
  el: CanvasElement
  /** the effect it is or comes from; none: a clip that plays by itself */
  from?: ElementAnimation
  a: ElementAnimation
  start: number
}

function elementsOf(page: Page): CanvasElement[] {
  const walk = (els: CanvasElement[]): CanvasElement[] =>
    els.flatMap((el) => (el.hidden ? [] : [el, ...(el.type === 'group' ? walk(el.children) : [])]))
  return walk(page.elements)
}

/**
 * The page's automatic steps and its clicks' on one clock, each click where the build before
 * it ends; a by-paragraph build as a step for each paragraph. `clicks`: where each click is.
 */
function placed(page: Page): { steps: Placed[]; clicks: number[]; end: number } {
  const els = new Map(elementsOf(page).map((el) => [el.id, el]))
  const timeline = buildTimeline(page)
  const steps: Placed[] = []
  const clicks: number[] = []
  let clock = 0
  ;[timeline.auto, ...timeline.clicks].forEach((group, n) => {
    if (n) clicks.push((clock = Math.max(clock, (clicks.at(-1) ?? 0) + BEAT)))
    let start = clock
    for (const s of group) {
      start += s.delay
      const el = els.get(s.id)
      if (!el || s.chartPart || s.member) continue
      const from = effectsOf(el)[s.index ?? 0]
      // a clip without commands plays by itself (docs/spec/video.md, 11)
      if (from?.effect !== s.effect) {
        const a = { effect: s.effect, duration: 0, delay: 0, trigger: 'auto', order: 0 }
        steps.push({ el, a: a as ElementAnimation, start })
      } else if (from.byParagraph && s.paragraph !== undefined) {
        const { byParagraph: _, ...a } = from
        const params = { ...from.params, paragraph: s.paragraph }
        steps.push({ el, from, a: { ...a, params }, start })
      } else if (!s.more && from.clickOn === undefined)
        steps.push({ el, from, a: { ...from }, start })
    }
    clock = Math.ceil((clock + groupEnd(group)) / 100) * 100
  })
  return { steps, clicks, end: Math.max(clock, (clicks.at(-1) ?? 0) + BEAT) }
}

/** write the steps back: each in its effect's place, new ones after the element's others */
function put(page: Page, steps: readonly Placed[]): void {
  for (const el of elementsOf(page)) {
    const own = steps.filter((s) => s.el === el)
    if (!own.length) continue
    const kept = effectsOf(el).flatMap((a) => {
      const now = own.filter((s) => s.from === a)
      return now.length ? now.map((s) => s.a) : [a]
    })
    setEffects(el, [...kept, ...own.flatMap((s) => (s.from ? [] : [s.a]))])
  }
}

/** put the slide (a draft, changed in place) on a clock: each click becomes a pause point */
export function toTimeline(page: Page): void {
  if (page.timeline) return
  const { steps, clicks, end } = placed(page)
  steps.sort((x, y) => x.start - y.start)
  steps.forEach((s, order) => {
    delete s.a.sync
    Object.assign(s.a, { trigger: 'auto', at: s.start, delay: 0, order })
  })
  put(page, steps)
  page.timeline = fitTimeline({
    length: steps.length ? end : SCENE_DEFAULT,
    segments: [0, ...clicks].map((start) => ({ start })),
  })
}

/** take the slide off its clock (a draft, changed in place): each pause point becomes a click */
export function toClicks(page: Page): void {
  const { timeline } = page
  if (!timeline) return
  const { steps } = placed(page)
  const pauses = pausesOf(timeline)
  const elements = elementsOf(page)
  for (const el of elements) {
    const { start = 0, end = timeline.length } = el.time ?? {}
    const edges = steps
      .filter((s) => s.el === el && ['entrance', 'exit'].includes(animationKind(s.a.effect)))
      .sort((x, y) => x.start - y.start)
    const add = (effect: 'fade' | 'disappear', at: number) => {
      const a: ElementAnimation = { effect, duration: 1, delay: 0, trigger: 'auto', order: 0 }
      steps.push({ el, a, start: at })
    }
    if (start > 0 && (!edges[0] || animationKind(edges[0].a.effect) === 'exit')) add('fade', start)
    if (end < timeline.length) add('disappear', end)
    delete el.time
  }
  const groupOf = (s: Placed) => pauses.filter((at) => at <= s.start).length
  steps.sort((x, y) => x.start - y.start)
  let order = 0
  let prev = 0
  for (const s of steps.filter((s) => !groupOf(s))) {
    Object.assign(s.a, { trigger: 'auto', order: order++, delay: s.start - prev })
    prev = s.start
  }
  // the steps of one click share its order, which plays them in the page's order: a delay
  // counts from the step before there, so it may be negative
  pauses.forEach((pause, k) => {
    prev = pause
    const own = steps.filter((s) => groupOf(s) === k + 1)
    for (const el of elements)
      for (const s of own.filter((s) => s.el === el)) {
        Object.assign(s.a, { trigger: 'click', order: order + k, delay: s.start - prev })
        prev = s.start
      }
  })
  for (const { a } of steps) {
    delete a.at
    delete a.sync
  }
  put(page, steps)
  const notes = timeline.segments.reduce((all, s) => joined(all, s.notes), page.notes)
  if (notes) page.notes = notes
  delete page.timeline
}

/** the page as a reader without slide timelines plays it: with clicks (a copy, or the page itself) */
export function clicksOnly(page: Page): Page {
  if (!page.timeline) return page
  const copy = JSON.parse(JSON.stringify(page)) as Page
  toClicks(copy)
  return copy
}
