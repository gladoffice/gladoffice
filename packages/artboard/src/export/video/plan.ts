// SPDX-License-Identifier: Apache-2.0
// What a video export plays and when (docs/spec/editors.md, Video and animated GIF
// export): the pages in order, each page's click builds at the times the show would play
// them, the transitions between pages, and which page shows at any moment. Pure: no DOM,
// no clock, so the worker and the tests read the same plan.
import type { ArtboardDocument, Page } from '../../types'
import { buildTimeline, groupEnd, pageContext, type Timeline } from '../../animation/timeline'
import { playedTransition } from '../../animation/transition-frame'
import { slidesOf } from '../../fly-through/slides'
import { documentSeed } from '../../animation/random'
import { shownPages } from '../print'
import { VIDEO_MAX, isVideo, sceneLength } from '../../video/model'
import { pauseHolds, type PauseHold } from './pause-holds'
import {
  flyThroughMove,
  stopOf,
  videoFlyThrough,
  type FlyThroughMove,
  type VideoFlyThrough,
} from './fly-through-frames'

/** ms between the end of a click build and the next one on a page without its own time */
export const CLICK_GAP = 1000
/** ms a page without its own time stays after its last animation has ended */
export const HOLD = 1500

interface VideoSettings {
  /** the document's page indexes to play, in order; without it every page but the hidden ones */
  pages?: number[]
  /** ms a page without its own time (`advanceAfter`) stays */
  perPage: number
  /** ms a video document stops at (absent: the editor's 30 minutes); a recorded talk plays whole */
  longest?: number
  /** a slide's timeline stands at its pause points (`pauseHolds`); absent: it plays straight through */
  holds?: boolean
}

export interface PlannedPage {
  /** the page's index in the document */
  index: number
  /** ms on the video's clock when the page appears */
  start: number
  /** ms until the next page appears */
  duration: number
  /** ms the page lasts, of which this plan plays only a part (`planPart`) */
  whole?: number
  /** when each click group starts, ms on the page's clock */
  clicks: number[]
  /** where the page's clock stands while the video's goes on (`pageClock`) */
  holds?: PauseHold[]
  /** the transition it enters with (a played id, its params), over the page before */
  transition?: { effect: string; duration: number; params?: Record<string, unknown> }
  /** the page's compiled timeline (its size and the document's seed, full motion) */
  timeline: Timeline
  /** a deck with a fly-through (fly-through.md, 5): the page's stop, and the move it enters with */
  stop?: number
  move?: FlyThroughMove
}

export interface VideoPlan {
  pages: PlannedPage[]
  /** ms */
  duration: number
  /** what the notice should say: `morph` (played as a fade) */
  notes: string[]
  /** a deck's fly-through: its moves are the transitions (fly-through.md, 5) */
  flyThrough?: VideoFlyThrough
}

/**
 * A page's click times and how long it stays. With its own time `advanceAfter` (W) it plays
 * as the show does: the first build once W has passed and the automatic sequence has
 * ended, each further build and then the next page W later, never before the build before
 * has ended. Without, builds follow each other `CLICK_GAP` after the one before has ended
 * and the page stays `perPage`, or until `HOLD` after its last animation.
 */
export function pageTiming(
  timeline: Pick<Timeline, 'auto' | 'clicks'>,
  advanceAfter: number | undefined,
  perPage: number,
): { duration: number; clicks: number[] } {
  const auto = groupEnd(timeline.auto)
  const ends = timeline.clicks.map((group) => groupEnd(group))
  const clicks: number[] = []
  if (advanceAfter !== undefined && advanceAfter >= 0) {
    const w = advanceAfter
    let at = Math.max(auto, w)
    if (!ends.length) return { duration: at, clicks }
    for (let k = 0; k < ends.length; k++) {
      if (k > 0) at += Math.max(w, ends[k - 1]!)
      clicks.push(at)
    }
    return { duration: at + Math.max(w, ends.at(-1)!), clicks }
  }
  let end = auto
  for (const e of ends) {
    const at = end + CLICK_GAP
    clicks.push(at)
    end = at + e
  }
  const busy = auto > 0 || ends.length > 0
  return { duration: Math.max(perPage, busy ? end + HOLD : 0), clicks }
}

/** ms before a page's end its last frame before a cut shows (inside its time windows) */
const LAST = 1e-3

/** ms on the page's own clock, `ms` after it appeared: at a pause point it stands just before it */
export function pageClock({ holds = [] }: Pick<PlannedPage, 'holds'>, ms: number): number {
  let held = 0
  for (const h of holds) {
    if (ms < h.at + held) break
    if (ms < h.at + held + h.ms) return h.at - LAST
    held += h.ms
  }
  return ms - held
}

/** how long after the page appeared its clock comes to `at`, and goes on from there */
export const heldTime = ({ holds = [] }: Pick<PlannedPage, 'holds'>, at: number): number =>
  holds.reduce((ms, h) => (h.at <= at ? ms + h.ms : ms), at)

/** The video's pages, their times and transitions. */
export function planVideo(doc: ArtboardDocument, settings: VideoSettings): VideoPlan {
  const seed = documentSeed(doc)
  const notes = new Set<string>()
  const pages: PlannedPage[] = []
  const flyThrough = videoFlyThrough(doc)
  const flat = slidesOf(flyThrough?.flyThrough) === 'flat'
  let start = 0
  for (const index of settings.pages ?? shownPages(doc)) {
    const page = doc.pages[index]
    if (!page) continue
    const timeline = buildTimeline(page, pageContext(doc, page))
    const holds = settings.holds && !isVideo(doc) ? pauseHolds(doc, page, timeline) : []
    // a video's scene (and a slide's timeline, with its holds) lasts its length exactly, its
    // clicks played as automatic steps, and the video stops at 30 minutes
    // (docs/spec/video.md, 1)
    const { duration, clicks } =
      isVideo(doc) || page.timeline
        ? {
            duration: isVideo(doc)
              ? Math.min(sceneLength(page), (settings.longest ?? VIDEO_MAX) - start)
              : heldTime({ holds }, sceneLength(page)),
            clicks: [],
          }
        : pageTiming(timeline, page.advanceAfter, settings.perPage)
    if (isVideo(doc) && duration <= 0) break
    const planned: PlannedPage = {
      index,
      start,
      duration,
      clicks,
      timeline,
      ...(holds.length ? { holds } : {}),
    }
    const tr = page.transition
    if ((!flyThrough || flat) && pages.length && tr && tr.duration > 0) {
      if (tr.effect === 'morph') notes.add('morph')
      planned.transition = {
        // the show's first run picks a random transition from the same seed
        effect: playedTransition(tr.effect, `${seed}:${page.id}:0`),
        duration: Math.min(tr.duration, duration),
        ...(tr.params ? { params: tr.params } : {}),
      }
      // the layers of the push are on the page's clock: they would stand half travelled
      if (holds[0] && holds[0].at < tr.duration)
        planned.timeline = {
          ...timeline,
          camera: timeline.camera?.filter((s) => s.effect !== 'parallax-push'),
        }
    }
    if (flyThrough) {
      const stop = stopOf(flyThrough, page.id)
      const before = pages.at(-1)?.stop
      if (stop >= 0) planned.stop = stop
      if (before !== undefined)
        planned.move = flyThroughMove(
          flyThrough,
          before,
          stop,
          duration,
          planned.transition?.duration,
        )
    }
    pages.push(planned)
    start += duration
  }
  return { pages, duration: start, notes: [...notes], ...(flyThrough ? { flyThrough } : {}) }
}

/** only `from` to `to` (ms on its clock) of a one-page plan: its clock runs already when the video starts */
export const planPart = (
  plan: VideoPlan,
  { from, to }: { from: number; to: number },
): VideoPlan => ({
  ...plan,
  pages: plan.pages.map((page) => ({
    ...page,
    start: -from,
    duration: to,
    whole: page.duration,
  })),
  duration: to - from,
})

/** frames in a video of `plan` at `fps` (at least one) */
export const frameCount = (plan: Pick<VideoPlan, 'duration'>, fps: number) =>
  Math.max(1, Math.round((plan.duration * fps) / 1000))

/** ms on the video's clock of frame `n` */
export const frameTime = (n: number, fps: number) => (n * 1000) / fps

interface VideoMoment {
  /** the plan's page showing, and ms on its clock */
  current: number
  local: number
  /** the frame's own ms on that clock, where `local` holds the page's end: what code draws */
  own?: number
  /** in a transition: the page before (plan index) and ms on its clock, drawn under */
  previous?: { index: number; local: number }
  transition?: {
    effect: string
    duration: number
    local: number
    params?: Record<string, unknown>
  }
  /** in a fly-through's move (fly-through.md, 5): the move and ms into it */
  move?: FlyThroughMove & { local: number }
}

/**
 * What shows at `t` ms on the video's clock. With `frame` (ms a frame lasts), a page's last
 * frame before a cut, or the video's last frame, shows the page at its end rather than up
 * to a frame before it (a dive's full cover, a step that lands as the scene ends); a page
 * that a transition follows runs on under it as before.
 */
export function videoAt(
  plan: Pick<VideoPlan, 'pages' | 'flyThrough'>,
  t: number,
  frame = 0,
): VideoMoment {
  let current = 0
  for (let i = 1; i < plan.pages.length; i++) if (plan.pages[i]!.start <= t) current = i
  const page = plan.pages[current]!
  // ms since the page appeared, its holds counted
  let since = t - page.start
  if (frame > 0) {
    const next = plan.pages[current + 1]
    const end = page.start + page.duration
    // where this page's frames stop: the next page's start, or the video's last frame
    const stop = next ? next.start : Math.max(1, Math.round(end / frame)) * frame
    const movesPages = next?.move && slidesOf(plan.flyThrough?.flyThrough) !== 'flat'
    if (!next?.transition && !movesPages && t + frame >= stop - 1e-6)
      since = Math.max(since, page.duration - LAST)
  }
  const out: VideoMoment = { current, local: pageClock(page, since) }
  if (since !== t - page.start) out.own = pageClock(page, t - page.start)
  const before = plan.pages[current - 1]
  const previous = before && {
    index: current - 1,
    local: pageClock(before, t - before.start),
  }
  const tr = page.transition
  if (tr && previous && since < tr.duration) {
    out.previous = previous
    out.transition = { ...tr, local: since }
  }
  const move = page.move
  if (move && previous && since < move.duration) {
    out.previous = previous
    out.move = { ...move, local: since }
  }
  return out
}

/**
 * The ms on page `i`'s clock of every frame that draws it (`videoAt`: as the current page,
 * or as the page before under a transition), in order
 */
export function pageFrames(
  plan: Pick<VideoPlan, 'pages' | 'flyThrough'>,
  i: number,
  fps: number,
): number[] {
  const page = plan.pages[i]
  if (!page) return []
  const next = plan.pages[i + 1]
  const move = slidesOf(plan.flyThrough?.flyThrough) === 'flat' ? undefined : next?.move
  const end = page.start + page.duration + (next?.transition?.duration ?? move?.duration ?? 0)
  const out: number[] = []
  for (let n = Math.max(0, Math.floor((page.start * fps) / 1000)); ; n++) {
    const t = frameTime(n, fps)
    if (t >= end) break
    const at = videoAt(plan, t, 1000 / fps)
    if (at.current === i) out.push(at.local)
    else if (at.previous?.index === i) out.push(at.previous.local)
  }
  return out
}

/** the text of each text element (a count up's number is replaced in it), by id */
export function pageTexts(page: Page): Map<string, string> {
  const texts = new Map<string, string>()
  const walk = (els: Page['elements']) => {
    for (const el of els) {
      if (el.type === 'text') texts.set(el.id, el.text)
      if (el.type === 'group') walk(el.children)
    }
  }
  walk(page.elements)
  return texts
}

/** a size in whole even pixels (4:2:0 video needs even sides) */
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)

/** the largest frame "page size" gives: 4K */
const PAGE_SIZE_CAP = { long: 3840, short: 2160 }

/**
 * The frame size for a page of `width` × `height`: `resolution` px on the short side with
 * the page's shape (720p, 1080p), or the page's own size capped at 4K (`page`).
 */
export function outputSize(
  width: number,
  height: number,
  resolution: number | 'page',
): { width: number; height: number } {
  const long = Math.max(width, height)
  const short = Math.min(width, height)
  const s =
    resolution === 'page'
      ? Math.min(1, PAGE_SIZE_CAP.long / long, PAGE_SIZE_CAP.short / short)
      : resolution / short
  return { width: even(width * s), height: even(height * s) }
}

/**
 * Where a page of `width` × `height` goes in a frame: as large as fits, centred. A frame that
 * differs from the page's shape only by its even sides is filled, with no line at an edge.
 */
export function placementIn(
  frame: { width: number; height: number },
  width: number,
  height: number,
): { scale: number; x: number; y: number } {
  const fit = Math.min(frame.width / width, frame.height / height)
  const fill = Math.max(frame.width / width, frame.height / height)
  const rounded = Math.max(frame.width - width * fit, frame.height - height * fit) < 2
  const scale = rounded ? fill : fit
  return { scale, x: (frame.width - width * scale) / 2, y: (frame.height - height * scale) / 2 }
}

/** a rough size in bytes of a GIF of `frames` frames of `width` × `height` */
export const gifEstimate = (width: number, height: number, frames: number) =>
  // pages stay still most of the time: about a third of the frames differ, ~0.35 byte a pixel
  Math.round(width * height * 0.35 * Math.max(1, frames / 3))
