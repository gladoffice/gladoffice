// SPDX-License-Identifier: Apache-2.0
// A video document as a deck (docs/spec/video.md, Videos as presentations): each scene is a
// slide on a clock. Pause points are the person's to place.
import { documentSeed } from '../animation/random'
import type { ArtboardDocument } from '../types'
import { uid } from '../utils/id'
import { sceneLength } from './model'

type Left = 'audio tracks' | 'captions' | 'film look'

/** The deck of a video, and what of the video a deck has no place for. */
export function videoDeck(video: ArtboardDocument): { deck: ArtboardDocument; left: Left[] } {
  const { audio, captions, film, ...doc } = video
  const left: Left[] = []
  if (audio?.length) left.push('audio tracks')
  if (captions?.cues.some((cue) => cue.text.trim())) left.push('captions')
  if (film && Object.keys(film).length) left.push('film look')
  const deck: ArtboardDocument = {
    ...doc,
    id: uid(),
    kind: 'deck',
    // its random choices are the video's, though it is another document
    motion: { ...doc.motion, seed: documentSeed(video) },
    pages: doc.pages.map((page) => {
      const { advanceAfter: _, ...slide } = page
      const timeline = page.timeline ?? { length: sceneLength(page), segments: [{ start: 0 }] }
      return { ...slide, timeline }
    }),
  }
  return { deck, left }
}
