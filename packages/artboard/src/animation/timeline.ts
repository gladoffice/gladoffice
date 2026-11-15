// SPDX-License-Identifier: Apache-2.0
// From the design editor (same author as GladOffice); see NOTICE.
// Modified by GladOffice.
import type {
  AnimationEffect,
  ArtboardDocument,
  CanvasElement,
  ElementAnimation,
  ElementTime,
  MediaElement,
  Page,
  PageCamera,
} from '../types'
import { autoplays, clipSettings } from '../video/model'
import { pageHeight } from '../utils/pages'
import { splitSubpaths } from '../utils/pathCommands'
import { isPlainColor, textParagraphs } from '../text/runs'
import { animationKind, effectsOf } from './effects'
import { countUpFrames } from './countup'
import {
  cssEasing,
  easing,
  flickerSpec,
  runtimeEasing,
  stepped,
  STEPPED_FPS,
  type Ease,
} from './easing'
import { CLIPS, filled, frameAt, withEnds, type MotionKeyframe } from './frame'
import type {
  EffectContext,
  Kid,
  Member,
  MotionKind,
  ParamValue,
  Piece,
  RuntimePlan,
} from './registry'
import { effectOf } from './effects/index'
import { DRIFT_DIRECTIONS } from './effects/drift'
import { HIDDEN_FROM } from './effects/wipe'
import { cameraFocus, depthOf } from './depth'
import { documentSeed, fnv1a, seedOf } from './random'
import { outlineClip, strokeOf, strokeRoute } from './parts'
import { partTimes } from './chart-parts'
import { pathLength, pathPoints } from './effects/path'
import { simulatedScroll, type Pin } from './scroll'
import { absoluteBoxes, scrubPlan, SCRUBBED, type ScrubSource } from './scrub'
import { pressGroups, pressOrigin } from './press'
import { isEffectSound, soundKey } from '../sound/sounds'

export interface Step {
  id: string
  /** `time`: a video's element shown only in its time (docs/spec/video.md, 1; timeSteps) */
  effect: AnimationEffect | PageCamera['move'] | 'parallax-push' | 'time'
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
  count?: { number: string; frames: string[]; over?: 'page' }
  /** scrubbed motion over the live page's scroll range */
  over?: 'page'
  /** what the effect does (registry.ts) */
  kind?: MotionKind
  /** keyframes relative to the target at rest, with explicit ends (frame.ts) */
  kf?: MotionKeyframe[]
  /** the CSS easing of each keyframe segment */
  ease?: string
  /** a stroke's length in page px, when the node's own length is in other units (StepPart.len) */
  len?: number
  /** the CSS easing of the whole run (motion paths) */
  curve?: string
  /** the target's own opacity: opacity keyframes are a factor on it */
  base?: number
  /** its end state stays once played (motion paths, the camera, scroll parallax) */
  hold?: true
  /** its move adds to the other effects' (the camera, scroll parallax) */
  add?: true
  /**
   * it plays under the element's other effects: the player makes it first, so an entrance
   * or emphasis replaces what they share while it runs (loops, the camera's clip; 9.26)
   */
  under?: true
  /**
   * a video element hidden outside its time (docs/spec/video.md, 1, `timeSteps`): the
   * player makes it after every other step, so it covers them all
   */
  win?: true
  /** under reduced motion (registry.ts MotionEffect.reduced) */
  rm?: 'fade' | 'final' | 'none'
  /** scroll: the band of the page (page px) whose passage through the viewport scrubs it */
  range?: { top: number; height: number }
  /** a loop that stops: how many periods it plays (docs/spec/motion.md, 9.8) */
  reps?: number
  /** generated overlay parts with their keyframes (registry.ts Piece) */
  pieces?: Piece[]
  /** parts of the target the step moves too, with the step's timing (docs/spec/motion.md, 9.7) */
  parts?: StepPart[]
  // what the runtime pieces play (pieces.ts, docs/spec/motion.md, 9.9)
  seg?: RuntimePlan['seg']
  mask?: RuntimePlan['mask']
  ov?: RuntimePlan['ov']
  sty?: RuntimePlan['sty']
  origin?: string
  /** batch 4 (docs/spec/motion.md, 9.14): a shader background, an axis lens */
  gl?: RuntimePlan['gl']
  lens?: RuntimePlan['lens']
  /** batch 2 (docs/spec/motion.md, 9.10): a later part of an effect on a chart's parts */
  chartPart?: true
  // the scroll half of batch 3 (docs/spec/motion.md, 9.11; scroll.ts reads these)
  /** a window of the viewport's top, `[a, av, b, bv]`: from `a + av·vh` to `b + bv·vh` page px;
   * with `pin`, the slice `[from, av, to, 0]` of that pin's progress, starting `av`
   * viewports before `from` (a first slice: −1, from the section's arrival, 9.19) */
  w?: [number, number, number, number]
  /** the index in `Timeline.pins` of the pinned section the step follows */
  pin?: number
  /** sticks for this window of the viewport's top (page px) */
  stick?: [number, number]
  /** scroll-theme: the page's colour from the window's start, mixed in by scroll with `blend` */
  color?: string
  blend?: true
  /** the gallery effects (9.13): a child's part of an effect on its group */
  member?: true
  /** websites: the viewer drags its progress (slider-reveal) */
  drag?: true
  /** a press: the elements whose press plays it, its own among them (press.ts, 9.18) */
  on?: string[]
  /**
   * the key of the sound it plays when it starts (docs/spec/sound-effects.md, sound/sounds.ts
   * soundKey); a By Paragraph build's later paragraphs, a group's members and a chart's
   * parts carry it but never play it
   */
  sound?: string
  /**
   * a video's media step (docs/spec/video.md, 11): the clip plays from its offset at its
   * rate, without sound when muted (the export's frames read it; players: MediaBody)
   */
  clip?: { offset: number; rate: number; muted?: true }
}

/** a part of a step's target (registry.ts MotionEffect.parts) and its compiled keyframes */
export interface StepPart {
  part: string
  kf: MotionKeyframe[]
  ease: string
  curve?: string
  /**
   * a shape's stroke length in page px: its outline is drawn in a 0–100 box with a
   * non-scaling stroke, whose dashes are in px while the browser's getTotalLength is in
   * the box's units
   */
  len?: number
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
  /** the steps the scroll module plays (docs/spec/motion.md, 9.11) and the page's pins */
  scrub?: Step[]
  pins?: Pin[]
  /**
   * a video's timed elements (docs/spec/video.md, 1), by id: each is drawn only from
   * `start` (absent: 0) until `end` (absent: the scene's end), ms on the page's clock
   */
  times?: Record<string, ElementTime>
}

/** the page's size and the document's motion seed, which effects are computed from */
export interface TimelineContext {
  width: number
  height: number
  seed: string
  /**
   * a scene of a video document (docs/spec/video.md, 1): click steps play as automatic
   * steps, and timed elements show in their time with their automatic steps from its start
   */
  video?: boolean
}

const DEFAULT_CONTEXT: TimelineContext = { width: 1920, height: 1080, seed: '' }

/** keyframes a second where the browser plays sampled keyframes (springs, procedural effects) */
const SAMPLE_FPS = 60

type CompileInput = Parameters<typeof compileEffect>

/** what an effect is computed from for one target (registry.ts EffectContext) */
function effectContext(
  a: CompileInput[0],
  el: CompileInput[1],
  ctx: TimelineContext,
  extra: NonNullable<CompileInput[3]> = {},
): EffectContext {
  const effect = effectOf(a.effect)
  return {
    box: { x: el.x, y: el.y, width: el.width, height: el.height, rotation: el.rotation },
    page: { width: ctx.width, height: ctx.height },
    params: { ...effect.params, ...a.params },
    seed: seedOf(ctx.seed, el.id, extra.index ?? 0),
    depth: extra.depth !== undefined ? extra.depth : (el.depth ?? 0),
    duration: a.duration,
    type: el.type,
    ...(el.type === 'shape' && 'shapeId' in el ? { shape: String(el.shapeId) } : {}),
    ...(extra.text !== undefined ? { text: extra.text } : {}),
    ...(a.path !== undefined ? { path: a.path } : {}),
    ...(extra.at ? { at: extra.at } : {}),
    ...(a.trigger === 'loop' ? { loop: true } : {}),
    ...(extra.part ? { part: extra.part } : {}),
    ...(extra.route ? { route: extra.route } : {}),
    ...(extra.drawn ? { drawn: true as const } : {}),
    ...(a.split ? { split: a.split } : {}),
    ...(a.easing ? { easing: a.easing } : {}),
    ...(extra.chart ? { chart: extra.chart } : {}),
    ...(extra.kids ? { kids: extra.kids } : {}),
    ...(extra.band ? { band: extra.band } : {}),
    // the compiled element is whole (the narrower type is what the rest reads)
    ...(effect.outline ? outlineClip(el as CanvasElement) : {}),
    id: el.id,
  }
}

/** a group's children for compileEffect's `extra` (none for other elements) */
const kidsAt = (el: CanvasElement): { kids?: Kid[] } => {
  const kids = kidsOf(el)
  return kids ? { kids } : {}
}

/** a stroke's length along its path data, px */
function routeLength(d: string): number {
  const pts = pathPoints(d, 64)
  let n = 0
  for (let i = 1; i < pts.length; i++)
    n += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y)
  return Math.round(n * 10) / 10
}

/** a group's children as an effect on the group sees them (registry.ts Kid) */
function kidsOf(el: CanvasElement): Kid[] | undefined {
  if (el.type !== 'group') return undefined
  return el.children
    .filter((c) => !c.hidden)
    .map((c) => {
      const route = strokeRoute(c)
      const ink = c.type === 'line' || c.type === 'shape' ? c.stroke : undefined
      return {
        id: c.id,
        x: c.x,
        y: c.y,
        width: c.width,
        height: c.height,
        rotation: c.rotation,
        type: c.type,
        ...(route ? { length: routeLength(route) } : {}),
        ...(ink ? { ink } : {}),
        ...(c.type === 'text' ? { chars: Array.from(c.text.replace(/\s/g, '')).length } : {}),
      }
    })
}

/**
 * An effect on a group that plays on its children (docs/spec/motion.md, 9.13): one step a
 * child, `member`, its `delay` for now the ms after the group's step starts (placeMembers
 * chains it), with the child placed on the page and the effect it plays.
 */
function memberSteps(
  group: CanvasElement,
  a: ElementAnimation,
  step: Step,
  ctx: TimelineContext,
): { step: Step; el: CanvasElement; a: ElementAnimation }[] {
  const effect = effectOf(a.effect)
  const kids = kidsOf(group)
  if (!effect.members || !kids?.length || group.type !== 'group') return []
  const list: Member[] = effect.members(effectContext(a, group, ctx, { kids }))
  return list.flatMap((m) => {
    const child = group.children.find((c) => c.id === kids[m.index]?.id)
    if (!child) return []
    const id = m.effect ?? a.effect
    const own: ElementAnimation = {
      ...a,
      effect: id as AnimationEffect,
      duration: Math.max(0, Math.round(m.duration)),
      delay: 0,
      ...(m.params ? { params: m.params } : {}),
      ...(m.easing ? { easing: m.easing as ElementAnimation['easing'] } : {}),
    }
    if (!m.params) delete own.params
    delete own.sync
    delete own.byParagraph
    return [
      {
        step: {
          id: child.id,
          effect: own.effect,
          duration: own.duration,
          delay: Math.max(0, Math.round(m.at)),
          ...(step.index !== undefined ? { index: step.index } : {}),
          member: true as const,
        },
        el: { ...child, x: group.x + child.x, y: group.y + child.y } as CanvasElement,
        a: own,
      },
    ]
  })
}

/**
 * The parts an effect on a group plays on its children (9.13), for handing the effect to
 * them when the group is ungrouped (utils/ungroup.ts): each child's effect and its start,
 * ms after the group's. Empty when the effect plays on the group as a whole.
 */
export function memberParts(
  group: CanvasElement,
  a: ElementAnimation,
  ctx: TimelineContext,
): { id: string; a: ElementAnimation; at: number }[] {
  const step: Step = { id: group.id, effect: a.effect, duration: a.duration, delay: 0 }
  return memberSteps(group, a, step, ctx).map((m) => ({ id: m.el.id, a: m.a, at: m.step.delay }))
}

/**
 * A group's steps with the members of effects on groups placed in time: each member
 * `delay` ms (its start) after its group's step, the group re-ordered by start time and
 * the delays chained again.
 */
function placeMembers(steps: Step[], members: Map<Step, Step[]>): Step[] {
  if (!steps.some((s) => members.has(s))) return steps
  const timed: { s: Step; at: number; k: number }[] = []
  let at = 0
  for (const s of steps) {
    at += s.delay
    timed.push({ s, at, k: timed.length })
    for (const m of members.get(s) ?? []) timed.push({ s: m, at: at + m.delay, k: timed.length })
  }
  timed.sort((x, y) => x.at - y.at || x.k - y.k)
  let prev = 0
  return timed.map(({ s, at }) => {
    s.delay = at - prev
    prev = at
    return s
  })
}

/**
 * An effect compiled for one target: its keyframes and easings as the browser plays them
 * (a spring, a stepped easing or a procedural effect as sampled keyframes).
 */
export function compileEffect(
  a: { effect: string; duration: number } & Partial<
    Pick<ElementAnimation, 'params' | 'easing' | 'path' | 'trigger' | 'split'>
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
    /** a chart's data (batch 2's chart effects) */
    chart?: EffectContext['chart']
    /** the element's own stroke (parts.ts strokeRoute) and whether it is a drawn kind */
    route?: string
    drawn?: true
    /** a group's children (an effect that plays on them, 9.13) */
    kids?: Kid[]
    /** a scroll effect's band (EffectContext.band) */
    band?: EffectContext['band']
  } = {},
): Pick<
  Step,
  | 'kind'
  | 'kf'
  | 'ease'
  | 'curve'
  | 'base'
  | 'hold'
  | 'add'
  | 'rm'
  | 'reps'
  | 'pieces'
  | 'parts'
  | 'drag'
  | keyof RuntimePlan
> & {
  /** a loop whose period follows from the element (MotionEffect.period) */
  duration?: number
} {
  const effect = effectOf(a.effect)
  const ectx = effectContext(a, el, ctx, extra)
  // a period that follows from the element (a marquee's width at its speed)
  const period = effect.period?.(ectx)
  if (period) {
    ectx.duration = period
    a = { ...a, duration: period }
  }
  const own = typeof effect.easing === 'function' ? effect.easing(ectx) : effect.easing
  // an effect stepped by default (`fps`) is smooth when the element names another easing
  const fps =
    a.easing === 'on-twos' || a.easing === 'on-threes'
      ? STEPPED_FPS[a.easing]
      : a.easing
        ? 0
        : (effect.fps ?? 0)
  // flicker's dips depend on the run and the seed (1.4)
  const spec = fps
    ? own
    : a.easing === 'flicker'
      ? flickerSpec(a.duration, ectx.seed, own)
      : (a.easing ?? own)
  const css = cssEasing(spec)
  const out: ReturnType<typeof compileEffect> = { kind: effect.kind, rm: effect.reduced }
  if (period) out.duration = period
  if (effect.holds) out.hold = true
  if (effect.drag) out.drag = true
  // a loop that stops after `stop` ms plays the whole periods that fit (docs/spec/motion.md, 9.8)
  const stop = Number(ectx.params.stop)
  if (effect.params && 'stop' in effect.params && stop > 0 && a.duration > 0)
    out.reps = Math.max(1, Math.floor(stop / a.duration))
  const pieces = effect.pieces?.(ectx).slice(0, 64) ?? []
  // a piece's colour goes into CSS: a plain colour only, never one that could load (url())
  if (pieces.length)
    out.pieces = pieces.map(({ color, ...p }) => ({
      ...p,
      ...(isPlainColor(color) ? { color } : {}),
      kf: withEnds(p.kf),
    }))
  if (el.opacity !== undefined && el.opacity !== 1) out.base = el.opacity
  if (effect.runtime) {
    ectx.ease = runtimeEasing(spec, a.duration, fps)
    Object.assign(out, effect.runtime(ectx))
  }
  let frames: MotionKeyframe[] = []
  if (effect.keyframes) {
    const kf = effect.keyframes(ectx)
    frames = kf.length ? withEnds(kf) : []
  }
  const ease: Ease = easing(spec)
  const segment = effect.curve ? easing('linear') : ease
  const whole = effect.curve ? ease : undefined
  const rate = fps || SAMPLE_FPS
  const n = Math.max(2, Math.min(240, Math.ceil((a.duration / 1000) * rate)))
  // stepped: one keyframe at the start of each held frame (and the end), so a frame
  // shows for its whole 1/12 or 1/8 s whatever the duration
  const frame = fps && n < 240 && a.duration > 0 ? 1000 / fps / a.duration : 1 / n
  /** one keyframe per frame (a stepped easing: one at the start of each of its frames) */
  const sampled = (at: (q: number) => MotionKeyframe | Omit<MotionKeyframe, 'o'>) =>
    Array.from({ length: n + 1 }, (_, i) => {
      const o = Math.min(1, i * frame)
      return { o, ...at(fps ? stepped(o, a.duration, fps) : o) }
    }) as MotionKeyframe[]
  /** keyframes as the browser plays them: as written where CSS has the easing, else sampled */
  const play = (kf: MotionKeyframe[]): Pick<Step, 'kf' | 'ease' | 'curve'> => {
    if (css && !fps)
      return effect.curve
        ? { kf: filled(kf, segment), curve: css, ease: 'linear' }
        : { kf: filled(kf, segment), ease: css }
    return {
      kf: sampled((q) => frameAt(kf, q, segment, whole)),
      ease: fps ? 'steps(1,end)' : 'linear',
    }
  }
  // a shape's stroke draws by its length on the page (StepPart.len)
  const len = el.type === 'shape' && ectx.route ? Math.round(pathLength(ectx.route)) : 0
  // a shape's outline of several pieces: ShapeBody draws each as `piece-k` (StepPart.len)
  const subpaths = len ? splitSubpaths(ectx.route!) : []
  const parts = Object.entries(effect.parts?.(ectx) ?? {}).flatMap(([part, kf]): StepPart[] => {
    if (!kf.length) return []
    if (part === 'stroke' && subpaths.length > 1) {
      const track = withEnds(kf)
      const draw = (q: number) =>
        frameAt(track, fps ? stepped(q, a.duration, fps) : q, segment, whole).draw ?? 0
      return pieceParts(draw, subpaths.map(pathLength), fps ? 'steps(1,end)' : 'linear')
    }
    return [
      {
        part,
        ...(play(withEnds(kf)) as Omit<StepPart, 'part'>),
        ...(len && part === 'stroke' ? { len } : {}),
      },
    ]
  })
  if (parts.length) out.parts = parts
  if (effect.sample) {
    out.kf = sampled((q) => effect.sample!(whole ? whole(q) : ease(q), ectx))
    out.ease = fps ? 'steps(1,end)' : 'linear'
    // a procedural effect that leaves this element be (it plays on its segments)
    if (out.kf.every((f) => Object.keys(f).length === 1)) {
      delete out.kf
      delete out.ease
    }
  } else if (frames.length) Object.assign(out, play(frames))
  // a material mask shows one whole sprite frame at a time
  if (out.mask && out.kf) out.ease = 'steps(1,end)'
  return out
}

/**
 * A stroke of several pieces drawn one after another along their total length
 * (docs/spec/motion.md, 9.7, Stroke length): the dash pattern starts again on each piece, so
 * each piece is its own part, `piece-k`, drawn while the whole stroke's draw passes over it.
 * `draw(q)` is the whole stroke's draw at the share `q` of the run.
 */
function pieceParts(draw: (q: number) => number, lens: number[], ease: string): StepPart[] {
  const total = lens.reduce((s, l) => s + l, 0) || 1
  /** the first share of the run at which the whole has drawn `at` px */
  const when = (at: number) => {
    let lo = 0
    let hi = 1
    for (let k = 0; k < 30; k++) {
      const mid = (lo + hi) / 2
      if (draw(mid) * total < at) lo = mid
      else hi = mid
    }
    return hi
  }
  const r = (n: number) => Math.round(n * 1e4) / 1e4
  let start = 0
  return lens.map((l, k): StepPart => {
    const a = when(start + 1e-6)
    const b = when(start + l - 1e-6)
    const m = 2 + Math.ceil((24 * l) / total)
    const kf: MotionKeyframe[] = [{ o: 0, draw: 0 }]
    for (let i = 0; i <= m; i++) {
      const q = a + ((b - a) * i) / m
      const d = l > 0 ? (draw(q) * total - start) / l : 1
      kf.push({ o: r(q), draw: r(Math.min(1, Math.max(0, d))) })
    }
    kf.push({ o: 1, draw: 1 })
    start += l
    return { part: `piece-${k}`, kf, ease, len: Math.round(l) }
  })
}

/** a chart's data as batch 2's chart effects read it, and the part a step plays (chart-parts.ts) */
function chartOf(
  el: CanvasElement,
  paragraph: number | undefined,
): { chart?: EffectContext['chart']; part?: { index: number; count: number } } {
  if (el.type !== 'chart') return {}
  const chart = {
    type: el.chart.type,
    categories: el.chart.categories.length,
    values: el.chart.series[0]?.values ?? [],
  }
  if (paragraph === undefined) return { chart }
  return { chart, part: { index: paragraph, count: chart.categories } }
}

/**
 * An effect on a chart's parts (chart-parts.ts): `step` becomes the rest of the chart (the
 * part numbered after the categories) and the categories' steps are returned, to play
 * right after it in the same group.
 */
function chartSteps(el: CanvasElement, a: ElementAnimation, step: Step): Step[] {
  const [rest, ...cats] = partTimes(el, a) ?? []
  if (!rest) return []
  Object.assign(step, { paragraph: rest.index, delay: rest.delay, duration: rest.duration })
  return cats.map((c) => ({
    ...step,
    paragraph: c.index,
    delay: c.delay,
    duration: c.duration,
    chartPart: true as const,
  }))
}

/**
 * the text a step plays on: the element's (line breaks kept: they part words as the
 * paragraphs on the page do), or one paragraph's
 */
function textOf(el: CanvasElement, paragraph?: number): string | undefined {
  if (el.type !== 'text') return undefined
  if (paragraph === undefined) return el.text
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
 * A scroll step's band as its effect sees it: its height and the element's room in it (an
 * element outside every section is its own band, with the page's room around it)
 */
function bandOf(
  range: { top: number; height: number },
  box: { y: number; height: number },
  pageHeight: number,
): NonNullable<EffectContext['band']> {
  const own = range.top === box.y && range.height === box.height
  const top = own ? 0 : range.top
  const bottom = own ? pageHeight : range.top + range.height
  return { height: range.height, up: box.y - top, down: bottom - box.y - box.height }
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
  // a video (docs/spec/video.md, 1): the timed elements, and the start each element's
  // automatic steps count from (its own time's, else its group's)
  const times: Record<string, ElementTime> = {}
  const startOf = new Map<string, number>()
  /** a timed element's own opacity, which its time's step keeps */
  const opacities = new Map<string, number | undefined>()
  /** a video's media elements, with where they show (docs/spec/video.md, 11) */
  const clips: { el: MediaElement; start: number; end?: number }[] = []
  const walk = (els: CanvasElement[], from = 0, until?: number) => {
    for (const el of els) {
      if (el.hidden) continue
      let start = from
      let end = until
      if (ctx.video && (el.time?.start !== undefined || el.time?.end !== undefined)) {
        times[el.id] = { ...el.time }
        opacities.set(el.id, el.opacity)
        start = el.time.start ?? from
        end = el.time.end ?? until
      }
      if (start > 0) startOf.set(el.id, start)
      if (ctx.video && el.type === 'media' && !el.music)
        clips.push({ el, start, ...(end !== undefined ? { end } : {}) })
      effectsOf(el).forEach((a, n) =>
        found.push({
          id: el.id,
          // a click step plays as an automatic step in its place in the order
          // (its `at` stays a click's: none, docs/spec/video.md, 1, Absolute starts)
          a: ctx.video && a.trigger === 'click' ? { ...a, trigger: 'auto', at: undefined } : a,
          n,
          index: found.length,
          el,
        }),
      )
      if (el.type === 'group') walk(el.children, start, end)
    }
  }
  walk(page.elements)
  found.sort((x, y) => x.a.order - y.a.order || x.index - y.index)

  const timeline: Timeline = { auto: [], clicks: [] }
  const own: Partial<Record<'loops' | 'hover' | 'scroll', Step[]>> = {}
  /** the steps the scroll module plays (docs/spec/motion.md, 9.11) */
  const scrubs: ScrubSource[] = []
  const boxes = absoluteBoxes(page)
  /** each step's element and effect, compiled once the play order is known */
  const source = new Map<Step, { el: CanvasElement; a: ElementAnimation }>()
  /** the children's steps of effects on groups (9.13), by the group's step */
  const members = new Map<Step, Step[]>()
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
    // a sound plays as an automatic or a click step starts (docs/spec/sound-effects.md)
    if ((a.trigger === 'auto' || a.trigger === 'click') && isEffectSound(a.sound))
      step.sound = soundKey(a.sound)
    if (a.effect === 'path' && a.path) step.path = a.path
    source.set(step, { el, a })
    if (a.trigger === 'scroll' && SCRUBBED.has(a.effect)) {
      scrubs.push({ step, el, a })
      continue
    }
    // the groups that run on their own: no paragraphs, no count
    if (a.trigger === 'loop' || a.trigger === 'hover' || a.trigger === 'scroll') {
      const group = a.trigger === 'loop' ? 'loops' : a.trigger
      // a group's child is placed in its group: its band is measured on the page
      if (a.trigger === 'scroll') step.range = scrollRange(page, { ...el, ...boxes.get(el.id) })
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
    // a chart's categories play in the effect's own group (batch 2)
    const cats = chartSteps(el, a, step)
    for (const cat of cats) source.set(cat, { el, a })
    // an effect on a group plays on its children (9.13)
    const kids = memberSteps(el, a, step, ctx)
    for (const k of kids) source.set(k.step, { el: k.el, a: k.a })
    if (kids.length)
      members.set(
        step,
        kids.map((k) => k.step),
      )
    if (a.trigger !== 'click') {
      timeline.auto.push(step, ...cats)
      for (const more of rest) timeline.auto.push(more)
      continue
    }
    if (a.order !== lastClickOrder) {
      flushClicks()
      timeline.clicks.push([step, ...cats])
      lastClickOrder = a.order
    } else timeline.clicks[timeline.clicks.length - 1].push(step, ...cats)
    pending.push(...rest)
  }
  flushClicks()
  timeline.auto = placeMembers(
    synced(autoInTurn(fromAt(timeline.auto, source)), source, page),
    members,
  )
  // the camera moves with the page's own sequence, before a timed element's steps move
  const autoEnd = groupEnd(timeline.auto)
  if (startOf.size)
    timeline.auto = fromStarts(
      timeline.auto,
      startOf,
      (s) => startAt(source.get(s)!.a) !== undefined,
    )
  if (Object.keys(times).length) timeline.times = times
  timeline.clicks = timeline.clicks.map((group) =>
    placeMembers(synced(group, source, page), members),
  )

  // compiled in play order: a motion path starts where the element's earlier paths left it
  const moved = new Map<string, { x: number; y: number }>()
  const compile = (step: Step) => {
    const { el, a } = source.get(step)!
    const key = step.paragraph === undefined ? step.id : `${step.id}#${step.paragraph}`
    const at = moved.get(key)
    // an effect played on each paragraph knows which one it is
    const parts = step.paragraph !== undefined && effectOf(a.effect).paragraphs
    const paras = parts ? paragraphBuild(el, a) : []
    // a chart's part plays for its own time
    const charted = el.type === 'chart' && step.paragraph !== undefined
    Object.assign(
      step,
      compileEffect(
        charted ? { ...a, duration: step.duration } : a,
        { ...el, opacity: step.paragraph === undefined ? el.opacity : 1 },
        ctx,
        {
          index: step.index ?? 0,
          text: textOf(el, step.paragraph),
          depth: depthOf(el, size),
          ...(at ? { at } : {}),
          ...(paras.length
            ? { part: { index: paras.indexOf(step.paragraph!), count: paras.length } }
            : {}),
          ...strokeOf(el),
          ...chartOf(el, step.paragraph),
          // an effect on a group sees its children; a child's own part plays on it whole
          ...(step.member ? {} : kidsAt(el)),
          ...(step.range ? { band: bandOf(step.range, boxes.get(el.id) ?? el, size.height) } : {}),
        },
      ),
    )
    const end = step.effect === 'path' ? step.kf?.at(-1) : undefined
    if (end) moved.set(key, { x: end.x ?? 0, y: end.y ?? 0 })
  }
  for (const step of [...timeline.auto, ...timeline.clicks.flat()]) compile(step)
  if (clips.length) timeline.auto = clipSteps(timeline, clips)
  for (const group of [timeline.auto, ...timeline.clicks]) maskBudget(group)
  const presses = own.hover ? pressSteps(page, own.hover, source, ctx) : null
  for (const group of ['loops', 'hover', 'scroll'] as const)
    if (own[group]?.length) {
      own[group].forEach(compile)
      // a loop repeats whatever its effect is
      if (group === 'loops')
        for (const step of own[group]) Object.assign(step, { kind: 'loop', under: true })
      // scroll parallax moves on top of the element's entrance (6.3)
      if (group === 'scroll') for (const step of own[group]) step.add = true
      timeline[group] = own[group]
    }
  presses?.()
  const plan = scrubPlan(page, scrubs, ctx, boxes, compileEffect)
  if (plan.scrub.length) timeline.scrub = plan.scrub
  if (plan.pins.length) timeline.pins = plan.pins
  // the elements whose own effects clip them: the camera's clip plays under those (9.26)
  const clipped = new Set(
    [...timeline.auto, ...timeline.clicks.flat()]
      .filter((s) => s.kf?.some((f) => CLIPS.some((p) => f[p])))
      .map((s) => s.id),
  )
  // an effect sounds once: never again on its later paragraphs, members or chart parts
  for (const s of [...timeline.auto, ...timeline.clicks.flat()])
    if (s.more || s.member || s.chartPart) delete s.sound
  const camera = [
    ...cameraSteps(page, ctx, autoEnd, clipped),
    ...transitionSteps(page, ctx),
    ...timeSteps(times, opacities),
  ]
  if (camera.length) timeline.camera = camera
  return timeline
}

/**
 * A video's media elements as clips (docs/spec/video.md, 11): every media step of a clip
 * carries its offset, rate and mute; a clip without media commands plays by itself from
 * when it shows (a Play step at its start) until it hides (a Pause at its end). Returns
 * the automatic steps with those added at their times.
 */
function clipSteps(
  timeline: Timeline,
  clips: { el: MediaElement; start: number; end?: number }[],
): Step[] {
  const byId = new Map(clips.map((c) => [c.el.id, c.el]))
  const clipOf = (el: MediaElement): NonNullable<Step['clip']> => {
    const c = clipSettings(el)
    return { offset: c.offset, rate: c.rate, ...(c.muted ? { muted: true as const } : {}) }
  }
  for (const step of [...timeline.auto, ...timeline.clicks.flat()]) {
    const el = step.kind === 'media' ? byId.get(step.id) : undefined
    if (el) step.clip = clipOf(el)
  }
  const added: { at: number; step: Step }[] = []
  for (const { el, start, end } of clips) {
    if (!autoplays(el)) continue
    const media = (effect: 'play' | 'pause'): Step => ({
      id: el.id,
      effect,
      duration: 0,
      delay: 0,
      kind: 'media',
      clip: clipOf(el),
    })
    added.push({ at: start, step: media('play') })
    if (end !== undefined && end > start) added.push({ at: end, step: media('pause') })
  }
  if (!added.length) return timeline.auto
  let at = 0
  const placed = [
    ...timeline.auto.map((step, i) => ({ step, i, at: (at += step.delay) })),
    ...added.map((a, k) => ({ ...a, i: timeline.auto.length + k })),
  ].sort((x, y) => x.at - y.at || x.i - y.i)
  let prev = 0
  return placed.map(({ step, at: start }) => {
    step.delay = start - prev
    prev = start
    return step
  })
}

/**
 * A video's element times as steps the player already plays (docs/spec/video.md, 1), in
 * the camera's group, which starts with the page and never holds up its sequence: one that
 * takes the element's opacity away until `start` (it ends there and is gone) and one that
 * takes it away from `end` on (it holds). They add to the opacity (composite add, −1 times
 * the element's own), so nothing of theirs shows inside the time, whatever their fill, and
 * the player makes them last (`win`), over every other effect: an exit's, an emphasis's or
 * a loop's frames never show the element outside its time. The sampler leaves them out: it
 * hides the element outside its time itself (and so the video export and HyperFrames).
 */
function timeSteps(
  times: Record<string, ElementTime>,
  opacities: Map<string, number | undefined>,
): Step[] {
  const placed: { at: number; step: Step }[] = []
  for (const [id, time] of Object.entries(times)) {
    const base = opacities.get(id)
    const hide = (at: number, duration: number, kf: MotionKeyframe[], hold?: true) =>
      placed.push({
        at,
        step: {
          id,
          effect: 'time',
          duration,
          delay: 0,
          kind: 'emphasis',
          kf,
          add: true,
          win: true,
          ...(hold ? { hold } : {}),
          ...(base !== undefined && base !== 1 ? { base } : {}),
        },
      })
    const start = time.start ?? 0
    if (start > 0)
      hide(0, start, [
        { o: 0, opacity: -1 },
        { o: 1, opacity: -1 },
      ])
    // gone at `end` itself: its one ms of change ends there (before it, it adds nothing)
    if (time.end !== undefined)
      hide(
        time.end - 1,
        1,
        [
          { o: 0, opacity: 0 },
          { o: 1, opacity: -1 },
        ],
        true,
      )
  }
  // the group's steps chain their delays: each starts that long after the one before
  placed.sort((x, y) => x.at - y.at)
  let prev = 0
  return placed.map(({ at, step }) => {
    step.delay = at - prev
    prev = at
    return step
  })
}

/**
 * A press presses the whole button (docs/spec/motion.md, 9.20): adds a step for each member
 * of a press group without a press of its own (the root's press, else the first pressed
 * member's) and returns what to do once the steps are compiled: give each step the ids
 * whose press plays it and the root's centre to turn about.
 */
function pressSteps(
  page: Page,
  hover: Step[],
  source: Map<Step, { el: CanvasElement; a: ElementAnimation }>,
  ctx: TimelineContext,
): () => void {
  const presses = hover.filter((s) => s.effect === 'tap-press' && !s.index)
  if (!presses.length) return () => {}
  const byId = new Map(presses.map((s) => [s.id, s]))
  const groups = pressGroups(page, new Set(byId.keys()), ctx.width * ctx.height)
  const placed: { step: Step; on: string[]; origin?: string }[] = []
  for (const { root, members } of groups) {
    const lead = byId.get(root.id) ?? members.map((m) => byId.get(m.id)).find(Boolean)!
    const on = members.map((m) => m.id)
    for (const m of members) {
      let step = byId.get(m.id)
      if (!step) {
        step = { id: m.id, effect: 'tap-press', duration: lead.duration, delay: 0 }
        source.set(step, { el: m, a: source.get(lead)!.a })
        hover.push(step)
      }
      placed.push({ step, on, origin: pressOrigin(root, m) })
    }
  }
  return () => {
    for (const { step, on, origin } of placed) {
      step.on = on
      if (origin) step.origin = origin
    }
  }
}

/** generated masks a page plays at once (docs/spec/motion.md, 1.8) */
const MASK_BUDGET = 2

/**
 * At most two material masks at once (docs/spec/motion.md, 9.9): a mask step that starts
 * while two others play becomes a wipe from the same side, with the same timing.
 */
function maskBudget(steps: Step[]): void {
  let start = 0
  const playing: { end: number }[] = []
  for (const s of steps) {
    start += s.delay
    if (!s.mask) continue
    const now = playing.filter((p) => p.end > start)
    if (now.length < MASK_BUDGET) {
      playing.push({ end: start + s.duration })
      continue
    }
    s.kf = withEnds([{ o: 0, inset: HIDDEN_FROM[s.mask.from] ?? HIDDEN_FROM.left! }])
    s.ease = cssEasing('reveal')!
    delete s.mask
  }
}

/** what draw-on and route-draw draw: the element's own stroke, and whether it is a drawn kind */

/** the element's box in page px (a group's children are placed in their group) */
function placed(page: Page, id: string): CanvasElement | undefined {
  const find = (els: CanvasElement[], dx: number, dy: number): CanvasElement | undefined => {
    for (const el of els) {
      if (el.id === id) return { ...el, x: el.x + dx, y: el.y + dy }
      if (el.type === 'group') {
        const inner = find(el.children, dx + el.x, dy + el.y)
        if (inner) return inner
      }
    }
    return undefined
  }
  return find(page.elements, 0, 0)
}

/**
 * ms into a route-draw until its head reaches the point of the route nearest `node`'s
 * centre: the route's points along its length, the step's easing inverted.
 */
function headTime(
  lead: Step,
  route: CanvasElement,
  node: CanvasElement,
  a: ElementAnimation,
): number {
  const d = strokeRoute(route)
  if (!d) return 0
  const points = pathPoints(d, 64)
  // the route's points on the page: its box, turned about its centre
  const cx = route.x + route.width / 2
  const cy = route.y + route.height / 2
  const turn = ((route.rotation || 0) * Math.PI) / 180
  const onPage = points.map((p) => {
    const x = route.x + p.x - cx
    const y = route.y + p.y - cy
    return {
      x: cx + x * Math.cos(turn) - y * Math.sin(turn),
      y: cy + x * Math.sin(turn) + y * Math.cos(turn),
    }
  })
  const nx = node.x + node.width / 2
  const ny = node.y + node.height / 2
  let best = 0
  onPage.forEach((p, i) => {
    const b = onPage[best]!
    if (Math.hypot(p.x - nx, p.y - ny) < Math.hypot(b.x - nx, b.y - ny)) best = i
  })
  const share = best / (onPage.length - 1)
  // the head is at `ease(t)` of the length: find t
  const ease = easing(a.easing ?? 'glide')
  let lo = 0
  let hi = 1
  for (let k = 0; k < 30; k++) {
    const mid = (lo + hi) / 2
    if (ease(mid) < share) lo = mid
    else hi = mid
  }
  return Math.round(((lo + hi) / 2) * lead.duration)
}

/**
 * A group with its synced steps (docs/spec/motion.md, 9.7): a step whose effect has `sync`
 * starts with the first step of the element it names (on a route-draw: when the head
 * reaches it), plus its own delay; the group is re-ordered by start time.
 */
function synced(
  steps: Step[],
  source: Map<Step, { el: CanvasElement; a: ElementAnimation }>,
  page: Page,
): Step[] {
  if (!steps.some((s) => source.get(s)?.a.sync !== undefined)) return steps
  const start = new Map<Step, number>()
  let at = 0
  for (const s of steps) {
    at += s.delay
    start.set(s, at)
  }
  // a By Paragraph build's later paragraphs and a chart's categories move with their first step
  for (const s of steps) {
    const { a } = source.get(s)!
    // an absolute start wins over the sync (docs/spec/video.md, 1, Absolute starts)
    if (
      a.sync === undefined ||
      a.sync === s.id ||
      s.more ||
      s.chartPart ||
      startAt(a) !== undefined
    )
      continue
    const lead = steps.find((x) => x.id === a.sync && !x.more)
    if (!lead) continue
    const leadA = source.get(lead)!.a
    const route = leadA.effect === 'route-draw' ? placed(page, lead.id) : undefined
    const node = placed(page, s.id)
    const offset = route && node ? headTime(lead, route, node, leadA) : 0
    const by = start.get(lead)! + offset + a.delay - start.get(s)!
    for (const x of steps) if (source.get(x)!.a === a) start.set(x, start.get(x)! + by)
  }
  const sorted = [...steps].sort((x, y) => start.get(x)! - start.get(y)!)
  let prev = 0
  for (const s of sorted) {
    s.delay = start.get(s)! - prev
    prev = start.get(s)!
  }
  return sorted
}

/**
 * The layers of a `parallax-push` transition (docs/spec/motion.md, 9.7): every element off
 * the page plane travels by its depth on top of the page's push, for the transition's time.
 */
function transitionSteps(page: Page, ctx: TimelineContext): Step[] {
  const tr = page.transition
  if (tr?.effect !== 'parallax-push') return []
  const size = { width: ctx.width, height: ctx.height }
  return page.elements.flatMap((el): Step[] => {
    const depth = el.hidden ? null : depthOf(el, size)
    if (!depth) return []
    const step: Step = { id: el.id, effect: 'parallax-push', duration: tr.duration, delay: 0 }
    Object.assign(
      step,
      compileEffect({ effect: 'parallax-push', duration: tr.duration }, el, ctx, { depth }),
      { add: true },
    )
    return step.kf ? [step] : []
  })
}

/**
 * The page camera (docs/spec/motion.md, 5.1) as one step per moving element: every
 * top-level element off the page plane, starting with the page, for the camera's time
 * (else the page's own time, else its automatic sequence plus 4 s).
 */
function cameraSteps(
  page: Page,
  ctx: TimelineContext,
  autoEnd: number,
  clipped: Set<string>,
): Step[] {
  const camera = page.camera
  if (!camera) return []
  const move = camera.move
  const size = { width: ctx.width, height: ctx.height }
  const duration = camera.duration ?? page.advanceAfter ?? autoEnd + 4000
  // push in and pull out scale about the page's focus; drift and depth parallax slide
  const pushing = move === 'push-in' || move === 'pull-out'
  const focus = pushing ? cameraFocus(page, size) : null
  const directions = Object.keys(DRIFT_DIRECTIONS)
  // along the reading direction or upwards, chosen from the seed
  const direction =
    camera.direction ?? (fnv1a(`${ctx.seed}:${page.id}:camera`) % 2 ? 'up' : 'right')
  if (!pushing && !directions.includes(direction)) return []
  const steps: Step[] = []
  for (const el of page.elements) {
    if (el.hidden) continue
    const depth = depthOf(el, size)
    // the push moves the page plane too; the slides leave it still, depth parallax all
    // but pictures and elements whose depth is written (docs/spec/motion.md, 9.7, 7.14)
    if (pushing ? depth === null : !depth) continue
    if (move === 'depth-parallax' && el.type !== 'image' && el.depth === undefined) continue
    const params: Record<string, ParamValue> = focus ? { ox: focus.x, oy: focus.y } : { direction }
    if (camera.amount !== undefined) params.amount = camera.amount
    const step: Step = { id: el.id, effect: move, duration, delay: 0 }
    Object.assign(step, compileEffect({ effect: move, duration, params }, el, ctx, { depth }), {
      add: true,
      hold: true,
    })
    if (!step.kf) continue
    steps.push(step)
    // a far picture's frame cover on a picture clipped by its own effect: the cover in a
    // step of its own under that effect, so its clip wins until it ends (9.26)
    if (clipped.has(el.id) && step.kf.some((f) => f.inset)) {
      const { add: _, kf, ...rest } = step
      steps.push({ ...rest, kf: kf.map(({ o, inset }) => ({ o, inset })), under: true })
      step.kf = kf.map(({ inset: _, ...f }) => f)
    }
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

/**
 * A video's automatic steps with each timed element's steps `startOf` its element later
 * (docs/spec/video.md, 1), every other step (and every step `pinned` at its absolute start)
 * at its own start: the steps in their new order of starts, their delays chained again.
 */
function fromStarts(
  steps: Step[],
  startOf: Map<string, number>,
  pinned: (s: Step) => boolean,
): Step[] {
  let at = 0
  const placed = steps.map((s, i) => ({
    s,
    i,
    at: (at += s.delay) + (pinned(s) ? 0 : (startOf.get(s.id) ?? 0)),
  }))
  placed.sort((x, y) => x.at - y.at || x.i - y.i)
  let prev = 0
  return placed.map(({ s, at: start }) => {
    s.delay = start - prev
    prev = start
    return s
  })
}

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

/**
 * Automatic steps (in play order) with their absolute starts (docs/spec/video.md, 1,
 * Absolute starts): a step with `at` starts then and the chain restarts there, so a later
 * step without one counts its delay from it; a paragraph's, a chart part's or a member's
 * step keeps its place after its first step. The steps in their order of starts, their
 * delays chained again.
 */
function fromAt(steps: Step[], source: Map<Step, { a: ElementAnimation }>): Step[] {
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
  ].filter((s) => !s.more && !s.chartPart && !s.member) as (Step & {
    click: boolean
    effect: AnimationEffect
  })[]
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

/** the context a document's page plays in: its size and the document's motion seed */
export function pageContext(
  doc: Pick<ArtboardDocument, 'id' | 'template' | 'motion' | 'width' | 'height' | 'kind'>,
  page: Page | undefined,
): TimelineContext {
  const ctx: TimelineContext = {
    width: doc.width,
    height: pageHeight(doc, page),
    seed: documentSeed(doc),
  }
  if (doc.kind === 'video') ctx.video = true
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
      const count = countUpFrames(el.text, a.duration)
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
        }),
      )
    return placeMembers(own, new Map([[step, kids.map((k) => k.step)]]))
  })
  return { auto, clicks: [] }
}
