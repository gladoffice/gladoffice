// SPDX-License-Identifier: Apache-2.0
// A slide's clicks turned into a timeline with pause points, and back
// (docs/spec/editors/design-animation.md, Animated presentations).
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { SCENE_DEFAULT } from '../video/model'
import { animationKind, effectsOf, setEffects } from './effects'
import { easing } from './easing'
import { pathPoints } from './effects/path'
import { fitTimeline, joined, pausesOf } from './slide-timeline'
import { buildTimeline, groupEnd } from './timeline'
import { timedElements } from './timeline-starts'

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

const elementsOf = (page: Page) => timedElements(page).map(({ el }) => el)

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
        // a click on another element starts it, on a clock or not
      } else if (from.clickOn && els.has(from.clickOn)) continue
      else if (from.byParagraph && s.paragraph !== undefined) {
        const { byParagraph: _, ...a } = from
        // the build sounds once
        if (s.more) delete a.sound
        const params = { ...from.params, paragraph: s.paragraph }
        steps.push({ el, from, a: { ...a, params }, start })
      } else if (!s.more) steps.push({ el, from, a: { ...from }, start })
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

/**
 * Delay each step so that it starts when `steps` says, its group from `bases`: a delay counts
 * from the step before in the built group, which may be a chart's part or start later (then
 * the delay is negative)
 */
function settle(page: Page, steps: readonly Placed[], bases: readonly number[]): void {
  const els = new Map(elementsOf(page).map((el) => [el.id, el]))
  const wanted = new Map(steps.map((s) => [s.a, s.start]))
  const { auto, clicks } = buildTimeline(page)
  ;[auto, ...clicks].forEach((group, n) => {
    let at = bases[n]!
    for (const s of group) {
      at += s.delay
      if (s.chartPart || s.member) continue
      const a = effectsOf(els.get(s.id)!)[s.index ?? 0]!
      const start = wanted.get(a) ?? at
      a.delay += start - at
      at = start
    }
  })
}

/** a path's data through these points, counted from the first or from 0,0; none that lie straight between others, but where it turns back */
function pathOf(points: readonly { x: number; y: number }[], own = false): string {
  const from = own ? points[0]! : { x: 0, y: 0 }
  const bends = points.filter((p, i) => {
    const [a, b] = [points[i - 1], points[i + 1]]
    if (!a || !b) return true
    const [to, on] = [
      { x: p.x - a.x, y: p.y - a.y },
      { x: b.x - p.x, y: b.y - p.y },
    ]
    return Math.abs(to.x * on.y - to.y * on.x) > 0.001 || to.x * on.x + to.y * on.y < 0
  })
  return bends
    .map(({ x, y }, i) => `${i ? 'L' : 'M'} ${r3(x - from.x)} ${r3(y - from.y)}`)
    .join(' ')
}
const r3 = (n: number) => Math.round(n * 1000) / 1000

/**
 * Stand still at each pause point, as the show does: a clip that plays is paused and goes on after
 * the click, and a motion path is two, up to the pause point and from there. Any other effect
 * runs to its end.
 */
function stopAtPauses(steps: Placed[], pauses: readonly number[]): void {
  for (const at of pauses) {
    for (const el of new Set(steps.map((s) => s.el))) {
      if (el.type !== 'media' || el.music) continue
      const own = steps.filter(
        (s) => s.el === el && s.start < at && /^(play|pause|stop)$/.test(s.a.effect),
      )
      own.sort((x, y) => x.start - y.start)
      let since: number | undefined
      let heard = 0
      for (const { a, start } of own) {
        if (since !== undefined && a.effect !== 'play') heard += start - since
        since = a.effect === 'play' ? (since ?? start) : undefined
        if (a.effect === 'stop') heard = 0
      }
      if (since === undefined) continue
      if (!el.loop && el.duration && heard + at - since >= el.duration) continue
      const add = (effect: 'play' | 'pause', start: number) => {
        const a: ElementAnimation = { effect, duration: 0, delay: 0, trigger: 'auto', order: 0 }
        steps.push({ el, a, start })
      }
      add('pause', at - 1)
      add('play', at)
    }
    for (const s of [...steps]) {
      const { a, start } = s
      if (a.effect !== 'path' || !a.path || start >= at || start + a.duration <= at) continue
      const share = easing(a.easing ?? 'ease-in-out')((at - start) / a.duration)
      const points = pathPoints(a.path, 100)
      const cut = Math.min(99, Math.max(1, Math.round(share * 100)))
      const { pptxPreset: _, sound: __, ...rest } = a
      s.a = { ...a, path: pathOf(points.slice(0, cut + 1)), duration: at - start }
      delete s.a.pptxPreset
      steps.push({
        ...s,
        a: {
          ...rest,
          path: pathOf(points.slice(cut), true),
          duration: start + a.duration - at,
        },
        start: at,
      })
    }
  }
}

/**
 * Take the slide off its clock (a draft, changed in place): each pause point becomes a click, but
 * for one nothing starts after. `still`: what plays over one stops there, where it can.
 */
export function toClicks(page: Page, still = false): void {
  const { timeline } = page
  if (!timeline) return
  const { steps } = placed(page)
  const pauses = pausesOf(timeline)
  if (still) stopAtPauses(steps, pauses)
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
  steps.forEach((s, order) => {
    const k = groupOf(s)
    // the steps of one click share its order
    Object.assign(
      s.a,
      k ? { trigger: 'click', order: steps.length + k } : { trigger: 'auto', order },
    )
    s.a.delay = 0
    delete s.a.at
    delete s.a.sync
  })
  put(page, steps)
  const notes = timeline.segments.reduce((all, s) => joined(all, s.notes), page.notes)
  if (notes) page.notes = notes
  delete page.timeline
  settle(page, steps, [0, ...pauses.filter((_, k) => steps.some((s) => groupOf(s) === k + 1))])
}

/** the page as a reader without slide timelines plays it: with clicks (a copy, or the page itself) */
export function clicksOnly(page: Page, still = false): Page {
  if (!page.timeline) return page
  const copy = JSON.parse(JSON.stringify(page)) as Page
  toClicks(copy, still)
  return copy
}
