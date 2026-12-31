// SPDX-License-Identifier: Apache-2.0
// A deck as a video document (docs/spec/video.md, Presentations as videos;
// docs/spec/conversions.md, 14): its slides are the scenes, each on screen long enough to read.
import { autoAnimate } from '../animation/auto'
import { animationKind, effectsOf } from '../animation/effects'
import { isDrawing, shownPages } from '../site/deck-read'
import { deckScenes } from '../talk/scenes'
import type { ArtboardDocument, CanvasElement, Page } from '../types'
import { forEachElement } from '../utils/pages'
import { elementTime, FIGURE, LONGEST, LOOK } from './reading'

/** the shortest scene, ms */
const SHORTEST = 3500

/** how long elements take to read, ms */
function timeOf(all: CanvasElement[]): number {
  let time = 0
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.hidden || el.master) continue
      time += elementTime(el)
      if (el.type !== 'group') continue
      visit(el.children)
      if (isDrawing(el)) time += FIGURE
    }
  }
  visit(all)
  return Math.round(time)
}

/** how long a slide takes to read, ms */
export const readingTime = (page: Page): number =>
  Math.round(Math.min(LONGEST, Math.max(SHORTEST, LOOK + timeOf(page.elements))) / 100) * 100

/** The video of a deck. Slides that do not move yet get entrances; `notes` keeps the notes. */
export function deckVideo(deck: ArtboardDocument, notes = false): ArtboardDocument {
  const pages = shownPages(deck, notes)
  const timed = new Set(
    pages.filter((p) => p.timeline || p.advanceAfter !== undefined).map((p) => p.id),
  )
  const size = { width: deck.width, height: deck.height }
  let moves = !!deck.flyThrough
  for (const page of pages)
    forEachElement(page, (el) => void (moves ||= effectsOf(el).length > 0 || !!page.timeline))
  const scenes = pages.map((page, i) =>
    moves ? page : autoAnimate(page, 'video', size, i, pages[i - 1]),
  )
  const video = deckScenes({ ...deck, pages: scenes }, SHORTEST, (page) =>
    timed.has(page.id) ? 0 : readingTime(page),
  )
  if (!video) return { ...deck, kind: 'video', pages: scenes }
  // what comes late is still there long enough to read
  for (const page of video.pages)
    if (!timed.has(page.id))
      forEachElement(page, (el) => {
        for (const { at, duration, effect } of effectsOf(el))
          if (at && animationKind(effect) === 'entrance')
            page.advanceAfter = Math.max(
              page.advanceAfter ?? 0,
              Math.round(at + duration + Math.min(LONGEST, timeOf([el]))),
            )
      })
  return video
}
