// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
// A page's timeline: its groups of steps (split from timeline.ts).
import type { CanvasElement, ElementAnimation, ElementTime, MediaElement, Page } from '../types'
import { autoplays, clipSettings } from '../video/model'
import { textParagraphs } from '../text/runs'
import { animationKind, effectsOf } from './effects'
import { countStepFrames } from './countup'
import { cssEasing, easing } from './easing'
import { CLIPS, withEnds, type MotionKeyframe } from './frame'
import type { EffectContext, ParamValue } from './registry'
import { effectOf } from './effects/index'
import { DRIFT_DIRECTIONS } from './effects/drift'
import { HIDDEN_FROM } from './effects/wipe'
import { cameraFocus, depthOf } from './depth'
import { fnv1a } from './random'
import { strokeOf, strokeRoute } from './parts'
import { pathPoints } from './effects/path'
import { absoluteBoxes, scrubPlan, SCRUBBED, type ScrubSource } from './scrub'
import { presetEffect, slidePlaces } from './preset-player'
import { sequenceSteps } from './sequence'
import { pressGroups, pressOrigin } from './press'
import { isEffectSound, soundKey } from '../sound/sounds'
import { DEFAULT_CONTEXT, type Step, type Timeline, type TimelineContext } from './timeline-types'
import {
  chartOf,
  chartSteps,
  compileEffect,
  groupEnd,
  kidsAt,
  memberSteps,
  placeMembers,
  placed,
  textOf,
} from './timeline-compile'
import { autoInTurn, fromAt, startAt } from './timeline-starts'
import { paintable, unpainted } from './effects/keyframes-colour'
import { resolveLinks } from './link'
import { parseLinks } from './effects/keyframes-link'
import { CAMERA_MOVES } from '../export/glad-transitions'

/** the page band a scroll step scrubs over: the section holding the element, else its own box */
function scrollRange(
  page: Page,
  el: CanvasElement & { parents?: string[] },
): { range: { top: number; height: number }; sec?: string } {
  const mid = el.y + el.height / 2
  const sections = page.elements.filter(
    (s) => s.role === 'section' && !s.hidden && s.y <= mid && s.y + s.height >= mid,
  )
  const band = sections.sort((x, y) => x.height - y.height)[0] ?? el
  const range = { top: band.y, height: band.height }
  return band.id === el.id || el.parents?.includes(band.id) ? { range } : { range, sec: band.id }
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
  /** a video's scene, or a slide with a timeline, which plays as one */
  const video = ctx.video || !!page.timeline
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
  const shown = new Set<string>()
  const walk = (els: CanvasElement[], from = 0, until?: number) => {
    for (const el of els) {
      if (el.hidden) continue
      shown.add(el.id)
      let start = from
      let end = until
      if (video && (el.time?.start !== undefined || el.time?.end !== undefined)) {
        times[el.id] = { ...el.time }
        opacities.set(el.id, el.opacity)
        start = el.time.start ?? from
        end = el.time.end ?? until
      }
      if (start > 0) startOf.set(el.id, start)
      if (video && el.type === 'media' && !el.music)
        clips.push({ el, start, ...(end !== undefined ? { end } : {}) })
      effectsOf(el).forEach((a, n) =>
        found.push({
          id: el.id,
          // a click step plays as an automatic step in its place in the order
          // (its `at` stays a click's: none, docs/spec/video.md, 1, Absolute starts)
          a: video && a.trigger === 'click' ? { ...a, trigger: 'auto', at: undefined } : a,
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
  let places: ReturnType<typeof slidePlaces> | undefined
  /** each step's element and effect, compiled once the play order is known */
  const source = new Map<Step, { el: CanvasElement; a: ElementAnimation }>()
  /** the children's steps of effects on groups (9.13), by the group's step */
  const members = new Map<Step, Step[]>()
  const onClick = clickSequence(timeline.clicks)
  /** the sequences of the elements that start their own */
  const onElement = new Map<string, ReturnType<typeof clickSequence>>()
  for (const { id, a, n, el } of found) {
    const on = a.trigger === 'click' && a.clickOn && shown.has(a.clickOn) ? a.clickOn : null
    if (on && !ctx.triggers) continue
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
      if (a.trigger === 'scroll')
        Object.assign(step, scrollRange(page, { ...el, ...boxes.get(el.id) }))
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
      const count = countStepFrames(el.text, a)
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
    let sequence = on ? onElement.get(on) : onClick
    if (on && !sequence) {
      const clicks: Step[][] = []
      ;(timeline.triggers ??= []).push({ on, clicks })
      onElement.set(on, (sequence = clickSequence(clicks)))
    }
    sequence!.add(a.order, [step, ...cats], rest)
  }
  for (const sequence of [onClick, ...onElement.values()]) sequence.end()
  // a preset played letter by letter lasts until its last letter: what follows waits for it
  for (const [step, { el, a }] of source) {
    const text = textOf(el, step.paragraph)
    if (text !== undefined) step.duration = presetEffect(a)?.lasts(text) ?? step.duration
  }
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
  const placed = (group: Step[]) => placeMembers(synced(group, source, page), members)
  timeline.clicks = timeline.clicks.map(placed)
  for (const t of timeline.triggers ?? []) t.clicks = t.clicks.map(placed)
  const clicked = [timeline, ...(timeline.triggers ?? [])].flatMap((t) => t.clicks)

  // compiled in play order: a motion path starts where the element's earlier paths left it; one
  // a click on an element starts comes at any time, so the player puts it where the element is
  const anytime = new Set((timeline.triggers ?? []).flatMap((t) => t.clicks.flat()))
  const moved = new Map<string, { x: number; y: number }>()
  const compile = (step: Step) => {
    const { el, a } = source.get(step)!
    const key = step.paragraph === undefined ? step.id : `${step.id}#${step.paragraph}`
    const at = anytime.has(step) ? undefined : moved.get(key)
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
          ...(a.pptxPreset ? { place: (places ??= slidePlaces(page)).get(el.id) } : {}),
          // a colour paints the whole element or a paragraph's letters, never one paragraph
          ...(a.pptxPreset ? { paint: paintable(el), para: step.paragraph !== undefined } : {}),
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
    // colour keyframes paint the whole element, never one paragraph (custom-motion-extras.md 12.9)
    if (step.paragraph !== undefined && step.paint) unpainted(step)
    const end = step.effect === 'path' ? step.kf?.at(-1) : undefined
    if (end && !anytime.has(step)) moved.set(key, { x: end.x ?? 0, y: end.y ?? 0 })
  }
  for (const step of [...timeline.auto, ...clicked.flat()]) compile(step)
  if (clips.length) timeline.auto = clipSteps(timeline, clips)
  for (const group of [timeline.auto, ...clicked]) maskBudget(group)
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
  // linked values read their source's own steps (custom-motion-extras.md 12.10)
  resolveLinks(timeline, (s) =>
    s.effect === 'keyframes' ? parseLinks(source.get(s)?.a.params?.link) : [],
  )
  const plan = scrubPlan(page, scrubs, ctx, boxes, compileEffect)
  if (plan.scrub.length) timeline.scrub = plan.scrub
  if (plan.pins.length) timeline.pins = plan.pins
  // the elements whose own effects clip them: the camera's clip plays under those (9.26)
  const clipped = new Set(
    [...timeline.auto, ...clicked.flat()]
      .filter((s) => s.kf?.some((f) => CLIPS.some((p) => f[p])))
      .map((s) => s.id),
  )
  // an effect sounds once: never again on its later paragraphs, members or chart parts
  for (const s of [...timeline.auto, ...clicked.flat()])
    if (s.more || s.member || s.chartPart) delete s.sound
  // keyframes in sequence on one element wait at the earlier step's frames (12.12)
  sequenceSteps(timeline.auto)
  const camera = [
    ...cameraSteps(page, ctx, autoEnd, clipped),
    ...transitionSteps(page, ctx),
    ...timeSteps(times, opacities),
  ]
  if (camera.length) timeline.camera = camera
  return timeline
}

/**
 * Fills `clicks` with the groups of one sequence of clicks: effects of one order play on one
 * click, and the later paragraphs of a By Paragraph build each on their own after its group
 */
function clickSequence(clicks: Step[][]) {
  let waiting: Step[] = []
  let last: number | null = null
  const end = () => {
    for (const step of waiting) clicks.push([step])
    waiting = []
  }
  const add = (order: number, steps: Step[], paragraphs: Step[]) => {
    if (order !== last) {
      end()
      clicks.push(steps)
      last = order
    } else clicks[clicks.length - 1]!.push(...steps)
    waiting.push(...paragraphs)
  }
  return { add, end }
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
  // a move this version does not know is kept in the file and holds still
  if (!camera || !CAMERA_MOVES.has(camera.move)) return []
  const move = camera.move
  const size = { width: ctx.width, height: ctx.height }
  const racking = move === 'rack-focus'
  const duration =
    camera.duration ??
    (racking ? effectOf(move).duration : undefined) ??
    page.timeline?.length ??
    page.advanceAfter ??
    autoEnd + 4000
  // push in and pull out scale about the page's focus; drift and depth parallax slide
  const pushing = move === 'push-in' || move === 'pull-out'
  const focus = pushing ? cameraFocus(page, size) : null
  const directions = Object.keys(DRIFT_DIRECTIONS)
  // along the reading direction or upwards, chosen from the seed
  const direction =
    camera.direction ?? (fnv1a(`${ctx.seed}:${page.id}:camera`) % 2 ? 'up' : 'right')
  if (!pushing && !racking && !directions.includes(direction)) return []
  const steps: Step[] = []
  for (const el of page.elements) {
    if (el.hidden) continue
    const depth = depthOf(el, size)
    // the push and the focus take the page plane too; the slides leave it still, depth parallax all
    // but pictures and elements whose depth is written (docs/spec/motion.md, 9.7, 7.14)
    if (pushing || racking ? depth === null : !depth) continue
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
  if (el.type === 'text' && !a.byParagraph && typeof a.params?.paragraph === 'number')
    // its paragraph may be deleted since: a file that names one past the end is damaged
    return [Math.min(a.params.paragraph, textParagraphs(el).length - 1)]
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
