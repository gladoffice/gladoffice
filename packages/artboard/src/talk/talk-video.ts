// SPDX-License-Identifier: Apache-2.0
// A recorded talk as a video document (docs/spec/editors/design-slide-tools.md, Record a
// talk): a scene for each time a slide was shown, its builds at the times they were clicked,
// the voice on the Voice lane. The video export draws it and the Video editor edits it.
import { animationKind, effectsOf, MEDIA_EFFECTS, setEffects } from '../animation/effects'
import { documentSeed } from '../animation/random'
import { buildTimeline, pageContext, type Step } from '../animation/timeline'
import { t } from '../i18n'
import { withPageNumber } from '../text/field'
import type { ArtboardDocument, CanvasElement, ElementAnimation, Page } from '../types'
import type { TalkRecording, TalkSlide } from '../types-show'
import { createShape } from '../utils/factory'
import { uid } from '../utils/id'
import { forEachElement, pageHeight } from '../utils/pages'
import { clonePageWithNewIds } from '../utils/resize'
import { SCENE_MAX, SCENE_MIN } from '../video/model'
import { inkShape } from '../utils/ink'
import { MAX_KEYFRAMES } from '../animation/effects/keyframes'
import { INK, LASER, LASER_OPACITY, inkWidth, laserRadius } from '../components/show/ink-look'
import { firedSteps, ZOOM_MS } from '../components/show/stage'
import { flyThroughMove, stopOf, videoFlyThrough } from '../export/video/fly-through-frames'
import { slidesOf } from '../fly-through/slides'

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
  play(timeline.auto, ended ?? from + travel)
  timeline.clicks.forEach((steps, k) => play(steps, ended ?? slide.clicks?.[k]))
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
function animate(page: Page, steps: Played[], start: number, end: number): void {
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
    for (const { step, at = start + NEVER } of [...played, ...(played.length ? later : [])]) {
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
        ...(over ? { duration: 1 } : sound && at < end ? { sound } : {}),
      }
      if (el.type === 'text' && step.paragraph !== undefined)
        out.params = { ...a.params, paragraph: step.paragraph }
      kept.push(out)
    }
    // a clip plays by itself in a video, and only when started in a show
    if (el.type === 'media' && !kept.some((a) => MEDIA_EFFECTS.includes(a.effect)))
      kept.push({ effect: 'pause', trigger: 'auto', order: order++, delay: 0, duration: 0, at: 0 })
    setEffects(el, kept)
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

/** the pen's strokes on `page` from `start` to `end`: each draws on as it was drawn */
function strokes(
  { width }: ArtboardDocument,
  id: string,
  talk: TalkRecording,
  start: number,
  end: number,
) {
  return (talk.ink ?? [])
    .filter((s) => s.page === id && s.at < end && (s.gone ?? Infinity) > start)
    .map(({ at, end: up, gone, d }) => {
      const xy = d.match(/-?\d+/g)!.map(Number)
      const points = xy.flatMap((x, i) => (i % 2 ? [] : [{ x, y: xy[i + 1]! }]))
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
        ...inkShape(points, { kind: 'pen', color: INK, width: inkWidth(width) }),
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
    const steps = playedSteps(source, from, visit, move?.duration ?? 0)
    for (let start = visit.from, end; start < visit.to; start = end) {
      end = Math.min(visit.to, start + SCENE_MAX)
      // the rest must be long enough for a scene
      if (visit.to - end < SCENE_MIN && end < visit.to) end = visit.to - SCENE_MIN
      let page: Page = JSON.parse(JSON.stringify(from))
      animate(page, steps, start, end)
      page.elements = numbered(page.elements, visit.index + 1)
      page.elements.push(
        // over the slide as in the show: the page's camera moves none of them
        ...[
          ...strokes(source, from.id, recording, start, end),
          ...laserDots(source, from.id, recording, start, end),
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
          audio: [
            {
              id: uid(),
              track: 'voice',
              src: recording.voice,
              name: t('Voice recording'),
              start: 0,
              duration: recording.duration,
            },
          ],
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
