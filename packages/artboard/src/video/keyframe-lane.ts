// SPDX-License-Identifier: Apache-2.0
// The keyframe lane (docs/spec/video.md, 3, Keyframe lane): the keyframes of an element's
// Custom motion steps (`keyframes`, video.md 5) on the scene's clock, and the edits the
// timeline makes to them. Pure: every edit returns a new page and leaves the one given as
// it was. A step's keyframes sit at `start + offset × duration`, its start where the
// timeline draws its segment (retime.ts `autoSteps`).
import { produce } from 'immer'
import { effectsOf, setEffects } from '../animation/effects'
import {
  keyframesAt,
  keyframesParam,
  parseKeyframes,
  type Keyframe,
} from '../animation/effects/keyframes'
import { startAt } from '../animation/timeline'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { TIME_MIN, elementWindow, sceneLength } from './model'
import { autoSteps, retime, timedElements, toAbsolute, type StepRef } from './retime'

/** one keyframe of a step: the step (its element and effect index) and its place in the list */
export interface KeyframeRef extends StepRef {
  key: number
}

/** a keyframe on the lane */
interface LaneKeyframe extends KeyframeRef {
  /** ms on the scene's clock */
  t: number
  keyframe: Keyframe
  /** its step's start (ms on the scene's clock) and duration */
  start: number
  duration: number
}

/** every property a keyframe may hold, as the popover shows them */
export interface KeyframeValues {
  x: number
  y: number
  scale: number
  rotate: number
  opacity: number
  blur: number
  skewX: number
  skewY: number
  inset: [number, number, number, number]
}

/** a keyframe's change: a value sets the property, null leaves it out (an empty field) */
export type KeyframePatch = {
  [K in keyof KeyframeValues]?: KeyframeValues[K] | null
} & { ease?: string | null }

const NUMBERS = ['x', 'y', 'scale', 'rotate', 'opacity', 'blur', 'skewX', 'skewY'] as const
const PROPS = [...NUMBERS, 'inset'] as const
type Prop = (typeof PROPS)[number]

/** a new Custom motion step's length, ms */
const NEW_STEP = 1000

const isCustom = (a: ElementAnimation) => a.effect === 'keyframes'
/** ms on the scene's clock, to a thousandth */
const ms3 = (t: number) => Math.round(t * 1000) / 1000
/** an offset as the lane writes it: 0–1, to a billionth */
const off = (o: number) => Math.min(1, Math.max(0, Math.round(o * 1e9) / 1e9))

/** the scene's Custom motion steps of `ids`, with their starts */
const customSteps = (page: Page, ids: ReadonlySet<string>) =>
  autoSteps(page).filter((s) => ids.has(s.id) && isCustom(s.a))

const stepOf = (page: Page, ref: StepRef) =>
  autoSteps(page).find((s) => s.id === ref.id && s.index === ref.index && isCustom(s.a))

/** the element `id` and its shown descendants' ids (a group's row shows its children's steps) */
function rowIds(page: Page, id: string): Set<string> {
  const out = new Set<string>()
  const add = (el: CanvasElement) => {
    if (el.hidden) return
    out.add(el.id)
    if (el.type === 'group') el.children.forEach(add)
  }
  const el = timedElements(page).find((e) => e.el.id === id)?.el
  if (el) add(el)
  return out
}

/**
 * Each keyframe of the Custom motion steps of the element `elementId` (a group's: its
 * children's too) with its time on the scene's clock, in time order (a tie: the step
 * first in play order, then the list's order).
 */
export function laneKeyframes(page: Page, elementId: string): LaneKeyframe[] {
  return customSteps(page, rowIds(page, elementId))
    .flatMap((s) =>
      parseKeyframes(s.a.params?.kf).map((keyframe, key) => ({
        id: s.id,
        index: s.index,
        key,
        t: ms3(s.start + keyframe.offset * s.a.duration),
        keyframe,
        start: s.start,
        duration: s.a.duration,
      })),
    )
    .map((k, n) => ({ k, n }))
    .sort((a, b) => a.k.t - b.k.t || a.n - b.n)
    .map(({ k }) => k)
}

/** a step's progress at `t` (ms on the scene's clock): 0–1, its run taken as linear */
const progress = (start: number, duration: number, t: number) =>
  duration > 0 ? Math.min(1, Math.max(0, (t - start) / duration)) : t < start ? 0 : 1

/** the properties some keyframe of `list` names */
const named = (list: readonly Keyframe[]): Set<Prop> =>
  new Set(PROPS.filter((p) => list.some((k) => k[p] !== undefined)))

/** the values `list` shows at progress `p`, for the properties it names (the effect's own sampler) */
function sampled(list: readonly Keyframe[], p: number): Omit<Keyframe, 'offset'> {
  const frame = keyframesAt(list, p)
  const names = named(list)
  const out: Omit<Keyframe, 'offset'> = {}
  for (const prop of ['x', 'y', 'scale', 'rotate', 'opacity', 'blur'] as const)
    if (names.has(prop) && frame[prop] !== undefined) out[prop] = frame[prop]
  if (names.has('skewX')) out.skewX = frame.skew?.[0] ?? 0
  if (names.has('skewY')) out.skewY = frame.skew?.[1] ?? 0
  if (names.has('inset') && frame.inset) out.inset = frame.inset
  return out
}

/**
 * `list` with a keyframe at `offset` (0 or 1) holding the frame there, unless one there
 * already names every property the list names
 */
function pinned(list: Keyframe[], offset: 0 | 1): Keyframe[] {
  const names = named(list)
  if (!names.size) return list
  if (list.some((k) => k.offset === offset && [...names].every((p) => k[p] !== undefined)))
    return list
  const pin = { offset, ...sampled(list, offset) }
  return offset === 0 ? [pin, ...list] : [...list, pin]
}

/** keyframes sorted by offset (a tie keeps the list's order) */
const sorted = (list: Keyframe[]) =>
  list
    .map((k, n) => ({ k, n }))
    .sort((a, b) => a.k.offset - b.k.offset || a.n - b.n)
    .map(({ k }) => k)

/** the step `ref`'s effect in a draft page */
function effectIn(page: Page, ref: StepRef): ElementAnimation | undefined {
  const el = timedElements(page).find((e) => e.el.id === ref.id)?.el
  return el ? effectsOf(el)[ref.index] : undefined
}

/** writes `list` into the step `ref` of the draft `page`; the index of `kf` in it */
function write(page: Page, ref: StepRef, list: Keyframe[], kf: Keyframe): number {
  const list2 = sorted(list)
  const a = effectIn(page, ref)!
  a.params = { ...a.params, kf: keyframesParam(list2) }
  return list2.indexOf(kf)
}

/**
 * The step `ref` (start `start`, `duration` long) given a new span `from`–`to` on the
 * scene's clock in the draft `page`, its keyframes rewritten so they keep their times: a
 * later end by its duration alone, an earlier start through `retime` (every automatic step
 * keeps its start).
 */
function respan(
  page: Page,
  ref: StepRef,
  list: Keyframe[],
  span: { start: number; duration: number },
  from: number,
  to: number,
): void {
  const duration = to - from
  for (const k of list)
    k.offset = duration > 0 ? off((span.start + k.offset * span.duration - from) / duration) : 0
  if (from !== span.start) retime(page, ref, { start: from, duration })
  else effectIn(page, ref)!.duration = duration
}

/**
 * A keyframe added at `t` (ms on the scene's clock, within the scene and not before the
 * element's start) on the element `elementId`, holding the values its step shows there:
 * into its Custom motion step that covers `t`, else the nearest one, grown to reach `t`
 * (its frames kept), else a new Custom motion step at `t` (1000 ms, or to the element's end
 * if shorter; one keyframe at rest). The new page and the keyframe added.
 */
export function addKeyframeAt(
  page: Page,
  elementId: string,
  t: number,
  scene = sceneLength(page),
): { page: Page; ref: KeyframeRef } {
  const owner = timedElements(page).find((e) => e.el.id === elementId)
  if (!owner) return { page, ref: { id: elementId, index: -1, key: -1 } }
  const at = Math.round(Math.min(scene, Math.max(owner.shift, 0, t)))
  const steps = customSteps(page, new Set([elementId]))
  const gap = (s: (typeof steps)[number]) =>
    at < s.start ? s.start - at : Math.max(0, at - s.start - s.a.duration)
  const step = steps.reduce<(typeof steps)[number] | undefined>(
    (best, s) => (!best || gap(s) < gap(best) ? s : best),
    undefined,
  )
  let ref: KeyframeRef = { id: elementId, index: -1, key: 0 }
  const next = produce(page, (d) => {
    if (!step) {
      // a new Custom motion step, last in the order, at `at`
      const el = timedElements(d).find((e) => e.el.id === elementId)!.el
      const order = Math.max(-1, ...autoSteps(d).map((s) => s.a.order)) + 1
      const end = elementWindow(el, scene).end
      const effects = effectsOf(el)
      setEffects(el, [
        ...effects,
        {
          effect: 'keyframes',
          trigger: 'auto',
          order,
          delay: 0,
          at,
          duration: Math.max(TIME_MIN, Math.min(NEW_STEP, end - at)),
          params: { kf: keyframesParam([{ offset: 0 }]) },
        },
      ])
      ref = { id: elementId, index: effects.length, key: 0 }
      return
    }
    const span = { start: step.start, duration: step.a.duration }
    let list = parseKeyframes(step.a.params?.kf)
    const end = span.start + span.duration
    let kf: Keyframe
    if (at >= span.start && at <= end) {
      const p = progress(span.start, span.duration, at)
      kf = { offset: off(p), ...sampled(list, p) }
    } else if (at > end) {
      list = pinned(list, 1)
      kf = { offset: 1, ...sampled(list, 1) }
      respan(d, step, list, span, span.start, at)
    } else {
      list = pinned(list, 0)
      kf = { offset: 0, ...sampled(list, 0) }
      respan(d, step, list, span, at, end)
    }
    ref = { id: step.id, index: step.index, key: write(d, step, [...list, kf], kf) }
  })
  return { page: next, ref }
}

/**
 * The keyframe `ref` moved to `t` (ms on the scene's clock, within the scene): past its
 * step's start or end the step grows (its `at` and duration) and the other keyframes keep
 * their times. The new page and where the keyframe now is in its list.
 */
export function moveKeyframe(
  page: Page,
  ref: KeyframeRef,
  t: number,
  scene = sceneLength(page),
): { page: Page; ref: KeyframeRef } {
  const step = stepOf(page, ref)
  const list = step ? parseKeyframes(step.a.params?.kf) : []
  const moved = list[ref.key]
  if (!step || !moved) return { page, ref }
  const span = { start: step.start, duration: step.a.duration }
  const end = span.start + span.duration
  // never before the scene, nor (growing) before the element's start
  const at = Math.round(Math.min(scene, Math.max(0, Math.min(span.start, step.shift), t)))
  let key = ref.key
  const next = produce(page, (d) => {
    if (at < span.start || at > end) {
      respan(d, step, list, span, Math.min(span.start, at), Math.max(end, at))
      const from = Math.min(span.start, at)
      moved.offset = off((at - from) / (Math.max(end, at) - from))
    } else moved.offset = off(progress(span.start, span.duration, at))
    key = write(d, step, list, moved)
  })
  return { page: next, ref: { ...ref, key } }
}

/** the keyframe `ref` with `patch` applied: a value sets a property, null leaves it out */
export function setKeyframe(page: Page, ref: KeyframeRef, patch: KeyframePatch): Page {
  const step = stepOf(page, ref)
  const list = step ? parseKeyframes(step.a.params?.kf) : []
  const kf = list[ref.key] as (Keyframe & Record<string, unknown>) | undefined
  if (!step || !kf) return page
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'offset' || !(PROPS as readonly string[]).concat('ease').includes(k)) continue
    if (v === null || v === undefined) delete kf[k]
    else kf[k] = v
  }
  return produce(page, (d) => void write(d, step, list, kf))
}

/**
 * The page without the keyframe `ref`; without its step when it was the last one (the page's
 * steps made absolute first when a chained step followed it, so none moves).
 */
export function removeKeyframe(page: Page, ref: KeyframeRef): Page {
  const step = stepOf(page, ref)
  const list = step ? parseKeyframes(step.a.params?.kf) : []
  if (!step || !list[ref.key]) return page
  const rest = list.filter((_, i) => i !== ref.key)
  return produce(page, (d) => {
    if (rest.length) return void write(d, step, rest, rest[0]!)
    const steps = autoSteps(d)
    const after = steps[steps.findIndex((s) => s.id === ref.id && s.index === ref.index) + 1]
    if (after && startAt(after.a) === undefined) toAbsolute(d)
    const el = timedElements(d).find((e) => e.el.id === ref.id)!.el
    setEffects(
      el,
      effectsOf(el).filter((_, i) => i !== ref.index),
    )
  })
}

/** every property's value the step `ref` shows at `t` (ms on the scene's clock): the placeholders */
export function stepValuesAt(page: Page, ref: StepRef, t: number): KeyframeValues {
  const step = stepOf(page, ref)
  const frame = step
    ? keyframesAt(parseKeyframes(step.a.params?.kf), progress(step.start, step.a.duration, t))
    : {}
  return {
    x: frame.x ?? 0,
    y: frame.y ?? 0,
    scale: frame.scale ?? 1,
    rotate: frame.rotate ?? 0,
    opacity: frame.opacity ?? 1,
    blur: frame.blur ?? 0,
    skewX: frame.skew?.[0] ?? 0,
    skewY: frame.skew?.[1] ?? 0,
    inset: frame.inset ?? [0, 0, 0, 0],
  }
}
