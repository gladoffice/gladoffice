// SPDX-License-Identifier: Apache-2.0
// Retiming a video scene's steps (docs/spec/video.md, 3, Retiming is pure): the absolute
// start of each automatic step on the scene's clock, writing a new start or duration for
// one step so every other step keeps its start, steps to and from absolute starts (`at`,
// video.md 1), and snapping a dragged time.
import { effectsOf } from '../animation/effects'
import { startAt } from '../animation/timeline'
import type { CanvasElement, ElementAnimation, Page } from '../types'

/** one of an element's effects: the element's id and the effect's index in `effectsOf` */
export interface StepRef {
  id: string
  index: number
}

/** an automatic step of a scene, where it starts and what it plays */
interface AutoStep extends StepRef {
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
 * chain puts it, not where its sync does).
 */
export function autoSteps(page: Page): AutoStep[] {
  const found: Omit<AutoStep, 'start' | 'chain'>[] = []
  for (const { el, shift } of timedElements(page))
    effectsOf(el).forEach((a, index) => {
      if (automatic(a)) found.push({ id: el.id, index, el, a, shift })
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
 * Every automatic step of `page` (a draft, changed in place) given its start as `at`
 * (docs/spec/video.md, 1, Absolute starts): a click step becomes automatic, as a video
 * plays it; a synced step keeps following its element. Every step keeps its start.
 */
export function toAbsolute(page: Page): void {
  for (const s of autoSteps(page)) {
    if (s.a.sync !== undefined && startAt(s.a) === undefined) continue
    s.a.trigger = 'auto'
    s.a.at = s.start
  }
}

/**
 * Every automatic step of `page` (a draft, changed in place) without `at`, its `order` and
 * `delay` rewritten so it keeps its start (docs/spec/video.md, 1): on the chain plus its
 * element's start, or (`times: false`, PowerPoint, which plays no element times) on the
 * chain alone. Synced steps go last in the order with their own delay (their offset from
 * the element they follow).
 */
export function toChain(page: Page, { times = true }: { times?: boolean } = {}): void {
  const steps = autoSteps(page).map((s, k) => ({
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

/** where the scene's automatic sequence ends (its loops start then), ms on the scene's clock */
export function autoEnd(steps: readonly Pick<AutoStep, 'start' | 'a'>[]): number {
  let end = 0
  for (const s of steps) end = Math.max(end, s.start + s.a.duration)
  return end
}

/**
 * A new start (ms on the scene's clock, never before its element's start) or duration for
 * the step `ref`, written into `page` (a draft: it is changed in place): the scene's
 * automatic steps take their starts as `at` (`toAbsolute`), the moved one its new start, so
 * no other step moves; their `order` follows their starts (a step moved past another
 * swaps places with it). A synced step that is moved stops following its element.
 * Returns false when `ref` is not an automatic step of the page.
 */
export function retime(
  page: Page,
  ref: StepRef,
  change: { start?: number; duration?: number },
): boolean {
  const steps = autoSteps(page)
  const moved = steps.find((s) => s.id === ref.id && s.index === ref.index)
  if (!moved) return false
  if (change.duration !== undefined) moved.a.duration = Math.max(0, Math.round(change.duration))
  if (change.start === undefined) return true
  toAbsolute(page)
  delete moved.a.sync
  moved.a.trigger = 'auto'
  moved.a.at = Math.max(moved.shift, Math.round(change.start))
  // the order by start; a tie keeps the step that was there first in front
  steps
    .map((s, k) => ({ s, k: s === moved ? k + 0.5 : k, at: s.a.at ?? s.start }))
    .sort((x, y) => x.at - y.at || x.k - y.k)
    .forEach(({ s }, order) => (s.a.order = order))
  return true
}

/** how a dragged time snaps (docs/spec/video.md, 3: on by default) */
interface SnapOptions {
  /** times it snaps to (the playhead, other bars' edges, scene ends), ms */
  targets: readonly number[]
  /** the distance it snaps from, ms (a few pixels at the timeline's zoom) */
  tolerance: number
  /** off: whole ms */
  on?: boolean
  /** the grid it falls on away from a target, ms */
  grid?: number
}

/** the target nearest `ms` within the tolerance, or null */
function nearest(ms: number, opts: SnapOptions): number | null {
  let best: number | null = null
  for (const t of opts.targets)
    if (
      Math.abs(t - ms) <= opts.tolerance &&
      (best === null || Math.abs(t - ms) < Math.abs(best - ms))
    )
      best = t
  return best
}

/** a dragged time: the nearest target within `tolerance`, else the nearest 100 ms */
export function snapTime(ms: number, opts: SnapOptions): number {
  if (opts.on === false) return Math.round(ms)
  const best = nearest(ms, opts)
  if (best !== null) return best
  const grid = opts.grid ?? 100
  return Math.round(ms / grid) * grid
}

/**
 * A dragged bar (`start` to `start + length`): snapped by whichever of its edges lands
 * nearer a target, else its start on the grid; the bar keeps its length.
 */
export function snapBar(start: number, length: number, opts: SnapOptions): number {
  if (opts.on === false) return Math.round(start)
  const a = nearest(start, opts)
  const b = nearest(start + length, opts)
  if (a !== null && (b === null || Math.abs(a - start) <= Math.abs(b - start - length))) return a
  if (b !== null) return b - length
  return snapTime(start, { ...opts, targets: [] })
}
