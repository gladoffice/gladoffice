// SPDX-License-Identifier: Apache-2.0
// A recorded talk as a video document (docs/spec/editors/design-slide-tools.md, Record a
// talk): a scene for each time a slide was shown, its builds at the times they were clicked,
// the voice on the Voice lane. The video export draws it and the Video editor edits it.
import { animationKind, effectsOf, setEffects } from '../animation/effects'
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
import { firedSteps } from '../components/show/stage'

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

/** every step of a slide's timeline in the order the talk played them, then the others */
function playedSteps(doc: ArtboardDocument, page: Page, { slide, from }: Visit): Played[] {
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
  play(timeline.auto, ended ?? from)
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

const MEDIA = new Set(['play', 'pause', 'stop'])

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
    for (const { step, at = end } of [...played, ...(played.length ? later : [])]) {
      const { clickOn: _on, sync: _sync, byParagraph: _by, sound, ...a } = effects[step.index ?? 0]!
      const over = at < start
      // a clip played before is not played again
      if (over && MEDIA.has(a.effect)) continue
      const out: ElementAnimation = {
        ...a,
        trigger: 'auto',
        order: order++,
        delay: 0,
        at: over ? 0 : Math.round(at - start),
        // what was over before the scene stands from its first frame
        ...(over ? { duration: 1 } : sound ? { sound } : {}),
      }
      if (el.type === 'text' && step.paragraph !== undefined)
        out.params = { ...a.params, paragraph: step.paragraph }
      kept.push(out)
    }
    // a clip plays by itself in a video, and only when started in a show
    if (el.type === 'media' && !kept.some((a) => MEDIA.has(a.effect)))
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

/** The document's recorded talk as a video; null without one, or when none of its slides is left. */
export function talkVideo(source: ArtboardDocument): ArtboardDocument | null {
  const { recording, sections: _s, customShows: _c, show: _l, ...doc } = source
  const shown = recording ? visits(source, recording) : []
  if (!recording || !shown.length) return null
  const pages: Page[] = []
  const used = new Set<string>()
  const stops = { ...source.flyThrough?.stops }
  for (const visit of shown) {
    const from = source.pages[visit.index]!
    const steps = playedSteps(source, from, visit)
    for (let start = visit.from; start < visit.to; start += SCENE_MAX) {
      const end = Math.min(visit.to, start + SCENE_MAX)
      let page: Page = JSON.parse(JSON.stringify(from))
      animate(page, steps, start, end)
      page.elements = numbered(page.elements, visit.index + 1)
      page.elements.push(...screens(source, page, recording, start, end))
      page.advanceAfter = Math.round(end) - Math.round(start)
      delete page.hidden
      if (visit.slide.back || start > visit.from) {
        delete page.transition
        delete page.transitionSound
      }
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
