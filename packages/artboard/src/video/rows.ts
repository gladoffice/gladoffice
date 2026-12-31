// SPDX-License-Identifier: Apache-2.0
// What the timeline draws (docs/spec/video.md, 3): the scenes on the video's clock, the
// selected scene's element rows with their time bars and effect segments, and the
// document's audio lanes. Pure: the panel only lays these out.
import { animationKind, effectsOf } from '../animation/effects'
import type { ArtboardDocument, AudioClip, CanvasElement, Page } from '../types'
import { AUDIO_TRACKS, VIDEO_MAX, elementWindow, isVideo, sceneLength } from './model'
import { autoEnd, autoSteps, timedElements, type StepRef } from './retime'

/** a scene on the video's clock */
export interface SceneBlock {
  /** the page's index in the document */
  index: number
  page: Page
  /** ms on the video's clock */
  start: number
  length: number
}

/** the shown scenes one after the other, as the export plays them (at most 30 minutes) */
export function sceneBlocks(doc: Pick<ArtboardDocument, 'pages'>): SceneBlock[] {
  const out: SceneBlock[] = []
  let start = 0
  doc.pages.forEach((page, index) => {
    if (page.hidden || start >= VIDEO_MAX) return
    const length = Math.min(sceneLength(page), VIDEO_MAX - start)
    out.push({ index, page, start, length })
    start += length
  })
  return out
}

/** what the timeline shows: a video's scenes, or a deck's current slide alone */
export const timelineBlocks = (
  doc: Pick<ArtboardDocument, 'pages' | 'kind'>,
  index: number,
): SceneBlock[] => {
  const page = doc.pages[index]
  if (isVideo(doc) || !page) return sceneBlocks(doc)
  return [{ index, page, start: 0, length: sceneLength(page) }]
}

export type SegmentKind = 'entrance' | 'emphasis' | 'exit' | 'loop' | 'media'

/** an effect on the row's time bar, ms on the scene's clock */
export interface EffectSegment {
  ref: StepRef
  kind: SegmentKind
  effect: string
  start: number
  /** a loop's: the scene's end */
  end: number
  /** an automatic step, whose start and duration the timeline writes (retime.ts) */
  retimable: boolean
}

/** a row of the timeline: a top-level element (a group as one row) */
export interface ElementRow {
  id: string
  el: CanvasElement
  /** the element's time, ms on the scene's clock (the whole scene without one) */
  start: number
  end: number
  /** whether it has a time of its own */
  timed: boolean
  segments: EffectSegment[]
}

/**
 * The scene's rows, the front element first, each with its time bar and a segment per
 * effect (its own and, for a group, its children's) at their absolute times: automatic
 * steps where the chain of delays places them, loops from the end of the automatic
 * sequence to the scene's end. Hidden elements have no row.
 */
export function sceneRows(page: Page, scene = sceneLength(page)): ElementRow[] {
  const auto = autoSteps(page)
  const startOf = new Map(auto.map((s) => [`${s.id}:${s.index}`, s]))
  const loopsFrom = autoEnd(auto)
  // loops chain their delays among themselves, after the automatic sequence (motion.md, 1.9)
  const loops = new Map<string, number>()
  let chain = loopsFrom
  timedElements(page)
    .flatMap(({ el }) =>
      effectsOf(el).flatMap((a, index) => (a.trigger === 'loop' ? [{ el, a, index }] : [])),
    )
    .map((s, k) => ({ ...s, k }))
    .sort((x, y) => x.a.order - y.a.order || x.k - y.k)
    .forEach(({ el, a, index }) => loops.set(`${el.id}:${index}`, (chain += Math.max(0, a.delay))))

  const segmentsOf = (el: CanvasElement): EffectSegment[] => {
    const own = effectsOf(el).flatMap((a, index): EffectSegment[] => {
      const key = `${el.id}:${index}`
      const ref = { id: el.id, index }
      if (a.trigger === 'loop') {
        const start = loops.get(key) ?? loopsFrom
        return [
          {
            ref,
            kind: 'loop',
            effect: a.effect,
            start,
            end: Math.max(start, scene),
            retimable: false,
          },
        ]
      }
      const step = startOf.get(key)
      if (!step) return []
      const kind = animationKind(a.effect)
      return [
        {
          ref,
          kind: kind === 'path' ? 'emphasis' : kind,
          effect: a.effect,
          start: step.start,
          end: step.start + a.duration,
          retimable: true,
        },
      ]
    })
    const kids = el.type === 'group' ? el.children.filter((c) => !c.hidden).flatMap(segmentsOf) : []
    return [...own, ...kids].sort((x, y) => x.start - y.start)
  }

  return page.elements
    .filter((el) => !el.hidden)
    .map((el): ElementRow => {
      const { start, end } = elementWindow(el, scene)
      return {
        id: el.id,
        el,
        start: Math.min(start, scene),
        end: Math.min(end, scene),
        timed: el.time?.start !== undefined || el.time?.end !== undefined,
        segments: segmentsOf(el),
      }
    })
    .reverse()
}

/**
 * Where a segment is drawn on its row's bar, ms on the scene's clock: within the bar (a loop
 * runs to the scene's end and an effect may outlast its element, but neither shows there).
 */
export function segmentSpan(
  s: Pick<EffectSegment, 'start' | 'end'>,
  row: Pick<ElementRow, 'start' | 'end'>,
): { from: number; to: number } {
  const from = Math.min(Math.max(s.start, row.start), row.end)
  return { from, to: Math.max(from, Math.min(s.end, row.end)) }
}

/** an audio lane and its clips in order of start */
export interface AudioLane {
  track: AudioClip['track']
  clips: AudioClip[]
}

/**
 * A lane's clips in the order they are drawn: the longer below, so a short clip that starts
 * with a long one stays in sight; `overlaps` marks a clip another one covers in part.
 */
export function clipStack(clips: AudioClip[]): { clip: AudioClip; overlaps: boolean }[] {
  const meets = (a: AudioClip, b: AudioClip) =>
    a.start < b.start + b.duration && b.start < a.start + a.duration
  return clips
    .map((clip) => ({ clip, overlaps: clips.some((o) => o !== clip && meets(clip, o)) }))
    .sort((a, b) => b.clip.duration - a.clip.duration)
}

/** the document's three audio lanes: Music, Sound effects, Voice (fixed, docs/spec/video.md, 1) */
export function audioLanes(doc: Pick<ArtboardDocument, 'audio'>): AudioLane[] {
  return AUDIO_TRACKS.map((track) => ({
    track,
    clips: (doc.audio ?? [])
      .filter((c) => c.track === track)
      .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id, 'en')),
  }))
}

/**
 * every edge a dragged bar may snap to on the scene's clock, but the dragged one's:
 * `except` is an element's id (its bar and segments) or a segment's `id:index`
 */
export function sceneEdges(rows: readonly ElementRow[], scene: number, except?: string): number[] {
  const out = new Set<number>([0, scene])
  for (const row of rows) {
    if (row.id !== except) out.add(row.start).add(row.end)
    for (const s of row.segments)
      if (s.kind !== 'loop' && s.ref.id !== except && `${s.ref.id}:${s.ref.index}` !== except)
        out.add(s.start).add(s.end)
  }
  return [...out]
}
