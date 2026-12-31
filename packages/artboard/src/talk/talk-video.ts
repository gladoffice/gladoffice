// SPDX-License-Identifier: Apache-2.0
// A recorded talk as a video document (docs/spec/editors/design-slide-tools.md, Record a
// talk): a scene for each time a slide was shown, its builds at the times they were clicked,
// the voice on the Voice lane. The video export draws it and the Video editor edits it.
import { animationKind, effectsOf, MEDIA_EFFECTS, setEffects } from '../animation/effects'
import { documentSeed } from '../animation/random'
import { buildTimeline, pageContext, type Step } from '../animation/timeline'
import { t } from '../i18n'
import { withPageNumber } from '../text/field'
import type {
  ArtboardDocument,
  CanvasElement,
  ElementAnimation,
  MediaElement,
  Page,
  SlideTimeline,
} from '../types'
import type { TalkRecording, TalkSlide } from '../types-show'
import { createMedia } from '../media/media'
import { createShape } from '../utils/factory'
import { uid } from '../utils/id'
import { forEachElement, pageHeight } from '../utils/pages'
import { clonePageWithNewIds } from '../utils/resize'
import { autoplays, SCENE_MAX, SCENE_MIN } from '../video/model'
import { strokeShape } from '../utils/ink'
import { MAX_KEYFRAMES } from '../animation/effects/keyframes'
import { LASER, LASER_OPACITY, laserRadius, showPen } from '../components/show/ink-look'
import { firedSteps, ZOOM_MS } from '../components/show/stage'
import { flyThroughMove, stopOf, videoFlyThrough } from '../export/video/fly-through-frames'
import { slidesOf } from '../fly-through/slides'
import { cameraBox } from './camera'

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
function visits(doc: ArtboardDocument, { slides, duration }: TalkRecording): Visit[] {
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
): Played[] {
  const timeline = buildTimeline(page, { ...pageContext(doc, page), triggers: true })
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
      const own = step.kind !== 'media' || step.index !== undefined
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
    // a clip plays by itself in a video and on a slide with a timeline, and else only when started
    if (el.type === 'media' && !kept.some((a) => MEDIA_EFFECTS.includes(a.effect))) {
      const own = times && autoplays(el) ? clipCommands(el, times, start, end) : []
      for (const { effect, at } of own.length ? own : [{ effect: 'pause' as const, at: 0 }])
        kept.push({ effect, trigger: 'auto', order: order++, delay: 0, duration: 0, at })
    }
    setEffects(el, kept)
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

/** the black and white screens of `start` to `end`, over everything on the page */
function screens(
  doc: ArtboardDocument,
  page: Page,
  talk: TalkRecording,
  start: number,
  end: number,
) {
  return (talk.screens ?? [])
    .filter((s) => s.at < end && s.end > start)
    .map((s) =>
      createShape({
        x: 0,
        y: 0,
        width: doc.width,
        height: pageHeight(doc, page),
        fill: s.color === 'black' ? '#000000' : '#ffffff',
        name: s.color === 'black' ? t('Black screen') : t('White screen'),
        time: {
          ...(s.at > start ? { start: Math.round(s.at - start) } : {}),
          ...(s.end < end ? { end: Math.round(s.end - start) } : {}),
        },
      }),
    )
}

/** the pen's and highlighter's strokes on `page` from `start` to `end`: each draws on as it was drawn */
function strokes(
  { width }: ArtboardDocument,
  id: string,
  talk: TalkRecording,
  start: number,
  end: number,
) {
  return (talk.ink ?? [])
    .filter((s) => s.page === id && s.at < end && (s.gone ?? Infinity) > start)
    .map(({ at, end: up, gone, d, highlighter }) => {
      const draws: ElementAnimation = {
        effect: 'draw-on',
        trigger: 'auto',
        order: 0,
        delay: 0,
        at: Math.round(at - start),
        duration: Math.max(1, Math.round(up - at)),
        easing: 'linear',
        params: { fill: 0 },
      }
      return createShape({
        ...strokeShape(d, showPen(highlighter, width)),
        ...(at < start ? {} : { animation: draws }),
        ...(gone !== undefined && gone < end ? { time: { end: Math.round(gone - start) } } : {}),
      })
    })
}

type LaserPoint = NonNullable<TalkRecording['laser']>[number][number]

/**
 * a trail from `start` to `end` in runs of at most `MAX_KEYFRAMES` points; a rest is a run of
 * its own, so that the movement after it keeps its times
 */
function dotRuns(trail: LaserPoint[], start: number, end: number): LaserPoint[][] {
  const runs: LaserPoint[][] = []
  let resting = false
  trail.forEach((p, k) => {
    const last = trail[k - 1]
    if (!last || p[0] <= start || last[0] >= end) return
    const rest = p[1] === last[1] && p[2] === last[2]
    const run = runs.at(-1)
    if (!run || rest || resting || run.length === MAX_KEYFRAMES)
      runs.push([[Math.max(start, last[0]), last[1], last[2]]])
    runs.at(-1)!.push([Math.min(end, p[0]), p[1], p[2]])
    resting = rest
  })
  return runs
}

/** the laser's dot from `start` to `end`, an element for every run of it */
function laserDots(
  { width }: ArtboardDocument,
  id: string,
  talk: TalkRecording,
  start: number,
  end: number,
) {
  const r = laserRadius(width)
  const dots: CanvasElement[] = []
  for (const trail of talk.laser ?? []) {
    // pointed at a slide this scene only covers
    const on = talk.slides.filter((s) => s.at <= trail[0]![0]).at(-1)
    if (on?.page !== id) continue
    for (const points of dotRuns(trail, start, end)) {
      const [from, x0, y0] = points[0]!
      const duration = points.at(-1)![0] - from
      if (duration <= 0) continue
      const at = Math.round(from - start)
      const kf = points.map(([ms, x, y]) => ({
        offset: (ms - from) / duration,
        x: x - x0,
        y: y - y0,
      }))
      dots.push(
        createShape({
          shapeId: 'circle',
          name: t('Laser pointer'),
          x: x0 - r,
          y: y0 - r,
          width: 2 * r,
          height: 2 * r,
          fill: LASER,
          opacity: LASER_OPACITY,
          time: { ...(at > 0 ? { start: at } : {}), end: at + duration },
          animation: {
            effect: 'keyframes',
            trigger: 'auto',
            order: 0,
            delay: 0,
            at,
            duration,
            easing: 'linear',
            params: { kf: JSON.stringify(kf) },
          },
        }),
      )
    }
  }
  return dots
}

/** the camera's picture on page `id` from `start` to `end`, an element for every clip of it */
function pictures(
  doc: ArtboardDocument,
  page: Page,
  id: string,
  { camera }: TalkRecording,
  start: number,
  end: number,
) {
  if (!camera || camera.hidden?.includes(id)) return []
  const { shape } = camera
  const box = cameraBox(camera, { width: doc.width, height: pageHeight(doc, page) })
  return camera.clips.flatMap(({ src, at, duration }, k) => {
    // its last picture stands until the next clip's first: no flicker between them
    const next = camera.clips[k + 1]?.at ?? Infinity
    const until = next - (at + duration) < SCENE_MIN ? next : at + duration
    if (at >= end || until <= start) return []
    const el = createMedia({
      kind: 'video',
      src,
      mimeType: src.slice('data:'.length, src.indexOf(';')),
      name: t('Camera picture'),
      ...box,
    })
    const time = {
      ...(at > start ? { start: Math.round(at - start) } : {}),
      ...(until < end ? { end: Math.round(until - start) } : {}),
    }
    return [
      {
        ...el,
        duration,
        fit: 'cover' as const,
        clipShape:
          shape === 'round'
            ? { circle: [50, 50, 50] as [number, number, number] }
            : {
                inset: [0, 0, 0, 0] as [number, number, number, number],
                round: Math.round(box.height * 0.08),
              },
        clip: { muted: true as const, ...(at < start ? { offset: start - at } : {}) },
        ...(Object.keys(time).length ? { time } : {}),
      },
    ]
  })
}

/** The document's recorded talk as a video; null without one, or when none of its slides is left. */
export function talkVideo(source: ArtboardDocument): ArtboardDocument | null {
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
    const steps = playedSteps(source, from, visit, travel, times)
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
        ...[
          ...strokes(source, from.id, recording, start, end),
          ...laserDots(source, from.id, recording, start, end),
          ...pictures(source, page, from.id, recording, start, end),
          ...screens(source, page, recording, start, end),
        ].map((el) => ({ ...el, depth: null })),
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
    ...(recording.voice
      ? {
          audio: recording.voice.map(({ src, at, duration }) => ({
            id: uid(),
            track: 'voice',
            src,
            name: t('Voice recording'),
            start: at,
            duration,
          })),
        }
      : {}),
  }
}

/** the slide-number boxes as text: a scene's place in the video is not its slide's number */
const numbered = (els: CanvasElement[], n: number): CanvasElement[] =>
  els.map((el) => {
    if (el.type === 'group') return { ...el, children: numbered(el.children, n) }
    if (el.type !== 'text' || el.field !== 'slide-number') return el
    const { field: _f, fieldType: _t, ...text } = withPageNumber(el, n)
    return text
  })
