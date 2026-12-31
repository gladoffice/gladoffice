// SPDX-License-Identifier: Apache-2.0
// A recorded talk as a video document (docs/spec/editors/design-slide-tools.md, Record a
// talk): its scenes (scenes.ts) with the pen, the laser and the blank screens over them, and the
// voice on the Voice lane. The video export draws it and the Video editor edits it.
import { t } from '../i18n'
import type { ArtboardDocument, CanvasElement, ElementAnimation, Page } from '../types'
import type { TalkRecording } from '../types-show'
import { createMedia } from '../media/media'
import { createShape } from '../utils/factory'
import { uid } from '../utils/id'
import { pageHeight } from '../utils/pages'
import { strokeShape } from '../utils/ink'
import { MAX_KEYFRAMES } from '../animation/effects/keyframes'
import { LASER, LASER_OPACITY, laserRadius, showPen } from '../components/show/ink-look'
import { talkScenes } from './scenes'
import { SCENE_MIN } from '../video/model'
import { cameraBox, cameraClips } from './camera'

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
  talk: TalkRecording,
  start: number,
  end: number,
) {
  const { camera } = talk
  if (!camera || camera.hidden?.includes(id)) return []
  const { shape } = camera
  const box = cameraBox(camera, { width: doc.width, height: pageHeight(doc, page) })
  const clips = cameraClips(talk)
  return clips.flatMap(({ src, at, duration, offset, cut }, k) => {
    // its last picture stands until the next clip's first: no flicker between them
    const next = clips[k + 1]?.at ?? Infinity
    // (not over a slide it is hidden on)
    const joined = !cut && next - (at + duration) < SCENE_MIN
    const until = joined ? next : at + duration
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
        clip: {
          muted: true as const,
          still: true as const,
          ...(offset || at < start ? { offset: offset + Math.max(0, start - at) } : {}),
        },
        ...(Object.keys(time).length ? { time } : {}),
      },
    ]
  })
}

/** The document's recorded talk as a video; null without one, or when none of its slides is left. */
export function talkVideo(source: ArtboardDocument): ArtboardDocument | null {
  const talk = source.recording
  if (!talk) return null
  const video = talkScenes(source, (page, start, end) => [
    ...strokes(source, page.id, talk, start, end),
    ...laserDots(source, page.id, talk, start, end),
    ...pictures(source, page, page.id, talk, start, end),
    ...screens(source, page, talk, start, end),
  ])
  if (video && talk.voice)
    video.audio = talk.voice.map(({ src, at, duration }) => ({
      id: uid(),
      track: 'voice',
      src,
      name: t('Voice recording'),
      start: at,
      duration,
    }))
  return video
}
