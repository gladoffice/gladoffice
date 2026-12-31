// SPDX-License-Identifier: Apache-2.0
// A screen recording as a scene of a video (docs/spec/video.md, 15, What lands). Pure.
import { withLength } from '../animation/slide-timeline'
import { t } from '../i18n'
import { newBackground } from '../masters/masters'
import { cameraPicture } from '../talk/camera-picture'
import type { ArtboardDocument, MediaElement } from '../types'
import type { TalkClip } from '../types-show'
import { createPage } from '../utils/factory'
import { uid } from '../utils/id'
import { pageHeight } from '../utils/pages'
import { clampSceneLength, clampTime, videoLength } from './model'

interface ScreenTake {
  screen: MediaElement
  /** ms */
  duration: number
  /** on the recording's clock */
  camera: readonly TalkClip[]
  voice: readonly TalkClip[]
}

/** Puts `take` on page `pageId` of `doc` when that is empty, else on a new one after it; its id. */
export function addScreenScene(
  doc: ArtboardDocument,
  pageId: string,
  { screen, duration, camera, voice }: ScreenTake,
): string {
  const found = doc.pages.findIndex(({ id }) => id === pageId)
  let at = found < 0 ? doc.pages.length - 1 : found
  let page = doc.pages[at]!
  if (page.elements.length) {
    const from = page
    page = createPage()
    newBackground(doc, page, from, undefined)
    doc.pages.splice(++at, 0, page)
  }
  const scene = clampSceneLength(duration)
  if (page.timeline) page.timeline = withLength(page.timeline, scene)
  else page.advanceAfter = scene
  const size = { width: doc.width, height: pageHeight(doc, page) }
  const fits = Math.min(size.width / screen.width, size.height / screen.height)
  const width = Math.round(screen.width * fits)
  const height = Math.round(screen.height * fits)
  page.elements.push(
    {
      ...screen,
      duration,
      width,
      height,
      x: Math.round((size.width - width) / 2),
      y: Math.round((size.height - height) / 2),
    },
    ...camera.map((clip) => {
      const time = clampTime({ start: clip.at, end: clip.at + clip.duration }, scene)
      return {
        ...cameraPicture(clip.src, clip.duration, {}, size),
        ...(time ? { time } : {}),
      }
    }),
  )
  const start = videoLength({ pages: doc.pages.slice(0, at) })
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
  return page.id
}
