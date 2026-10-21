// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
// Modified by GladOffice.
import type {
  AnimationEffect,
  ArtboardDocument,
  CanvasElement,
  ElementAnimation,
  Page,
} from '../types'
import { pageHeight } from '../utils/pages'
import { textParagraphs } from '../text/runs'
import { animationKind, effectsOf } from './effects'
import { countUpFrames } from './countup'
import { cssEasing, easing, stepped, STEPPED_FPS, type Ease } from './easing'
import { frameAt, withEnds, type MotionKeyframe } from './frame'
import type { EffectContext, MotionKind, Piece } from './registry'
import { effectOf } from './effects/index'
import { DRIFT_DIRECTIONS } from './effects/drift'
import { depthOf } from './depth'
import { documentSeed, fnv1a, seedOf } from './random'

export interface Step {
  id: string
  effect: AnimationEffect | 'drift'
  duration: number
  /** ms after the previous step of the same group starts (the first: after the group starts) */
  delay: number
  /** which of the element's effects (`effectsOf`) this is */
  index?: number
  /** a motion path's path data */
  path?: string
  /** a By Paragraph build: the paragraph this step plays (`data-para-index`) */
  paragraph?: number
  /** a By Paragraph build's second and later paragraphs */
  more?: true
  /** a count up: the number as written and the frames shown in its place (countup.ts) */
  count?: { number: string; frames: string[] }
  /** what the effect does (registry.ts) */
  kind?: MotionKind
  /** keyframes relative to the target at rest, with explicit ends (frame.ts) */
  kf?: MotionKeyframe[]
  /** the CSS easing of each keyframe segment */
  ease?: string
  /** the CSS easing of the whole run (motion paths) */
  curve?: string
  /** the target's own opacity: opacity keyframes are a factor on it */
  base?: number
  /** its end state stays once played (motion paths, the camera, scroll parallax) */
  hold?: true
  /** its move adds to the other effects' (the camera, scroll parallax) */
  add?: true
  /** under reduced motion (registry.ts MotionEffect.reduced) */
  rm?: 'fade' | 'final' | 'none'
  /** scroll: the band of the page (page px) whose passage through the viewport scrubs it */
  range?: { top: number; height: number }
  /** a loop that stops: how many periods it plays (docs/spec/motion.md, 9.8) */
  reps?: number
  /** generated overlay parts with their keyframes (registry.ts Piece) */
  pieces?: Piece[]
}

/**
 * What a page plays: when it appears (`auto`), on each click / next key (`clicks`), and the
 * groups that run on their own (docs/spec/motion.md, 1.9): the page camera (with the page,
 * never holding up its sequence), loops (after the automatic sequence), hover and scroll
 * steps (websites). The groups on their own are left out when empty.
 */
export interface Timeline {
  auto: Step[]
  clicks: Step[][]
  camera?: Step[]
  loops?: Step[]
  hover?: Step[]
  scroll?: Step[]
}

/** the page's size and the document's motion seed, which effects are computed from */
export interface TimelineContext {
  width: number
  height: number
  seed: string
}

const DEFAULT_CONTEXT: TimelineContext = { width: 1920, height: 1080, seed: '' }

/** keyframes a second where the browser plays sampled keyframes (springs, procedural effects) */
const SAMPLE_FPS = 60

/**
 * An effect compiled for one target: its keyframes and easings as the browser plays them
 * (a spring, a stepped easing or a procedural effect as sampled keyframes).
 */
export function compileEffect(
  a: { effect: string; duration: number } & Partial<
    Pick<ElementAnimation, 'params' | 'easing' | 'path' | 'trigger'>
  >,
  el: Pick<CanvasElement, 'id' | 'type' | 'x' | 'y' | 'width' | 'height' | 'rotation'> & {
    opacity?: number
    depth?: number | null
  },
  ctx: TimelineContext,
  extra: {
    index?: number
    text?: string
    at?: { x: number; y: number }
    depth?: number | null
    part?: { index: number; count: number }
  } = {},
): Pick<
  Step,
  'kind' | 'kf' | 'ease' | 'curve' | 'base' | 'hold' | 'add' | 'rm' | 'reps' | 'pieces'
> {
  const effect = effectOf(a.effect)
  const page = { width: ctx.width, height: ctx.height }
  const ectx: EffectContext = {
    box: { x: el.x, y: el.y, width: el.width, height: el.height, rotation: el.rotation },
    page,
    params: { ...effect.params, ...a.params },
    seed: seedOf(ctx.seed, el.id, extra.index ?? 0),
    depth: extra.depth !== undefined ? extra.depth : (el.depth ?? 0),
    duration: a.duration,
    type: el.type,
    ...(extra.text !== undefined ? { text: extra.text } : {}),
    ...(a.path !== undefined ? { path: a.path } : {}),
    ...(extra.at ? { at: extra.at } : {}),
    ...(a.trigger === 'loop' ? { loop: true } : {}),
    ...(extra.part ? { part: extra.part } : {}),
  }
  const own = typeof effect.easing === 'function' ? effect.easing(ectx) : effect.easing
  // an effect stepped by default (`fps`) is smooth when the element names another easing
  const fps =
    a.easing === 'on-twos' || a.easing === 'on-threes'
      ? STEPPED_FPS[a.easing]
      : a.easing
        ? 0
        : (effect.fps ?? 0)
  const spec = fps ? own : (a.easing ?? own)
  const css = cssEasing(spec)
  const out: ReturnType<typeof compileEffect> = { kind: effect.kind, rm: effect.reduced }
  if (effect.holds) out.hold = true
  // a loop that stops after `stop` ms plays the whole periods that fit (docs/spec/motion.md, 9.8)
  const stop = Number(ectx.params.stop)
  if (effect.params && 'stop' in effect.params && stop > 0 && a.duration > 0)
    out.reps = Math.max(1, Math.floor(stop / a.duration))
  const pieces = effect.pieces?.(ectx).slice(0, 64) ?? []
  if (pieces.length) out.pieces = pieces.map((p) => ({ ...p, kf: withEnds(p.kf) }))
  if (el.opacity !== undefined && el.opacity !== 1) out.base = el.opacity
  let frames: MotionKeyframe[] = []
  if (effect.keyframes) {
    const kf = effect.keyframes(ectx)
    frames = kf.length ? withEnds(kf) : []
  }
  // played as written: CSS has the easing and the effect is keyframes
  if (css && !fps && !effect.sample) {
    if (frames.length) {
      out.kf = frames
      if (effect.curve) {
        out.curve = css
        out.ease = 'linear'
      } else out.ease = css
    }
    return out
  }
  // sampled: one keyframe per frame (a stepped easing holds each of its frames)
  const ease: Ease = easing(spec)
  const segment = effect.curve ? easing('linear') : ease
  const whole = effect.curve ? ease : undefined
  const rate = fps || SAMPLE_FPS
  const n = Math.max(2, Math.min(240, Math.ceil((a.duration / 1000) * rate)))
  const at = (p: number) => {
    const q = fps ? stepped(p, a.duration, fps) : p
    if (effect.sample) return effect.sample(whole ? whole(q) : ease(q), ectx)
    return frameAt(frames, q, segment, whole)
  }
  if (!effect.sample && !frames.length) return out
  // stepped: one keyframe at the start of each held frame (and the end), so a frame
  // shows for its whole 1/12 or 1/8 s whatever the duration
  const frame = fps && n < 240 ? 1000 / fps / a.duration : 1 / n
  out.kf = Array.from({ length: n + 1 }, (_, i) => {
    const o = Math.min(1, i * frame)
    return { o, ...at(o) }
  })
  out.ease = fps ? 'steps(1,end)' : 'linear'
  return out
}

/** the text a step plays on: the element's, or one paragraph's (line breaks left out) */
function textOf(el: CanvasElement, paragraph?: number): string | undefined {
  if (el.type !== 'text') return undefined
  if (paragraph === undefined) return el.text.replace(/\n/g, '')
  return (textParagraphs(el)[paragraph]?.runs ?? []).map((r) => r.text).join('')
}

/** ms from a group's start until its last step ends */
export function groupEnd(steps: readonly Pick<Step, 'delay' | 'duration'>[]): number {
  let start = 0
  let end = 0
  for (const s of steps) {
    start += s.delay
    end = Math.max(end, start + s.duration)
  }
  return end
}

/** the page band a scroll step scrubs over: the section holding the element, else its own box */
function scrollRange(page: Page, el: CanvasElement): { top: number; height: number } {
  const mid = el.y + el.height / 2
  const sections = page.elements.filter(
    (s) => s.role === 'section' && !s.hidden && s.y <= mid && s.y + s.height >= mid,
  )
  const band = sections.sort((x, y) => x.height - y.height)[0] ?? el
  return { top: band.y, height: band.height }
}

/**
 * Collects the page's animations (groups and their children included; every effect of
 * an element) in play order: ascending `order`, ties kept in document order. Click elements
 * that share an `order` are revealed by the same click (a number and its label, a
 * multi-selection). Each step is compiled for the page's size and the document's seed.
 */
export function buildTimeline(page: Page, ctx: TimelineContext = DEFAULT_CONTEXT): Timeline {
  const size = { width: ctx.width, height: ctx.height }
  const found: { id: string; a: ElementAnimation; n: number; index: number; el: CanvasElement }[] =
    []
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.hidden) continue
      effectsOf(el).forEach((a, n) => found.push({ id: el.id, a, n, index: found.length, el }))
      if (el.type === 'group') walk(el.children)
    }
  }
  walk(page.elements)
  found.sort((x, y) => x.a.order - y.a.order || x.index - y.index)

  const timeline: Timeline = { auto: [], clicks: [] }
  const own: Partial<Record<'loops' | 'hover' | 'scroll', Step[]>> = {}
  /** each step's element and effect, compiled once the play order is known */
  const source = new Map<Step, { el: CanvasElement; a: ElementAnimation }>()
  /** By Paragraph builds wait for the end of the group their first paragraph plays in */
  let pending: Step[] = []
  const flushClicks = () => {
    for (const step of pending) timeline.clicks.push([step])
    pending = []
  }
  let lastClickOrder: number | null = null
  for (const { id, a, n, el } of found) {
    const step: Step = { id, effect: a.effect, duration: a.duration, delay: a.delay }
    if (n > 0) step.index = n
    if (a.effect === 'path' && a.path) step.path = a.path
    source.set(step, { el, a })
    // the groups that run on their own: no paragraphs, no count
    if (a.trigger === 'loop' || a.trigger === 'hover' || a.trigger === 'scroll') {
      const group = a.trigger === 'loop' ? 'loops' : a.trigger
      if (a.trigger === 'scroll') step.range = scrollRange(page, el)
      ;(own[group] ??= []).push(step)
      // an effect on each paragraph (danmaku) loops each of them
      if (a.trigger === 'loop' && effectOf(a.effect).paragraphs)
        for (const more of paragraphSteps(el, a, step)) {
          source.set(more, { el, a })
          own.loops!.push(more)
        }
      continue
    }
    if (a.effect === 'count-up' && el.type === 'text') {
      const count = countUpFrames(el.text, a.duration)
      if (count) step.count = count
    }
    const rest = paragraphSteps(el, a, step)
    for (const more of rest) source.set(more, { el, a })
    if (a.trigger !== 'click') {
      timeline.auto.push(step)
      for (const more of rest) timeline.auto.push(more)
      continue
    }
    if (a.order !== lastClickOrder) {
      flushClicks()
      timeline.clicks.push([step])
      lastClickOrder = a.order
    } else timeline.clicks[timeline.clicks.length - 1].push(step)
    pending.push(...rest)
  }
  flushClicks()
  timeline.auto = autoInTurn(timeline.auto)

  // compiled in play order: a motion path starts where the element's earlier paths left it
  const moved = new Map<string, { x: number; y: number }>()
  const compile = (step: Step) => {
    const { el, a } = source.get(step)!
    const key = step.paragraph === undefined ? step.id : `${step.id}#${step.paragraph}`
    const at = moved.get(key)
    // an effect played on each paragraph knows which one it is
    const parts = step.paragraph !== undefined && effectOf(a.effect).paragraphs
    const paras = parts ? paragraphBuild(el, a) : []
    Object.assign(
      step,
      compileEffect(a, { ...el, opacity: step.paragraph === undefined ? el.opacity : 1 }, ctx, {
        index: step.index ?? 0,
        text: textOf(el, step.paragraph),
        depth: depthOf(el, size),
        ...(at ? { at } : {}),
        ...(paras.length
          ? { part: { index: paras.indexOf(step.paragraph!), count: paras.length } }
          : {}),
      }),
    )
    const end = step.effect === 'path' ? step.kf?.at(-1) : undefined
    if (end) moved.set(key, { x: end.x ?? 0, y: end.y ?? 0 })
  }
  for (const step of [...timeline.auto, ...timeline.clicks.flat()]) compile(step)
  for (const group of ['loops', 'hover', 'scroll'] as const)
    if (own[group]?.length) {
      own[group].forEach(compile)
      // a loop repeats whatever its effect is
      if (group === 'loops') for (const step of own[group]) step.kind = 'loop'
      timeline[group] = own[group]
    }
  const camera = cameraSteps(page, ctx, groupEnd(timeline.auto))
  if (camera.length) timeline.camera = camera
  return timeline
}

/**
 * The page camera (docs/spec/motion.md, 5.1) as one step per moving element: every
 * top-level element off the page plane, starting with the page, for the camera's time
 * (else the page's own time, else its automatic sequence plus 4 s).
 */
function cameraSteps(page: Page, ctx: TimelineContext, autoEnd: number): Step[] {
  const camera = page.camera
  if (camera?.move !== 'drift') return []
  const size = { width: ctx.width, height: ctx.height }
  const duration = camera.duration ?? page.advanceAfter ?? autoEnd + 4000
  const directions = Object.keys(DRIFT_DIRECTIONS)
  // along the reading direction or upwards, chosen from the seed
  const direction =
    camera.direction ?? (fnv1a(`${ctx.seed}:${page.id}:camera`) % 2 ? 'up' : 'right')
  const steps: Step[] = []
  for (const el of page.elements) {
    if (el.hidden) continue
    const depth = depthOf(el, size)
    if (!depth || !directions.includes(direction)) continue
    const step: Step = { id: el.id, effect: 'drift', duration, delay: 0 }
    Object.assign(
      step,
      compileEffect(
        {
          effect: 'drift',
          duration,
          params: { direction, ...(camera.amount !== undefined ? { amount: camera.amount } : {}) },
        },
        el,
        ctx,
        { depth },
      ),
      { add: true, hold: true },
    )
    if (step.kf) steps.push(step)
  }
  return steps
}

/**
 * The paragraphs a By Paragraph build plays, in order: the non-empty ones of a text box
 * with more than one (none when the effect plays as one object).
 */
export function paragraphBuild(el: CanvasElement, a: ElementAnimation): number[] {
  if (!(a.byParagraph || effectOf(a.effect).paragraphs) || el.type !== 'text') return []
  const kind = animationKind(a.effect)
  if (kind === 'media' || kind === 'path') return []
  const lines = textParagraphs(el).flatMap((p, i) => (p.runs.some((r) => r.text.trim()) ? [i] : []))
  return lines.length > 1 ? lines : []
}

/** A By Paragraph build: `step` becomes its first paragraph and the others are returned. */
function paragraphSteps(el: CanvasElement, a: ElementAnimation, step: Step): Step[] {
  const [first, ...rest] = paragraphBuild(el, a)
  if (first === undefined) return []
  step.paragraph = first
  return rest.map((i) => ({ ...step, delay: 0, paragraph: i, more: true }))
}

/** auto steps with each later paragraph after everything before it has finished */
function autoInTurn(steps: Step[]): Step[] {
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

/** The steps the Animations pane lists, in play order (a By Paragraph build once). */
export function listedSteps(page: Page): (Step & { click: boolean; effect: AnimationEffect })[] {
  const timeline = buildTimeline(page)
  // the auto and click groups hold the elements' own effects (the camera has its own)
  return [
    ...timeline.auto.map((s) => ({ ...s, click: false })),
    ...timeline.clicks.flat().map((s) => ({ ...s, click: true })),
  ].filter((s) => !s.more) as (Step & { click: boolean; effect: AnimationEffect })[]
}

/**
 * Move the listed step `i` one place earlier (`-1`) or later (`1`) in the play order,
 * together with the steps it plays with (one click reveals the steps that share an
 * order), past the neighbouring group. Orders are renumbered, one per group.
 */
export function moveStep(page: Page, i: number, dir: -1 | 1): void {
  const effects = new Map<string, ElementAnimation[]>()
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      effects.set(el.id, effectsOf(el))
      if (el.type === 'group') walk(el.children)
    }
  }
  walk(page.elements)
  // effectsOf returns the element's own effect objects: setting `order` edits the page
  const groups: { effect: ElementAnimation; click: boolean }[][] = []
  for (const s of listedSteps(page)) {
    const effect = effects.get(s.id)?.[s.index ?? 0]
    if (!effect) continue
    const last = groups.at(-1)?.[0]
    if (last && last.click === s.click && last.effect.order === effect.order)
      groups.at(-1)!.push({ effect, click: s.click })
    else groups.push([{ effect, click: s.click }])
  }
  const moved = groups.flat()[i]
  const from = groups.findIndex((group) => group.some((step) => step === moved))
  const to = from + dir
  if (from < 0 || to < 0 || to >= groups.length) return
  ;[groups[from], groups[to]] = [groups[to]!, groups[from]!]
  groups.forEach((group, order) => {
    for (const { effect } of group) effect.order = order
  })
}

/** the context a document's page plays in: its size and the document's motion seed */
export function pageContext(
  doc: Pick<ArtboardDocument, 'id' | 'template' | 'motion' | 'width' | 'height'>,
  page: Page | undefined,
): TimelineContext {
  return { width: doc.width, height: pageHeight(doc, page), seed: documentSeed(doc) }
}

/**
 * The Animate pane's preview of one effect on the selected elements (`ids`), compiled as
 * the page will play it.
 */
export function previewTimeline(
  page: Page,
  ids: string[],
  a: { effect: AnimationEffect; duration: number; path?: string },
  ctx: TimelineContext = DEFAULT_CONTEXT,
): Timeline {
  const find = (els: CanvasElement[]): CanvasElement[] =>
    els.flatMap((el) => [el, ...(el.type === 'group' ? find(el.children) : [])])
  const els = find(page.elements)
  const auto = ids.flatMap((id): Step[] => {
    const el = els.find((e) => e.id === id)
    if (!el) return []
    const step: Step = { id, effect: a.effect, duration: a.duration, delay: 0 }
    if (a.path) step.path = a.path
    if (a.effect === 'count-up' && el.type === 'text') {
      const count = countUpFrames(el.text, a.duration)
      if (count) step.count = count
    }
    return [
      Object.assign(step, compileEffect(a, el, ctx, { text: textOf(el), depth: depthOf(el, ctx) })),
    ]
  })
  return { auto, clicks: [] }
}
