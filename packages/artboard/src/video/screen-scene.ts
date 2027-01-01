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
import { VIDEO_MAX, clampSceneLength, clampTime, videoLength } from './model'

/** a clip of a recording; `offset`: ms at its file's start that are not played */
export type RecordedClip = TalkClip & { offset?: number }

/** a scene of a recording, with files of its own; all in ms on the recording's clock */
export interface RecordedPart {
  from: number
  to: number
  /** as a clip's, of the screen's file */
  offset: number
  camera: readonly RecordedClip[]
  voice: readonly RecordedClip[]
}

/** where a part landed: the page and its element */
export interface ScreenPart {
  page: string
  el: MediaElement
  from: number
  to: number
}

/** ms of recording the video still takes when it lands on page `pageId`, which it fills if empty */
export const screenRoom = (doc: ArtboardDocument, pageId: string): number =>
  VIDEO_MAX -
  videoLength({ pages: doc.pages.filter((page) => page.id !== pageId || page.elements.length) })

/**
 * Puts the first part on page `pageId` of `doc` when that is empty, else on a new one after it,
 * and the others on new pages after that.
 */
export function addScreenScenes(
  doc: ArtboardDocument,
  pageId: string,
  parts: readonly (RecordedPart & { screen: MediaElement })[],
): ScreenPart[] {
  const found = doc.pages.findIndex(({ id }) => id === pageId)
  let at = found < 0 ? doc.pages.length - 1 : found
  let page = doc.pages[at]!
  // a hidden scene would hide the recording
  let taken = page.elements.length > 0 || !!page.hidden
  return parts.map(({ from, to, offset, screen, camera, voice }) => {
    if (taken) {
      const before = page
      page = createPage()
      newBackground(doc, page, before, undefined)
      doc.pages.splice(++at, 0, page)
    }
    taken = true
    const scene = clampSceneLength(to - from)
    if (page.timeline) page.timeline = withLength(page.timeline, scene)
    else page.advanceAfter = scene
    const size = { width: doc.width, height: pageHeight(doc, page) }
    const fits = Math.min(size.width / screen.width, size.height / screen.height)
    const width = Math.round(screen.width * fits)
    const height = Math.round(screen.height * fits)
    const el: MediaElement = {
      ...screen,
      duration: offset + to - from,
      width,
      height,
      x: Math.round((size.width - width) / 2),
      y: Math.round((size.height - height) / 2),
      ...(offset ? { clip: { offset } } : {}),
    }
    page.elements.push(
      el,
      ...camera.map((clip) => {
        const start = clip.at - from
        const time = clampTime({ start, end: start + clip.duration }, scene)
        const picture = cameraPicture(clip.src, (clip.offset ?? 0) + clip.duration, {}, size)
        return {
          ...picture,
          ...(clip.offset ? { clip: { ...picture.clip, offset: clip.offset } } : {}),
          ...(time ? { time } : {}),
        }
      }),
    )
    const start = videoLength({ pages: doc.pages.slice(0, at) }) - from
    if (voice.length)
      (doc.audio ??= []).push(
        ...voice.map((clip) => ({
          id: uid(),
          track: 'voice' as const,
          src: clip.src,
          name: t('Voice recording'),
          start: start + clip.at,
          duration: clip.duration,
          ...(clip.offset ? { offset: clip.offset } : {}),
        })),
      )
    return { page: page.id, el, from, to }
  })
}
