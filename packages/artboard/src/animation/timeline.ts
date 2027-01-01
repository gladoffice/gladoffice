// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
// The timeline of a page (docs/spec/motion.md): the entry the rest of the editor imports.
// Its parts are timeline-types.ts, timeline-compile.ts, timeline-starts.ts and
// timeline-build.ts; only this module imports them, so they share its chunk.
import type {
  AnimationEffect,
  ArtboardDocument,
  CanvasElement,
  ElementAnimation,
  ElementTime,
  Page,
} from '../types'
import { pageHeight } from '../utils/pages'
import { effectsOf } from './effects'
import { slidePlaces } from './preset-player'
import { countStepFrames } from './countup'
import { depthOf } from './depth'
import { documentSeed } from './random'
import { strokeOf } from './parts'
import { simulatedScroll } from './scroll'
import { SCRUBBED } from './scrub'
import { paintable } from './effects/keyframes-colour'
import { DEFAULT_CONTEXT, type Step, type Timeline, type TimelineContext } from './timeline-types'
import {
  chartOf,
  chartSteps,
  compileEffect,
  kidsAt,
  memberSteps,
  placeMembers,
  textOf,
} from './timeline-compile'
import { buildTimeline } from './timeline-build'
import { startAt } from './timeline-starts'

export type { Step, StepPart, Timeline, TimelineContext } from './timeline-types'
export { compileEffect, groupEnd, memberParts } from './timeline-compile'
export { buildTimeline, paragraphBuild } from './timeline-build'
export {
  autoSteps,
  startAt,
  timedElements,
  toChain,
  type AutoStep,
  type StepRef,
} from './timeline-starts'

/** a listed step; `on`: the element a click on which plays it */
type ListedStep = Step & { click: boolean; effect: AnimationEffect; on?: string }

/** The steps the Animations pane lists, in play order (a By Paragraph build once). */
export function listedSteps(page: Page): ListedStep[] {
  const timeline = buildTimeline(page, { ...DEFAULT_CONTEXT, triggers: true })
  // the auto and click groups hold the elements' own effects (the camera has its own)
  return [
    ...timeline.auto.map((s) => ({ ...s, click: false })),
    ...timeline.clicks.flat().map((s) => ({ ...s, click: true })),
    ...(timeline.triggers ?? []).flatMap(({ on, clicks }) =>
      clicks.flat().map((s) => ({ ...s, click: true, on })),
    ),
  ].filter((s) => !s.more && !s.chartPart && !s.member) as ListedStep[]
}

/**
 * Move the listed step `i` one place earlier (`-1`) or later (`1`) in the play order,
 * together with the steps it plays with (one click reveals the steps that share an
 * order), past the neighbouring group. Orders are renumbered, one per group. On a page
 * whose automatic steps use `at` (docs/spec/video.md, 1, Absolute starts), two automatic
 * groups also swap their starts and every automatic step takes its start as `at`, so no
 * other step moves.
 */
export function moveStep(page: Page, i: number, dir: -1 | 1): void {
  const effects = new Map<string, ElementAnimation[]>()
  /** the start each element's chained steps count from (its time's, else its group's) */
  const shifts = new Map<string, number>()
  const walk = (els: CanvasElement[], from: number) => {
    for (const el of els) {
      effects.set(el.id, effectsOf(el))
      const shift = el.time?.start ?? from
      shifts.set(el.id, shift)
      if (el.type === 'group') walk(el.children, shift)
    }
  }
  walk(page.elements, 0)
  // effectsOf returns the element's own effect objects: setting `order` edits the page
  const groups: { effect: ElementAnimation; click: boolean; on?: string }[][] = []
  for (const s of listedSteps(page)) {
    const effect = effects.get(s.id)?.[s.index ?? 0]
    if (!effect) continue
    const last = groups.at(-1)?.[0]
    const step = { effect, click: s.click, on: s.on }
    if (last && last.click === s.click && last.on === s.on && last.effect.order === effect.order)
      groups.at(-1)!.push(step)
    else groups.push([step])
  }
  const moved = groups.flat()[i]
  const from = groups.findIndex((group) => group.some((step) => step === moved))
  const to = from + dir
  if (from < 0 || to < 0 || to >= groups.length) return
  // each element's clicks are a sequence of their own
  if (groups[from]![0]!.on !== groups[to]![0]!.on) return
  const auto = (g: (typeof groups)[number]) => !g[0]!.click
  if (
    auto(groups[from]!) &&
    auto(groups[to]!) &&
    groups.some((g) => auto(g) && g.some(({ effect }) => startAt(effect) !== undefined))
  ) {
    // each automatic step's start: on the page's clock, plus its element's start when chained
    const starts = new Map<ElementAnimation, number>()
    let clock = 0
    for (const s of buildTimeline(page).auto) {
      clock += s.delay
      const a = effects.get(s.id)?.[s.index ?? 0]
      if (s.more || s.chartPart || s.member || !a || starts.has(a)) continue
      starts.set(a, startAt(a) ?? clock + (shifts.get(s.id) ?? 0))
    }
    // a synced step keeps following its element
    for (const [a, start] of starts) if (a.sync === undefined || a.at !== undefined) a.at = start
    const first = (g: (typeof groups)[number]) =>
      Math.min(...g.map(({ effect }) => starts.get(effect) ?? Infinity))
    const [f, t] = [first(groups[from]!), first(groups[to]!)]
    if (Number.isFinite(f) && Number.isFinite(t))
      for (const [g, by] of [
        [groups[from]!, t - f],
        [groups[to]!, f - t],
      ] as const)
        for (const { effect } of g)
          if (effect.at !== undefined) effect.at = Math.max(0, effect.at + by)
  }
  ;[groups[from], groups[to]] = [groups[to]!, groups[from]!]
  groups.forEach((group, order) => {
    for (const { effect } of group) effect.order = order
  })
}

/**
 * Whether an element with time `time` is shown `t` ms into its scene: from `start`
 * (absent: 0) until `end` (absent: `scene`). The one rule the preview, the sampler (the video
 * export, `render --time`) and the editor share (docs/spec/video.md, 1).
 */
export const shownAt = (time: ElementTime | undefined, t: number, scene = Infinity): boolean =>
  t >= (time?.start ?? 0) && t < (time?.end ?? scene)

/** the context a document's page plays in: its size and the document's motion seed */
export function pageContext(
  doc: Pick<ArtboardDocument, 'id' | 'template' | 'motion' | 'width' | 'height' | 'kind' | 'theme'>,
  page: Page | undefined,
): TimelineContext {
  const ctx: TimelineContext = {
    width: doc.width,
    height: pageHeight(doc, page),
    seed: documentSeed(doc),
  }
  if (doc.kind === 'video') ctx.video = true
  if (doc.theme) ctx.scheme = doc.theme.colors
  return ctx
}

/**
 * The Animate pane's preview of one effect on the selected elements (`ids`), compiled as
 * the page will play it.
 */
export function previewTimeline(
  page: Page,
  ids: string[],
  a: {
    effect: AnimationEffect
    duration: number
    path?: string
    params?: ElementAnimation['params']
    easing?: ElementAnimation['easing']
    pptxPreset?: ElementAnimation['pptxPreset']
  },
  ctx: TimelineContext = DEFAULT_CONTEXT,
): Timeline {
  // a scroll effect previews as a simulated scroll of the page (docs/spec/motion.md, 9.11):
  // its own steps, or a selected pinned section's
  if (SCRUBBED.has(a.effect)) {
    const timeline = buildTimeline(page, ctx)
    const pins = timeline.pins ?? []
    const vh = Math.round(ctx.width * 0.625)
    const auto = simulatedScroll(
      timeline,
      vh,
      (s) => ids.includes(s.id) || (s.pin != null && ids.includes(pins[s.pin]!.id)),
    )
    return { auto, clicks: [] }
  }
  const find = (els: CanvasElement[]): CanvasElement[] =>
    els.flatMap((el) => [el, ...(el.type === 'group' ? find(el.children) : [])])
  const els = find(page.elements)
  const auto = ids.flatMap((id): Step[] => {
    const el = els.find((e) => e.id === id)
    if (!el) return []
    const step: Step = { id, effect: a.effect, duration: a.duration, delay: 0 }
    if (a.path) step.path = a.path
    if (a.effect === 'count-up' && el.type === 'text') {
      const count = countStepFrames(el.text, a)
      if (count) step.count = count
    }
    // an effect on a chart's parts previews on them (batch 2)
    const full: ElementAnimation = { ...a, delay: 0, trigger: 'auto', order: 0 }
    const cats = chartSteps(el, full, step)
    // an effect on a group previews on its children (9.13)
    const kids = memberSteps(el, full, step, ctx)
    const own = [step, ...cats].map((s) =>
      Object.assign(
        s,
        compileEffect({ ...a, duration: s.duration }, el, ctx, {
          text: textOf(el),
          depth: depthOf(el, ctx),
          ...strokeOf(el),
          ...chartOf(el, s.paragraph),
          ...kidsAt(el),
          ...(a.pptxPreset ? { place: slidePlaces(page).get(id), paint: paintable(el) } : {}),
        }),
      ),
    )
    for (const k of kids)
      Object.assign(
        k.step,
        compileEffect(k.a, k.el, ctx, {
          text: textOf(k.el),
          depth: depthOf(k.el, ctx),
          ...strokeOf(k.el),
          ...(k.a.pptxPreset
            ? { place: slidePlaces(page).get(k.el.id), paint: paintable(k.el) }
            : {}),
        }),
      )
    return placeMembers(own, new Map([[step, kids.map((k) => k.step)]]))
  })
  return { auto, clicks: [] }
}
