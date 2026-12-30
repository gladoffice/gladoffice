// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
// Absolute starts of automatic steps and the chain of delays (split from timeline.ts).
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { effectsOf } from './effects'
import type { Step } from './timeline-types'

/** an automatic step's absolute start on the page's clock, if it has one (docs/spec/video.md, 1) */
export const startAt = (a: Pick<ElementAnimation, 'trigger' | 'at'>): number | undefined =>
  a.trigger === 'auto' && typeof a.at === 'number' && Number.isFinite(a.at) && a.at >= 0
    ? a.at
    : undefined

// Absolute starts of a page's automatic steps and `toChain` (video.md, 1): here, not in
// video/, so the PowerPoint export (in Design's and Slides' first open) needs no Video
// code and no chunk of its own (video.md, Feature switch); video/retime.ts builds on them.

/** one of an element's effects: the element's id and the effect's index in `effectsOf` */
export interface StepRef {
  id: string
  index: number
}

/** an automatic step of a scene, where it starts and what it plays */
export interface AutoStep extends StepRef {
  el: CanvasElement
  a: ElementAnimation
  /**
   * ms on the scene's clock: its `at`, else the chain of delays (motion.md, 1.9, restarted
   * at the last `at` before it) plus the element's start
   */
  start: number
  /** ms on the page's chain of delays alone (a step with `at`: its `at`) */
  chain: number
  /** the element's start (its own time's, else its group's): its steps count from it */
  shift: number
}

/** a step that plays with the page: automatic, or a click step (played as automatic in a video) */
const automatic = (a: ElementAnimation) => a.trigger === 'auto' || a.trigger === 'click'

/** every shown element (groups' children too) with the start its steps count from, in document order */
export function timedElements(page: Page): { el: CanvasElement; shift: number }[] {
  const out: { el: CanvasElement; shift: number }[] = []
  const walk = (els: CanvasElement[], from: number) => {
    for (const el of els) {
      if (el.hidden) continue
      const shift = el.time?.start ?? from
      out.push({ el, shift })
      if (el.type === 'group') walk(el.children, shift)
    }
  }
  walk(page.elements, 0)
  return out
}

/**
 * The scene's automatic steps in play order (ascending `order`, ties in document order, as
 * `buildTimeline` sorts them), each with its absolute start (a synced step: where the
 * chain puts it, not where its sync does). `clicks: false`: without the click steps, which
 * play with the page only in a video.
 */
export function autoSteps(page: Page, { clicks = true } = {}): AutoStep[] {
  const found: Omit<AutoStep, 'start' | 'chain'>[] = []
  for (const { el, shift } of timedElements(page))
    effectsOf(el).forEach((a, index) => {
      if (automatic(a) && (clicks || a.trigger === 'auto'))
        found.push({ id: el.id, index, el, a, shift })
    })
  const sorted = found
    .map((s, k) => ({ s, k }))
    .sort((x, y) => x.s.a.order - y.s.a.order || x.k - y.k)
  let chain = 0
  return sorted.map(({ s }) => {
    const at = startAt(s.a)
    if (at !== undefined) return { ...s, chain: (chain = at), start: at }
    chain += Math.max(0, s.a.delay)
    return { ...s, chain, start: chain + s.shift }
  })
}

/**
 * Every automatic step of `page` (a draft, changed in place) without `at`, its `order` and
 * `delay` rewritten so it keeps its start (docs/spec/video.md, 1): on the chain plus its
 * element's start, or (`times: false`, PowerPoint, which plays no element times, and its
 * click steps on clicks) on the
 * chain alone. Synced steps go last in the order with their own delay (their offset from
 * the element they follow).
 */
export function toChain(page: Page, { times = true }: { times?: boolean } = {}): void {
  const steps = autoSteps(page, { clicks: times }).map((s, k) => ({
    s,
    k,
    chain: Math.max(0, times ? s.start - s.shift : (startAt(s.a) ?? s.start - s.shift)),
    synced: s.a.sync !== undefined && startAt(s.a) === undefined,
  }))
  const chained = steps.filter((x) => !x.synced).sort((x, y) => x.chain - y.chain || x.k - y.k)
  let prev = 0
  chained.forEach(({ s, chain }, order) => {
    s.a.order = order
    s.a.delay = chain - prev
    prev = chain
  })
  steps.filter((x) => x.synced).forEach(({ s }, k) => (s.a.order = chained.length + k))
  for (const { s } of steps) delete s.a.at
}

/**
 * Automatic steps (in play order) with their absolute starts (docs/spec/video.md, 1,
 * Absolute starts): a step with `at` starts then and the chain restarts there, so a later
 * step without one counts its delay from it; a paragraph's, a chart part's or a member's
 * step keeps its place after its first step. The steps in their order of starts, their
 * delays chained again.
 */
export function fromAt(steps: Step[], source: Map<Step, { a: ElementAnimation }>): Step[] {
  const atOf = (s: Step) =>
    s.more || s.chartPart || s.member ? undefined : startAt(source.get(s)!.a)
  if (!steps.some((s) => atOf(s) !== undefined)) return steps
  let clock = 0
  const placed = steps.map((s, i) => ({ s, i, at: (clock = atOf(s) ?? clock + s.delay) }))
  placed.sort((x, y) => x.at - y.at || x.i - y.i)
  let prev = 0
  return placed.map(({ s, at }) => {
    s.delay = at - prev
    prev = at
    return s
  })
}

/** auto steps with each later paragraph after everything before it has finished */
export function autoInTurn(steps: Step[]): Step[] {
  const firsts = steps.filter((s) => !s.more)
  const mores = steps.filter((s) => s.more)
  let start = 0
  let end = 0
  for (const s of firsts) {
    start += s.delay
    end = Math.max(end, start + s.duration)
  }
  const out = [...firsts]
  for (const s of mores) {
    s.delay = Math.max(0, end - start)
    out.push(s)
    start = end
    end = start + s.duration
  }
  return out
}
