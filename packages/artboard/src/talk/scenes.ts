// SPDX-License-Identifier: Apache-2.0
// Slides as the scenes of a video document, each build at the time a talk played it: a
// recorded talk (talk-video.ts), and a presentation template used in a video (docs/spec/video.md,
// 1). Free of the interface's strings, so the CLI runs it in Node.
import { animationKind, effectsOf, MEDIA_EFFECTS, setEffects } from '../animation/effects'
import { documentSeed } from '../animation/random'
import { buildTimeline, pageContext, type Step } from '../animation/timeline'
import { firedSteps, ZOOM_MS } from '../components/show/stage'
import { flyThroughMove, stopOf, videoFlyThrough } from '../export/video/fly-through-frames'
import { planVideo } from '../export/video/plan'
import { slidesOf } from '../fly-through/slides'
import { withPageNumber } from '../text/field'
import type {
  ArtboardDocument,
  CanvasElement,
  ElementAnimation,
  MediaElement,
  Page,
  SlideTimeline,
  Template,
} from '../types'
import type { TalkRecording, TalkSlide } from '../types-show'
import { createDocument } from '../utils/factory'
import { uid } from '../utils/id'
import { forEachElement } from '../utils/pages'
import { clonePageWithNewIds } from '../utils/resize'
import { autoplays, SCENE_DEFAULT, SCENE_MAX, SCENE_MIN } from '../video/model'

/** a slide on show from `from` to `to`, ms on the recording's clock */
interface Visit {
  slide: TalkSlide
  index: number
  from: number
  to: number
}

/**
 * The times the slides were shown. One too short for a scene, or of a slide deleted since, is
 * covered by the one before it, so everything after keeps its place under the voice.
 */
export function visits(doc: ArtboardDocument, { slides, duration }: TalkRecording): Visit[] {
  const found = slides.map((slide, k) => ({
    slide,
    index: doc.pages.findIndex((p) => p.id === slide.page),
    length: (slides[k + 1]?.at ?? duration) - slide.at,
  }))
  const there = found.filter((v) => v.index >= 0)
  const long = there.filter((v) => v.length >= SCENE_MIN)
  const kept = long.length ? long : there.slice(-1)
  return kept.map(({ slide, index }, k) => ({
    slide,
    index,
    from: k ? slide.at : 0,
    to: kept[k + 1]?.slide.at ?? duration,
  }))
}

/** a step of the slide and when the talk played it; undefined: it never did */
interface Played {
  step: Step
  at?: number
  /** a click jumped over it to the pause point: it stands finished at once */
  jumped?: boolean
}

/** a slide's timeline on the recording's clock */
interface SlideTimes {
  timeline: SlideTimeline
  /** when the talk came to a time of it, and whether a click jumped there */
  of(ms: number): Pick<Played, 'at' | 'jumped'>
  /** when segment `k` came to its pause point */
  stop(k: number): number | undefined
}

/**
 * The show's clock (components/show/slide-clock.ts) as the talk kept it: `clicks` are by turns
 * when a segment came to its stop and when the next one started; the first starts at `start`.
 */
function slideTimes(timeline: SlideTimeline, { back, clicks = [] }: TalkSlide, start: number) {
  const { length, segments } = timeline
  const stop = (k: number): number | undefined => clicks[2 * k]
  const of: SlideTimes['of'] = (ms) => {
    if (ms >= length) return {}
    if (back) return { at: -Infinity }
    const k = segments.map((s) => s.start <= ms).lastIndexOf(true)
    const from = k ? clicks[2 * k - 1] : start
    if (from === undefined) return {}
    const at = from + ms - segments[k]!.start
    const stopped = stop(k) ?? Infinity
    return at > stopped ? { at: stopped, jumped: true } : { at }
  }
  return { timeline, of, stop } satisfies SlideTimes
}

/**
 * every step of a slide's timeline in the order the talk played them, then the others; its
 * automatic ones began once the fly-through's camera had arrived, `travel` ms after the slide
 */
function playedSteps(
  doc: ArtboardDocument,
  page: Page,
  { slide, from }: Visit,
  travel: number,
  times: SlideTimes | undefined,
  triggers: boolean,
): Played[] {
  const timeline = buildTimeline(page, { ...pageContext(doc, page), triggers })
  const alone = new Set<string>()
  forEachElement(page, (el) => void (autoplays(el) && alone.add(el.id)))
  const out: Played[] = []
  const play = (steps: Step[], start: number | undefined) => {
    let at = start
    for (const step of steps) {
      if (at !== undefined) at += step.delay
      // a chart's later parts and a group's members come with the effect's first step
      if (!step.chartPart && !step.member) out.push({ step, at })
    }
  }
  // a slide come back to stands as at its end
  const ended = slide.back ? -Infinity : undefined
  if (times) {
    let ms = 0
    for (const step of timeline.auto) {
      ms += step.delay
      // a clip that plays by itself has no effect: `clipCommands` plays it
      const own = step.kind !== 'media' || !alone.has(step.id)
      if (own && !step.chartPart && !step.member) out.push({ step, ...times.of(ms) })
    }
  } else play(timeline.auto, ended ?? from + travel)
  if (!times) timeline.clicks.forEach((steps, k) => play(steps, ended ?? slide.clicks?.[k]))
  const fired = slide.on?.map((o) => o.id) ?? []
  const run = new Set<Step[]>()
  slide.on?.forEach((o, k) => {
    const steps = firedSteps(timeline, fired, k)
    run.add(steps)
    play(steps, o.at)
  })
  for (const { clicks } of timeline.triggers ?? [])
    for (const steps of clicks) if (!run.has(steps)) play(steps, undefined)
  return out.sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity) || 0)
}

/** past every scene's end, also while the next one's transition still shows this one */
const NEVER = 2 * SCENE_MAX

/** `page` (a copy, changed in place) as it was from `start` to `end` of the talk */
function animate(
  page: Page,
  steps: Played[],
  start: number,
  end: number,
  times: SlideTimes | undefined,
): void {
  const byId = new Map<string, Played[]>()
  for (const p of steps) byId.set(p.step.id, [...(byId.get(p.step.id) ?? []), p])
  let order = 0
  forEachElement(page, (el) => {
    const effects = effectsOf(el)
    const own = byId.get(el.id) ?? []
    const played = own.filter((p) => p.at !== undefined && p.at < end)
    const waits = (p: Played) => animationKind(effects[p.step.index ?? 0]!.effect) === 'entrance'
    if (own[0] && !played.length && waits(own[0])) el.hidden = true
    // of a text built by paragraph: those not clicked in come when the scene is over
    const shown = new Set(played.map((p) => p.step.paragraph))
    const later = own.filter(
      (p) => p.step.paragraph !== undefined && !shown.has(p.step.paragraph) && waits(p),
    )
    const kept = effects.filter((a) => a.trigger === 'loop')
    for (const { step, at = start + NEVER, jumped } of [
      ...played,
      ...(played.length ? later : []),
    ]) {
      const { clickOn: _on, sync: _sync, byParagraph: _by, sound, ...a } = effects[step.index ?? 0]!
      const over = at < start
      // a clip played before is not played again
      if (over && MEDIA_EFFECTS.includes(a.effect)) continue
      const out: ElementAnimation = {
        ...a,
        trigger: 'auto',
        order: order++,
        delay: 0,
        at: over ? 0 : Math.round(at - start),
        // what was over before the scene stands from its first frame
        ...(over || jumped ? { duration: 1 } : sound && at < end ? { sound } : {}),
      }
      if (el.type === 'text' && step.paragraph !== undefined)
        out.params = { ...a.params, paragraph: step.paragraph }
      kept.push(out)
    }
    if (times && el.type === 'media' && !el.music) kept.push(...standing(kept, times, start, end))
    // a clip plays by itself in a video and on a slide with a timeline, and else only when started
    if (el.type === 'media' && !kept.some((a) => MEDIA_EFFECTS.includes(a.effect))) {
      const own = times && autoplays(el) ? clipCommands(el, times, start, end) : []
      for (const { effect, at } of own.length ? own : [{ effect: 'pause' as const, at: 0 }])
        kept.push({ effect, trigger: 'auto', order: order++, delay: 0, duration: 0, at })
    }
    setEffects(el, kept)
  })
}

/** what holds a clip with `commands` of its own at the pause points it plays over */
function standing(
  commands: readonly ElementAnimation[],
  { timeline: { segments }, of, stop }: SlideTimes,
  start: number,
  end: number,
): ElementAnimation[] {
  const own = commands.filter((a) => MEDIA_EFFECTS.includes(a.effect))
  return segments.slice(1).flatMap((next, k) => {
    const from = (stop(k) ?? Infinity) - start
    const last = own.filter((a) => a.at! <= from).at(-1)
    if (from + start >= end || last?.effect !== 'play') return []
    const to = (of(next.start).at ?? Infinity) - start
    const one = (effect: 'play' | 'pause', at: number): ElementAnimation => ({
      ...last,
      effect,
      at: Math.round(at),
    })
    // its own command there wins
    const goesOn = to + start < end && !own.some((a) => a.at === Math.round(to))
    return [one('pause', from), ...(goesOn ? [one('play', to)] : [])]
  })
}

/** a clip that plays by itself on a slide with a timeline: it stands still at the pause points */
function clipCommands(
  el: MediaElement,
  { timeline: { length, segments }, of, stop }: SlideTimes,
  start: number,
  end: number,
): { effect: 'play' | 'pause'; at: number }[] {
  const from = el.time?.start ?? 0
  const to = el.time?.end ?? length
  const commands = segments.flatMap((s, k) => {
    const until = segments[k + 1]?.start ?? length
    if (s.start >= to || until <= from) return []
    const plays = { effect: 'play' as const, at: of(Math.max(s.start, from)).at }
    // background music plays on over the pause points
    if (el.music) return s.start <= from ? [plays] : []
    return [plays, { effect: 'pause' as const, at: until < length ? stop(k) : undefined }]
  })
  return commands.flatMap(({ effect, at }) =>
    at !== undefined && at >= start && at < end ? [{ effect, at: Math.round(at - start) }] : [],
  )
}

/** the elements of `page` (a copy, changed in place) come and go as its timeline did in the talk */
function elementTimes(page: Page, { timeline, of }: SlideTimes, start: number, end: number): void {
  delete page.timeline
  forEachElement(page, (el) => {
    if (!el.time) return
    const shown = el.time.start ? of(el.time.start).at : -Infinity
    const gone = (el.time.end ?? Infinity) < timeline.length ? of(el.time.end!).at : undefined
    if (shown === undefined || shown >= end || (gone !== undefined && gone <= start))
      el.hidden = true
    delete el.time
    const time = {
      ...(shown !== undefined && shown > start ? { start: Math.round(shown - start) } : {}),
      ...(gone !== undefined && gone < end ? { end: Math.round(gone - start) } : {}),
    }
    if (Object.keys(time).length) el.time = time
  })
}

/** what the talk drew over the slide of `page` from `start` to `end` */
type Overlay = (page: Page, start: number, end: number) => CanvasElement[]

/**
 * The slides of the document's recorded talk as the scenes of a video, `over` drawn on each;
 * null without a talk, or when none of its slides is left. Without `triggers` what an element's
 * click starts is left out, as in the deck's own video: it stands there from the first frame.
 */
export function talkScenes(
  source: ArtboardDocument,
  over?: Overlay,
  triggers = true,
): ArtboardDocument | null {
  const { recording, sections: _s, customShows: _c, show: _l, ...doc } = source
  const shown = recording ? visits(source, recording) : []
  if (!recording || !shown.length) return null
  const pages: Page[] = []
  const used = new Set<string>()
  const stops = { ...source.flyThrough?.stops }
  const camera = videoFlyThrough(source)
  const flies = camera && slidesOf(camera.flyThrough) !== 'flat' ? camera : null
  let before: Page | undefined
  for (const visit of shown) {
    const from = source.pages[visit.index]!
    const move =
      flies && before
        ? flyThroughMove(flies, stopOf(flies, before.id), stopOf(flies, from.id), Infinity)
        : undefined
    before = from
    const travel = move?.duration ?? 0
    const times = from.timeline && slideTimes(from.timeline, visit.slide, visit.from + travel)
    const steps = playedSteps(source, from, visit, travel, times, triggers)
    for (let start = visit.from, end; start < visit.to; start = end) {
      end = Math.min(visit.to, start + SCENE_MAX)
      // the rest must be long enough for a scene
      if (visit.to - end < SCENE_MIN && end < visit.to) end = visit.to - SCENE_MIN
      let page: Page = JSON.parse(JSON.stringify(from))
      animate(page, steps, start, end, times)
      if (times) elementTimes(page, times, start, end)
      page.elements = numbered(page.elements, visit.index + 1)
      page.elements.push(
        // over the slide as in the show: the page's camera moves none of them
        ...(over?.(page, start, end) ?? []).map((el) => ({ ...el, depth: null })),
      )
      page.advanceAfter = Math.round(end) - Math.round(start)
      delete page.hidden
      if (visit.slide.back || start > visit.from) {
        delete page.transition
        delete page.transitionSound
      } else if (visit.slide.zoom) page.transition = { effect: 'zoom', duration: ZOOM_MS }
      // a slide shown again is a scene of its own, at the same stop of a fly-through
      if (used.has(from.id)) {
        page = clonePageWithNewIds(page)
        if (stops[from.id]) stops[page.id] = stops[from.id]!
      }
      used.add(from.id)
      pages.push(page)
    }
  }
  return {
    ...doc,
    id: uid(),
    kind: 'video',
    // its random choices are the deck's, though it is another document
    motion: { ...doc.motion, seed: documentSeed(source) },
    pages,
    ...(doc.flyThrough ? { flyThrough: { ...doc.flyThrough, stops } } : {}),
  }
}

/**
 * A presentation template as a video one, each slide a scene (docs/spec/video.md, 1): the talk
 * nobody gave, its slides and clicks where the deck's own video has them. For one page of it
 * (`whole` false) there is no fly-through: the document it joins does not take one.
 */
export function templateScenes(template: Template, whole = true): Template {
  const { id, name, width, height, pages } = template
  const flyThrough = whole ? template.flyThrough : undefined
  const deck: ArtboardDocument = {
    ...createDocument({ name, width, height }),
    kind: 'deck',
    template: id,
    pages,
    ...(flyThrough ? { flyThrough } : {}),
  }
  const video = deckScenes(deck)
  if (!video) return template
  return {
    ...template,
    category: 'video',
    pages: video.pages,
    ...(video.flyThrough ? { flyThrough: video.flyThrough } : {}),
  }
}

/** A deck's slides as the scenes of a video: the talk nobody gave, timed as the deck's own video. */
export function deckScenes(
  deck: ArtboardDocument,
  perPage = SCENE_DEFAULT,
  /** the least time a slide needs, ms */
  least: (page: Page) => number = () => SCENE_MIN,
): ArtboardDocument | null {
  const { pages } = deck
  // every slide, so that a page keeps its number
  const plan = planVideo(deck, { pages: pages.map((_, i) => i), perPage, holds: true })
  const flat = slidesOf(plan.flyThrough?.flyThrough) === 'flat'
  let at = 0
  const slides = plan.pages.map(({ index, duration, clicks, holds, move }): TalkSlide => {
    const page = pages[index]!
    const start = at
    // the camera's way comes before the slide's own time
    const from = start + (flat ? 0 : (move?.full ?? 0))
    at = from + Math.max(duration, SCENE_MIN, least(page))
    let held = 0
    const times = page.timeline
      ? (holds ?? []).flatMap((h) => [h.at + held, h.at + (held += h.ms)])
      : clicks
    return { page: page.id, at: start, clicks: times.map((ms) => from + ms) }
  })
  return talkScenes({ ...deck, recording: { duration: at, slides } }, undefined, false)
}

/** the slide-number boxes as text: a scene's place in the video is not its slide's number */
const numbered = (els: CanvasElement[], n: number): CanvasElement[] =>
  els.map((el) => {
    if (el.type === 'group') return { ...el, children: numbered(el.children, n) }
    if (el.type !== 'text' || el.field !== 'slide-number') return el
    const { field: _f, fieldType: _t, ...text } = withPageNumber(el, n)
    return text
  })
