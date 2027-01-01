// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
// One effect compiled for one target, with its members, chart parts and paragraphs (split from timeline.ts).
import type { AnimationEffect, CanvasElement, ElementAnimation, Page, ShapeElement } from '../types'
import { splitSubpaths } from '../utils/pathCommands'
import { dashedDraw } from '../utils/outline'
import { textInShape } from '../utils/shape-text'
import { comboLayout } from '../chart/data'
import { isPlainColor, textParagraphs } from '../text/runs'
import {
  cssEasing,
  easing,
  flickerSpec,
  runtimeEasing,
  stepped,
  STEPPED_FPS,
  type Ease,
} from './easing'
import { filled, frameAt, withEnds, type MotionFrame, type MotionKeyframe } from './frame'
import type { EffectContext, Kid, Member, MotionEffect, RuntimePlan } from './registry'
import { animationKind, effectsOf } from './effects'
import { effectOf } from './effects/index'
import { presetEffect, type SlidePlace } from './preset-player'
import { seedOf } from './random'
import { outlineClip, strokeRoute } from './parts'
import { livingContext } from './living'
import { partTimes } from './chart-parts'
import { pathLength, pathPoints } from './effects/path'
import { paintedFrames, paintOf } from './effects/keyframes-colour'
import type { Step, StepPart, TimelineContext } from './timeline-types'

/** keyframes a second where the browser plays sampled keyframes (springs, procedural effects) */
const SAMPLE_FPS = 60
/** at most this many sampled keyframes a step: one minute at 60 fps (motion/principles.md 1.4) */
const MAX_SAMPLES = 3600

const bareOf = (el: CompileInput[1] | CanvasElement): { bare?: true } =>
  el.type === 'shape' && 'strokeWidth' in el && el.strokeWidth === 0 ? { bare: true } : {}

type CompileInput = Parameters<typeof compileEffect>

/**
 * Whether an effect may play on the shape and the text of a group. Not when the group is shown
 * twice, or again after it left: its parts would stay hidden until their own entrance.
 */
function playsInside(el: CanvasElement): boolean {
  if (!textInShape(el)) return false
  const kinds = effectsOf(el)
    .sort((a, b) => a.order - b.order)
    .map((a) => animationKind(a.effect))
    .filter((k) => k === 'entrance' || k === 'exit')
  return kinds.lastIndexOf('entrance') <= 0
}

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
    ...(extra.place ? { turned: extra.place.turned } : {}),
    ...(a.pptxPreset ? { scheme: ctx.scheme, paint: extra.paint } : {}),
    ...(extra.para ? { para: true as const } : {}),
    ...('fontSize' in el ? { em: Number(el.fontSize) } : {}),
    params: { ...effect.params, ...partPivot(a.effect, el), ...a.params },
    seed: seedOf(ctx.seed, el.id, extra.index ?? 0),
    depth: extra.depth !== undefined ? extra.depth : (el.depth ?? 0),
    duration: a.duration,
    type: el.type,
    ...(el.type === 'shape' && 'shapeId' in el ? { shape: String(el.shapeId) } : {}),
    ...bareOf(el),
    ...('warp' in el && el.warp ? { warped: true as const } : {}),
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
    ...(a.pptxPreset && playsInside(el as CanvasElement) ? { inside: true as const } : {}),
    ...(extra.band ? { band: extra.band } : {}),
    // the compiled element is whole (the narrower type is what the rest reads)
    ...(effect.outline ? outlineClip(el as CanvasElement) : {}),
    // Living Photo's picture: its photo, crop and data (living-photo.md, 3.2)
    ...(a.effect === 'living-photo' ? livingContext(el) : {}),
    id: el.id,
  }
}

/**
 * A Custom motion step on a native SVG asset's part turns about the part's bone pivot unless
 * it names its own `origin` (docs/spec/svg-asset-library.md, 11).
 */
function partPivot(effect: string, el: CompileInput[1]): { origin?: string } {
  const pivot = effect === 'keyframes' ? el.pivot : undefined
  return pivot ? { origin: `${pivot[0]} ${pivot[1]}` } : {}
}

/** a group's children for compileEffect's `extra` (none for other elements) */
export const kidsAt = (el: CanvasElement): { kids?: Kid[] } => {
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
        ...bareOf(c),
        ...(c.type === 'text' ? { chars: Array.from(c.text.replace(/\s/g, '')).length } : {}),
      }
    })
}

/**
 * An effect on a group that plays on its children (docs/spec/motion.md, 9.13): one step a
 * child, `member`, its `delay` for now the ms after the group's step starts (placeMembers
 * chains it), with the child placed on the page and the effect it plays.
 */
export function memberSteps(
  group: CanvasElement,
  a: ElementAnimation,
  step: Step,
  ctx: TimelineContext,
  given?: MotionEffect,
): { step: Step; el: CanvasElement; a: ElementAnimation }[] {
  const preset = given ? undefined : presetEffect(a)
  const effect = given ?? preset ?? effectOf(a.effect)
  const kids = kidsOf(group)
  if (!effect.members || !kids?.length || group.type !== 'group') return []
  const list: Member[] = effect.members(effectContext(a, group, ctx, { kids }))
  const steps = list.flatMap((m) => {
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
    // a preset's options (a side, an amount) are those of each part
    if (!m.params && !preset) delete own.params
    delete own.sync
    delete own.byParagraph
    return [
      {
        step: {
          id: child.id,
          effect: own.effect,
          duration: presetEffect(own)?.lasts(textOf(child)) ?? own.duration,
          delay: Math.max(0, Math.round(m.at)),
          ...(step.index !== undefined ? { index: step.index } : {}),
          member: true as const,
        },
        el: { ...child, x: group.x + child.x, y: group.y + child.y } as CanvasElement,
        a: own,
      },
    ]
  })
  // a preset's exit takes the group away only when the last letter in it has gone
  if (preset)
    step.duration = Math.max(step.duration, ...steps.map((s) => s.step.delay + s.step.duration))
  return steps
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
  // the effect of the document: a PowerPoint preset's player may not have loaded
  return memberSteps(group, a, step, ctx, effectOf(a.effect)).map((m) => ({
    id: m.el.id,
    a: m.a,
    at: m.step.delay,
  }))
}

/**
 * A group's steps with the members of effects on groups placed in time: each member
 * `delay` ms (its start) after its group's step, the group re-ordered by start time and
 * the delays chained again.
 */
export function placeMembers(steps: Step[], members: Map<Step, Step[]>): Step[] {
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
    Pick<ElementAnimation, 'params' | 'easing' | 'path' | 'trigger' | 'split' | 'pptxPreset'>
  >,
  el: Pick<CanvasElement, 'id' | 'type' | 'x' | 'y' | 'width' | 'height' | 'rotation'> & {
    opacity?: number
    depth?: number | null
    /** a native SVG asset's part: its bone pivot, % of its box */
    pivot?: [number, number]
    /** a pixel asset's frame group: its frame (svg-asset-library.md, 15) */
    assetFrame?: string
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
    /** where it stands on the slide, for PowerPoint's own frames */
    place?: SlidePlace
    /** the own colours it can paint, for the same */
    paint?: Step['paint']
    /** it plays on one paragraph */
    para?: boolean
  } = {},
): Pick<
  Step,
  | 'kind'
  | 'kf'
  | 'ease'
  | 'curve'
  | 'base'
  | 'hold'
  | 'fwd'
  | 'add'
  | 'rm'
  | 'reps'
  | 'pieces'
  | 'parts'
  | 'drag'
  | 'paint'
  | keyof RuntimePlan
> & {
  /** a loop whose period follows from the element (MotionEffect.period), a preset played by letters */
  duration?: number
} {
  const own = presetEffect(a)
  const onSlide = own && effectContext(a, { ...el, ...extra.place }, ctx, extra)
  const preset = onSlide && own.plays(onSlide) ? own : undefined
  const effect = preset ?? effectOf(a.effect)
  const ectx = (preset && onSlide) ?? effectContext(a, el, ctx, extra)
  // a period that follows from the element (a marquee's width at its speed)
  const period = effect.period?.(ectx)
  if (period) {
    ectx.duration = period
    a = { ...a, duration: period }
  }
  const eased = typeof effect.easing === 'function' ? effect.easing(ectx) : effect.easing
  // an effect stepped by default (`fps`) is smooth when the element names another easing
  // a sampled effect eased `steps(n)` holds its n frames exactly, stepped as on-twos is
  // (motion/principles.md, Easings): sampled smoothly, its frames would cross-fade
  const held = effect.sample && a.duration > 0 ? /^steps\((\d+)\)$/.exec(a.easing ?? '') : null
  const fps =
    a.easing === 'on-twos' || a.easing === 'on-threes'
      ? STEPPED_FPS[a.easing]
      : held
        ? (Number(held[1]) * 1000) / a.duration
        : a.easing
          ? 0
          : (effect.fps ?? 0)
  // flicker's dips depend on the run and the seed (1.4)
  const spec = fps
    ? eased
    : a.easing === 'flicker'
      ? flickerSpec(a.duration, ectx.seed, eased)
      : (a.easing ?? eased)
  const css = cssEasing(spec)
  const out: ReturnType<typeof compileEffect> = { kind: effect.kind, rm: effect.reduced }
  if (period) out.duration = period
  if (own && extra.text !== undefined)
    out.duration = preset && !ectx.warped ? preset.lasts(extra.text) : a.duration
  if (effect.holds === true || (effect.holds && effect.holds(ectx))) out.hold = true
  // PowerPoint's emphasis or exit shows nothing of itself before it starts: a Blink begins hidden,
  // and an exit's full mask would undo the entrance's before it
  if (preset && preset.kind !== 'entrance') out.fwd = true
  if (effect.drag) out.drag = true
  if (effect.adds?.(ectx)) out.add = true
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
  // a pixel asset's frame group: a step's opacity is the frame's own, not a factor of its
  // rest opacity (svg-asset-library.md, 15 Hosts), so a hold key shows a frame that rests hidden
  if (el.opacity !== undefined && el.opacity !== 1 && !el.assetFrame) out.base = el.opacity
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
  const n = Math.max(2, Math.min(MAX_SAMPLES, Math.ceil((a.duration / 1000) * rate)))
  // stepped: one keyframe at the start of each held frame (and the end), so a frame
  // shows for its whole 1/12 or 1/8 s whatever the duration
  const frame = fps && n < MAX_SAMPLES && a.duration > 0 ? 1000 / fps / a.duration : 1 / n
  /** one keyframe per frame (a stepped easing: one at the start of each of its frames) */
  const sampled = (at: (q: number) => MotionKeyframe | Omit<MotionKeyframe, 'o'>) =>
    Array.from({ length: n + 1 }, (_, i) => {
      // 49 * (1 / 49) is less than 1, and a browser adds its own last keyframe at rest
      const o = i === n ? 1 : Math.min(1, i * frame)
      return { o, ...at(fps ? stepped(o, a.duration, fps) : o) }
    }) as MotionKeyframe[]
  /** keyframes as the browser plays them: as written where CSS has the easing, else sampled */
  const play = (kf: MotionKeyframe[]): Pick<Step, 'kf' | 'ease' | 'curve'> => {
    // a draw range's undrawn first frame is not of its dash's form: sampled (Draw range)
    if (css && !fps && !kf.some((f) => f.drawFrom !== undefined))
      return effect.curve
        ? { kf: filled(kf, segment), curve: css, ease: 'linear' }
        : { kf: filled(kf, segment), ease: css }
    const samples = sampled((q) => frameAt(kf, q, segment, whole))
    if (fps) return { kf: samples, ease: 'steps(1,end)' }
    return {
      kf: keepCuts(kf, samples, whole ?? ((q) => q), (p) => frameAt(kf, p, segment)),
      ease: 'linear',
    }
  }
  // a shape's stroke draws by its length on the page (StepPart.len); a line without end caps
  // too, which the video compositor strokes itself (its caps keep their own lengths)
  const ends = el as { startCap?: string; endCap?: string }
  const capless = el.type === 'line' && ends.startCap === 'none' && ends.endCap === 'none'
  const len =
    (el.type === 'shape' || capless) && ectx.route ? Math.round(pathLength(ectx.route)) : 0
  // a shape's outline of several pieces, or a dashed one: ShapeBody draws each as `piece-k`
  // (StepPart.len)
  const subpaths = len ? splitSubpaths(ectx.route!) : []
  const byPieces =
    subpaths.length > 1 || (el.type === 'shape' && len > 0 && dashedDraw(el as ShapeElement))
  const parts = Object.entries(effect.parts?.(ectx) ?? {}).flatMap(([part, kf]): StepPart[] => {
    if (!kf.length) return []
    if (part === 'stroke' && byPieces) {
      const track = withEnds(kf)
      const at = (q: number) =>
        frameAt(track, fps ? stepped(q, a.duration, fps) : q, segment, whole)
      if (track.some((f) => f.drawFrom !== undefined))
        return rangedPieces(at, subpaths.map(pathLength), fps ? 'steps(1,end)' : 'linear')
      return pieceParts(
        (q) => at(q).draw ?? 0,
        subpaths.map(pathLength),
        fps ? 'steps(1,end)' : 'linear',
      )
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
  // colour keyframes paint what the element has paint for, nothing else (12.9)
  const paint = out.kf && paintOf(el as CanvasElement, out.kf)
  if (out.kf) out.kf = paintedFrames(out.kf, paint)
  if (paint) out.paint = paint
  // a material mask shows one whole sprite frame at a time
  if (out.mask && out.kf) out.ease = 'steps(1,end)'
  return out
}

/**
 * `samples` with each cut of `kf` (two keyframes at one offset: a path's jump between its
 * pieces) that the run's progress `at` passes between two samples put back as a pair of
 * keyframes where it passes, so the linear blend between samples never slides across the
 * gap (editors/design-slide-tools.md, Motion paths)
 */
function keepCuts(
  kf: MotionKeyframe[],
  samples: MotionKeyframe[],
  at: (o: number) => number,
  value: (p: number) => MotionFrame,
): MotionKeyframe[] {
  const cuts = kf.flatMap((f, j) => (j && kf[j - 1]!.o === f.o ? [j] : []))
  if (!cuts.length) return samples
  const side = ({ o: _, ...rest }: MotionKeyframe) => rest
  return samples.flatMap((s, i) => {
    const next = samples[i + 1]
    if (!next) return [s]
    const added = cuts.flatMap((j) => {
      const c = kf[j]!.o
      // at the cut's offset a keyframe list shows the next piece
      const past = (o: number) => at(o) >= c
      if (past(s.o) === past(next.o)) return []
      let lo = s.o
      let hi = next.o
      for (let k = 0; k < 30; k++) {
        const mid = (lo + hi) / 2
        if (past(mid) === past(s.o)) lo = mid
        else hi = mid
      }
      const end = { o: hi, ...value(c), ...side(kf[j - 1]!) }
      const start = { o: hi, ...value(c), ...side(kf[j]!) }
      return past(s.o) ? [start, end] : [end, start]
    })
    return [s, ...added.sort((a, b) => a.o - b.o)]
  })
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

/**
 * A draw range over a stroke of several pieces (motion/build-foundation.md, Draw range): the
 * whole stroke's stretch at the share `q` of the run, `at(q)`, cut to each piece, sampled
 * 48 times over the run.
 */
function rangedPieces(at: (q: number) => MotionFrame, lens: number[], ease: string): StepPart[] {
  const total = lens.reduce((s, l) => s + l, 0) || 1
  const r = (n: number) => Math.round(n * 1e4) / 1e4
  const n = 48
  let start = 0
  return lens.map((l, k): StepPart => {
    const kf: MotionKeyframe[] = []
    for (let i = 0; i <= n; i++) {
      const f = at(i / n)
      const cut = (v: number) => (l > 0 ? Math.min(1, Math.max(0, (v * total - start) / l)) : 0)
      const a = cut(f.drawFrom ?? 0)
      const b = cut(f.draw ?? 1)
      kf.push({ o: r(i / n), drawFrom: r(a), draw: r(Math.max(a, b)) })
    }
    start += l
    return { part: `piece-${k}`, kf, ease, len: Math.round(l) }
  })
}

/** a chart's data as batch 2's chart effects read it, and the part a step plays (chart-parts.ts) */
export function chartOf(
  el: CanvasElement,
  paragraph: number | undefined,
): { chart?: EffectContext['chart']; part?: { index: number; count: number } } {
  if (el.type !== 'chart') return {}
  const data = el.chart
  const combo = data.type === 'combo' ? comboLayout(data) : []
  const chart = {
    type: data.type,
    categories: data.categories.length,
    values: data.series[0]?.values ?? [],
    series: data.series.map((s) => s.values),
    lines: data.series.flatMap((_, k) => (data.type === 'line' || combo[k]?.line ? [k] : [])),
  }
  if (paragraph === undefined) return { chart }
  return { chart, part: { index: paragraph, count: chart.categories } }
}

/**
 * An effect on a chart's parts (chart-parts.ts): `step` becomes the rest of the chart (the
 * part numbered after the categories) and the categories' steps are returned, to play
 * right after it in the same group.
 */
export function chartSteps(el: CanvasElement, a: ElementAnimation, step: Step): Step[] {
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
export function textOf(el: CanvasElement, paragraph?: number): string | undefined {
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

/** what draw-on and route-draw draw: the element's own stroke, and whether it is a drawn kind */

/** the element's box in page px (a group's children are placed in their group) */
export function placed(page: Page, id: string): CanvasElement | undefined {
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
