// SPDX-License-Identifier: Apache-2.0
// A screen recording as the scenes of a video (docs/spec/video.md, 15, What lands). Pure.
import { withLength } from '../animation/slide-timeline'
import { t } from '../i18n'
import { newBackground } from '../masters/masters'
import { cameraPicture } from '../talk/camera-picture'
import type { ArtboardDocument, MediaElement } from '../types'
import type { TalkClip } from '../types-show'
import { createPage } from '../utils/factory'
import { uid } from '../utils/id'
import { pageHeight } from '../utils/pages'
import { SCENE_MIN, TIME_MIN, VIDEO_MAX, clampTime, sceneParts, videoLength } from './model'

interface ScreenTake {
  screen: MediaElement
  /** ms */
  duration: number
  /** on the recording's clock */
  camera: readonly TalkClip[]
  voice: readonly TalkClip[]
}

/** a scene of the recording: the page, its element and what it shows, ms on the recording's clock */
export interface ScreenPart {
  page: string
  id: string
  from: number
  to: number
}

/** ms of recording the video still takes when it lands on page `pageId`, which it fills if empty */
export const screenRoom = (doc: ArtboardDocument, pageId: string): number =>
  VIDEO_MAX -
  videoLength({ pages: doc.pages.filter((page) => page.id !== pageId || page.elements.length) })

/**
 * Puts `take` on page `pageId` of `doc` when that is empty, else on a new one after it, and what
 * is longer than a scene on the pages after that: every part plays the same file from its place.
 */
export function addScreenScenes(
  doc: ArtboardDocument,
  pageId: string,
  { screen, duration, camera, voice }: ScreenTake,
): ScreenPart[] {
  const found = doc.pages.findIndex(({ id }) => id === pageId)
  let at = found < 0 ? doc.pages.length - 1 : found
  // a hidden scene would hide the recording
  const taken = doc.pages[at]!.elements.length > 0 || !!doc.pages[at]!.hidden
  if (taken) at++
  const start = videoLength({ pages: doc.pages.slice(0, at) })
  const parts = sceneParts(0, Math.max(duration, SCENE_MIN)).map(({ from, to }, k): ScreenPart => {
    if (k || taken) {
      const added = createPage()
      newBackground(doc, added, doc.pages[at + k - 1]!, undefined)
      doc.pages.splice(at + k, 0, added)
    }
    const page = doc.pages[at + k]!
    const scene = to - from
    if (page.timeline) page.timeline = withLength(page.timeline, scene)
    else page.advanceAfter = scene
    const size = { width: doc.width, height: pageHeight(doc, page) }
    const fits = Math.min(size.width / screen.width, size.height / screen.height)
    const width = Math.round(screen.width * fits)
    const height = Math.round(screen.height * fits)
    const id = k ? uid() : screen.id
    page.elements.push(
      {
        ...screen,
        id,
        duration,
        width,
        height,
        x: Math.round((size.width - width) / 2),
        y: Math.round((size.height - height) / 2),
        ...(from ? { clip: { offset: from } } : {}),
      },
      ...camera.flatMap((clip) => {
        const begins = Math.max(clip.at, from)
        const ends = Math.min(clip.at + clip.duration, to)
        if (ends - begins < TIME_MIN) return []
        const time = clampTime({ start: begins - from, end: ends - from }, scene)
        const picture = cameraPicture(clip.src, clip.duration, {}, size)
        const offset = begins - clip.at
        return [
          {
            ...picture,
            ...(offset ? { clip: { ...picture.clip, offset } } : {}),
            ...(time ? { time } : {}),
          },
        ]
      }),
    )
    return { page: page.id, id, from, to }
  })
  if (voice.length)
    (doc.audio ??= []).push(
      ...voice.map((clip) => ({
        id: uid(),
        track: 'voice' as const,
        src: clip.src,
        name: t('Voice recording'),
        start: start + clip.at,
        duration: clip.duration,
      })),
    )
  return parts
}
