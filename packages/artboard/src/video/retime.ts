// SPDX-License-Identifier: Apache-2.0
// Retiming a video scene's steps (docs/spec/video.md, 3, Retiming is pure): the absolute
// start of each automatic step on the scene's clock, writing a new start or duration for
// one step so every other step keeps its start, and snapping a dragged time.
import { effectsOf } from '../animation/effects'
import type { CanvasElement, ElementAnimation, Page } from '../types'

/** one of an element's effects: the element's id and the effect's index in `effectsOf` */
export interface StepRef {
  id: string
  index: number
}

/** an automatic step of a scene, where it starts and what it plays */
export interface AutoStep extends StepRef {
  el: CanvasElement
  a: ElementAnimation
  /** ms on the scene's clock: the chain of delays (motion.md, 1.9) plus the element's start */
  start: number
  /** ms on the page's chain of delays alone */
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
 * `buildTimeline` sorts them), each with its absolute start.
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
    chain += Math.max(0, s.a.delay)
    return { ...s, chain, start: chain + s.shift }
  })
}

/** where the scene's automatic sequence ends (its loops start then), ms on the scene's clock */
export function autoEnd(steps: readonly Pick<AutoStep, 'start' | 'a'>[]): number {
  let end = 0
  for (const s of steps) end = Math.max(end, s.start + s.a.duration)
  return end
}

/**
 * A new start (ms on the scene's clock) or duration for the step `ref`, written into `page`
 * (a draft: it is changed in place): the scene's automatic steps take new `order`s and
 * `delay`s so every other step keeps its absolute start; a step moved past another swaps
 * places with it in the order. A synced step (`sync`) that is moved stops following its
 * element. Returns false when `ref` is not an automatic step of the page.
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
  moved.chain = Math.max(0, Math.round(change.start) - moved.shift)
  delete moved.a.sync
  // the steps by their chain starts; a tie keeps the step that was there first in front
  const placed = steps
    .map((s, k) => ({ s, k: s === moved ? k + 0.5 : k }))
    .sort((x, y) => x.s.chain - y.s.chain || x.k - y.k)
  let prev = 0
  placed.forEach(({ s }, order) => {
    s.a.order = order
    s.a.delay = s.chain - prev
    prev = s.chain
  })
  return true
}

/** how a dragged time snaps (docs/spec/video.md, 3: on by default) */
export interface SnapOptions {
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
